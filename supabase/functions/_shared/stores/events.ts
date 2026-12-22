import { type Read, readTogether, writeTogether } from '../batch.ts';
import { type DbRow, isoTimestamp, type JsonValue, nullableNumber, type Transaction } from '../db.ts';
import {
  type FeedExercise,
  feedEventsForSession,
  type FeedSourceSet,
  type ItemRarityRank,
  type LoadType,
  type QuestEventDraft,
} from '../domain/index.ts';

interface EventRow {
  session_id: string;
  event_key: string;
  type: string;
  set_id: string | null;
  occurred_at: string;
  payload: Record<string, string | number | null>;
}

function identityRows(rows: DbRow[]): DbRow[] {
  return rows;
}

function feedSourceReads(tx: Transaction, userId: string, sessionIds: string[]) {
  const summaryEntries = (key: 'prs' | 'drops', idField: string) => tx`
    select (entry ->> ${idField})::uuid
    from public.sessions s
    cross join lateral jsonb_array_elements(coalesce(s.summary -> ${key}, '[]'::jsonb)) as entry
    where s.user_id = ${userId} and s.id = any(${sessionIds}::uuid[])`;
  const rowsOf = (query: Read<DbRow[]>['query']): Read<DbRow[]> => ({ query, parse: identityRows });
  return [
    rowsOf(tx`
      select id, summary, ended_at from public.sessions
      where user_id = ${userId} and id = any(${sessionIds}::uuid[])`),
    rowsOf(tx`
      select id, session_id, effective_load_kg
      from public.sets
      where user_id = ${userId} and session_id = any(${sessionIds}::uuid[]) and not is_warmup`),
    rowsOf(tx`
      select id, owner_user_id, load_type from public.exercises
      where id in (${summaryEntries('prs', 'exerciseId')}) and (owner_user_id is null or owner_user_id = ${userId})`),
    rowsOf(tx`select id, rarity from public.items where id in (${summaryEntries('drops', 'itemId')})`),
  ] as const;
}

export async function syncSessionEvents(tx: Transaction, userId: string, sessionIds: readonly string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  const ids = [...sessionIds];
  const [sessions, setRows, exerciseRows, itemRows] = await readTogether(tx, feedSourceReads(tx, userId, ids));

  const exercises = new Map<string, FeedExercise>(
    exerciseRows.map((row) => [
      row.id,
      { builtIn: row.owner_user_id === null, loadType: row.load_type as LoadType | null },
    ]),
  );
  const itemRarity = new Map<string, ItemRarityRank>(itemRows.map((row) => [row.id, row.rarity as ItemRarityRank]));
  const setsBySession = new Map<string, FeedSourceSet[]>();
  for (const row of setRows) {
    const sets = setsBySession.get(row.session_id) ?? [];
    sets.push({
      id: row.id,
      effectiveLoadKg: nullableNumber(row.effective_load_kg),
    });
    setsBySession.set(row.session_id, sets);
  }

  const keep: EventRow[] = sessions.flatMap((session) =>
    feedEventsForSession(session.summary, setsBySession.get(session.id) ?? [], exercises, itemRarity).map((draft) => ({
      session_id: session.id,
      event_key: draft.key,
      type: draft.type,
      set_id: draft.setId,
      occurred_at: isoTimestamp(session.ended_at),
      payload: draft.payload,
    })),
  );
  await writeTogether(tx, [
    tx`
      insert into public.events (user_id, session_id, event_key, type, set_id, occurred_at, payload)
      select ${userId}::uuid, k.session_id, k.event_key, k.type, k.set_id, k.occurred_at, k.payload
      from jsonb_to_recordset(${tx.json(keep as unknown as JsonValue)}) as k (
        session_id uuid,
        event_key text,
        type public.event_type,
        set_id uuid,
        occurred_at timestamptz,
        payload jsonb
      )
      on conflict (session_id, event_key) do update
      set type = excluded.type,
          set_id = excluded.set_id,
          payload = excluded.payload,
          occurred_at = excluded.occurred_at,
          updated_at = now()
      where (events.type, events.set_id, events.payload, events.occurred_at)
        is distinct from (excluded.type, excluded.set_id, excluded.payload, excluded.occurred_at)`,
    tx`
      delete from public.events e
      where e.user_id = ${userId}
        and e.session_id = any(${ids}::uuid[])
        and not exists (
          select 1 from jsonb_to_recordset(${tx.json(keep as unknown as JsonValue)})
            as k (session_id uuid, event_key text)
          where k.session_id = e.session_id and k.event_key = e.event_key)`,
  ]);
}

export async function insertQuestEvent(
  tx: Transaction,
  userId: string,
  draft: QuestEventDraft,
  occurredAt: string,
): Promise<void> {
  await tx`
    insert into public.events (user_id, session_id, event_key, type, set_id, occurred_at, payload)
    values (${userId}, null, ${draft.key}, ${draft.type}, null, ${occurredAt},
            ${tx.json(draft.payload as unknown as JsonValue)})
    on conflict (user_id, event_key) where session_id is null do nothing`;
}
