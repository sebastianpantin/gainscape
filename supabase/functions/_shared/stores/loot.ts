import { insertRows, type Read, readAlone, readTogether, writeTogether } from '../batch.ts';
import type { DbRow, JsonValue, Transaction } from '../db.ts';
import {
  DEFAULT_LOOT,
  type DropRevocationScope,
  dropRevocations,
  type DropSummary,
  eligibleRolls,
  type LootCandidate,
  type LootDayState,
  type LootEntry,
  lootRollKey,
  type LootTables,
  type RevokeReason,
  rollSessionLoot,
  type RollKind,
  type SessionLootCandidate,
} from '../domain/index.ts';
import { lootRngFor, lootSecret } from '../loot-seeds.ts';
import { syncSessionEvents } from './events.ts';

function sumByItem(entries: readonly (readonly [string, number])[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const [itemId, quantity] of entries) totals.set(itemId, (totals.get(itemId) ?? 0) + quantity);
  return totals;
}

type StoredEntry = LootEntry & { skillId: string | null };

function lootTablesRead(tx: Transaction): Read<LootTables> {
  const query = tx`
    select t.id as table_id, t.key as table_key, i.id as item_id, i.key as item_key, i.skill_id,
           e.weight, e.min_quantity, e.max_quantity
    from public.drop_tables t
    join public.drop_entries e on e.drop_table_id = t.id
    join public.items i on i.id = e.item_id
    where t.key in ('regular', 'rare', 'pets')
      and t.retired_at is null and i.retired_at is null
    order by t.key, i.key`;
  return { query, parse: lootTablesFrom };
}

function lootTablesFrom(rows: readonly DbRow[]): LootTables {
  const tables = new Map<string, { id: string; key: string; entries: StoredEntry[] }>();
  for (const row of rows) {
    const table = tables.get(row.table_key) ?? { id: row.table_id, key: row.table_key, entries: [] as StoredEntry[] };
    table.entries.push({
      itemId: row.item_id,
      itemKey: row.item_key,
      skillId: row.skill_id,
      weight: row.weight,
      minQuantity: row.min_quantity,
      maxQuantity: row.max_quantity,
    });
    tables.set(row.table_key, table);
  }
  const tableFor = (key: string) => {
    const table = tables.get(key);
    if (table === undefined) throw new Error(`drop table ${key} is missing or empty`);
    return table;
  };
  const pets = tableFor('pets');
  return {
    regular: tableFor('regular'),
    rare: tableFor('rare'),
    pets: {
      id: pets.id,
      key: pets.key,
      entries: pets.entries.flatMap(({ itemId, itemKey, skillId }) =>
        skillId === null ? [] : [{ itemId, itemKey, skillId }],
      ),
    },
  };
}

function localDateRead(tx: Transaction, sessionId: string): Read<string> {
  return {
    query: tx`select local_date::text as local_date from public.sessions where id = ${sessionId}`,
    parse: ([session]) => session.local_date,
  };
}

function rollsUsedThatDayRead(
  tx: Transaction,
  userId: string,
  sessionId: string,
): Read<Pick<LootDayState, 'regularUsed' | 'prUsed' | 'petUsed'>> {
  return {
    query: tx`
      select kind, count(*)::int as count from public.loot_rolls
      where user_id = ${userId} and local_date = (select s.local_date from public.sessions s where s.id = ${sessionId})
      group by kind`,
    parse: (rows) => {
      const usedOf = (kind: RollKind) => rows.find((row) => row.kind === kind)?.count ?? 0;
      return { regularUsed: usedOf('regular'), prUsed: usedOf('pr'), petUsed: usedOf('pet') };
    },
  };
}

function dryRollsRead(tx: Transaction, userId: string): Read<number> {
  return {
    query: tx`
      select l.dry_rolls from public.drop_luck l
      join public.drop_tables t on t.id = l.drop_table_id
      where l.user_id = ${userId} and t.key = 'regular'`,
    parse: ([luck]) => luck?.dry_rolls ?? 0,
  };
}

function alreadyRolledRead(tx: Transaction, userId: string, setIds: readonly string[]): Read<Set<string>> {
  return {
    query: tx`
      select set_id, kind from public.loot_rolls
      where user_id = ${userId} and set_id = any(${setIds as string[]}::uuid[])`,
    parse: (rows) => new Set(rows.map((row) => lootRollKey(row.set_id, row.kind))),
  };
}

function ownedPetsRead(tx: Transaction, userId: string): Read<Set<string>> {
  return {
    query: tx`
      select u.item_id from public.user_items u
      join public.items i on i.id = u.item_id
      where u.user_id = ${userId} and u.quantity > 0 and i.skill_id is not null`,
    parse: (rows) => new Set(rows.map((row) => row.item_id as string)),
  };
}

async function refreshSummaryDrops(tx: Transaction, sessionIds: readonly string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  await tx`
    update public.sessions as target
    set summary = jsonb_set(target.summary, '{drops}', kept.drops)
    from public.sessions s
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object(
               'dropId', d.id, 'setId', d.set_id, 'itemId', d.item_id, 'itemKey', i.key,
               'quantity', d.quantity, 'source', d.source)
             order by st.position nulls last, d.source, d.id), '[]'::jsonb) as drops
      from public.drops d
      join public.items i on i.id = d.item_id
      left join public.sets st on st.id = d.set_id
      where d.session_id = s.id and d.revoked_at is null
    ) as kept
    where s.id = any(${sessionIds as string[]}::uuid[])
      and target.id = s.id
      and target.summary -> 'drops' is distinct from kept.drops`;
}

export async function rollNewSessionLoot(
  tx: Transaction,
  userId: string,
  sessionId: string,
  candidates: readonly LootCandidate[],
): Promise<void> {
  const secret = lootSecret();
  const [localDate, tables, used, dryRollsBefore, alreadyRolled, ownedPetItemIds] = await readTogether(tx, [
    localDateRead(tx, sessionId),
    lootTablesRead(tx),
    rollsUsedThatDayRead(tx, userId, sessionId),
    dryRollsRead(tx, userId),
    alreadyRolledRead(
      tx,
      userId,
      candidates.map((candidate) => candidate.setId),
    ),
    ownedPetsRead(tx, userId),
  ]);
  const dayState: LootDayState = { ...used, dryRolls: dryRollsBefore, alreadyRolled, ownedPetItemIds };
  const seedRequests = eligibleRolls(candidates, dayState, DEFAULT_LOOT).map(({ candidate, kind }) => ({
    setId: candidate.setId,
    kind,
  }));
  const rngFor = await lootRngFor(secret, userId, seedRequests);
  const { rolls, dryRolls } = rollSessionLoot(candidates, tables, dayState, DEFAULT_LOOT, rngFor);
  const storedRolls = rolls.map((roll) => ({ id: crypto.randomUUID(), roll }));
  const drops = storedRolls.flatMap(({ id: rollId, roll }) =>
    roll.drop === null ? [] : [{ id: crypto.randomUUID(), rollId, roll, ...roll.drop }],
  );
  const writes = [];
  if (storedRolls.length > 0) {
    writes.push(
      insertRows(
        tx,
        'public.loot_rolls',
        storedRolls.map(({ id, roll }) => ({
          id,
          user_id: userId,
          session_id: sessionId,
          set_id: roll.setId,
          kind: roll.kind,
          local_date: localDate,
          roll_index: roll.rollIndex,
          drop_table_id: roll.tableId,
          chance: roll.chance,
          hit: roll.hit,
          loot_version: DEFAULT_LOOT.version,
        })),
      ),
    );
  }
  if (drops.length > 0) {
    const totals = sumByItem(drops.map((drop) => [drop.itemId, drop.quantity]));
    const userItems = Array.from(totals, ([itemId, quantity]) => ({ user_id: userId, item_id: itemId, quantity }));
    writes.push(
      insertRows(
        tx,
        'public.drops',
        drops.map(({ id, rollId, roll, itemId, quantity }) => ({
          id,
          user_id: userId,
          loot_roll_id: rollId,
          session_id: sessionId,
          set_id: roll.setId,
          item_id: itemId,
          quantity,
          source: roll.kind,
        })),
      ),
      insertRows(
        tx,
        'public.item_ledger',
        drops.map((drop) => ({
          user_id: userId,
          item_id: drop.itemId,
          delta: drop.quantity,
          reason: 'drop',
          ref_id: drop.id,
        })),
      ),
      tx`
        ${insertRows(tx, 'public.user_items', userItems)}
        on conflict (user_id, item_id) do update
        set quantity = public.user_items.quantity + excluded.quantity, updated_at = now()`,
    );
  }
  if (rolls.some((roll) => roll.kind === 'regular')) {
    writes.push(tx`
      insert into public.drop_luck (user_id, drop_table_id, dry_rolls)
      values (${userId}, ${tables.regular.id}, ${dryRolls})
      on conflict (user_id, drop_table_id) do update set dry_rolls = excluded.dry_rolls, updated_at = now()`);
  }
  await writeTogether(tx, writes);
  if (drops.length > 0) await refreshSummaryDrops(tx, [sessionId]);
  await syncSessionEvents(tx, userId, [sessionId]);
}

type ActiveDrop = DropSummary & { sessionId: string; lootVersion: number; balanceVersion: number | null };

function activeDropsRead(tx: Transaction, userId: string, sessionIds: readonly string[]): Read<ActiveDrop[]> {
  const query = tx`
    select d.id, d.session_id, d.set_id, d.item_id, i.key as item_key, d.quantity, d.source, r.loot_version,
           s.balance_version
    from public.drops d
    join public.items i on i.id = d.item_id
    join public.loot_rolls r on r.id = d.loot_roll_id
    left join public.sessions s on s.id = d.session_id
    where d.user_id = ${userId} and d.revoked_at is null and d.session_id = any(${sessionIds as string[]}::uuid[])
    order by d.created_at, d.id`;
  return {
    query,
    parse: (rows) =>
      rows.map((row) => ({
        dropId: row.id,
        sessionId: row.session_id,
        setId: row.set_id,
        itemId: row.item_id,
        itemKey: row.item_key,
        quantity: row.quantity,
        source: row.source,
        lootVersion: row.loot_version,
        balanceVersion: row.balance_version,
      })),
  };
}

interface Revocation {
  drop: ActiveDrop;
  reason: RevokeReason;
}

type RevokedActiveDrop = ActiveDrop & { revokedQuantity: number };

async function revokeDrops(
  tx: Transaction,
  userId: string,
  revocations: readonly Revocation[],
): Promise<RevokedActiveDrop[]> {
  if (revocations.length === 0) return [];
  const itemIds = [...new Set(revocations.map(({ drop }) => drop.itemId))];
  const held = await tx`
    select item_id, quantity from public.user_items
    where user_id = ${userId} and item_id = any(${itemIds}::uuid[])
    order by item_id
    for update`;
  const balance = new Map(held.map((row) => [row.item_id as string, row.quantity as number]));
  const updates = revocations.map(({ drop, reason }) => {
    const available = balance.get(drop.itemId) ?? 0;
    const revokedQuantity = Math.min(drop.quantity, available);
    balance.set(drop.itemId, available - revokedQuantity);
    return { id: drop.dropId, item_id: drop.itemId, reason, revoked_quantity: revokedQuantity };
  });
  const revoked = await tx`
    update public.drops as target
    set revoked_at = now(), revoke_reason = derived.reason, revoked_quantity = derived.revoked_quantity
    from jsonb_to_recordset(${tx.json(updates as unknown as JsonValue)}) as derived (
      id uuid,
      reason public.revoke_reason,
      revoked_quantity int
    )
    where target.id = derived.id and target.user_id = ${userId} and target.revoked_at is null
    returning target.id`;
  const revokedIds = new Set(revoked.map((row) => row.id as string));
  const revokedDrops = revocations.flatMap(({ drop }, index) =>
    revokedIds.has(drop.dropId) ? [{ ...drop, revokedQuantity: updates[index].revoked_quantity }] : [],
  );
  const debited = updates.filter((update) => revokedIds.has(update.id) && update.revoked_quantity > 0);
  if (debited.length === 0) return revokedDrops;
  await tx`
    insert into public.item_ledger ${tx(
      debited.map((update) => ({
        user_id: userId,
        item_id: update.item_id,
        delta: -update.revoked_quantity,
        reason: 'revoke',
        ref_id: update.id,
      })),
    )}`;
  const totals = sumByItem(debited.map((update) => [update.item_id, update.revoked_quantity]));
  await tx`
    update public.user_items as target
    set quantity = target.quantity - derived.amount, updated_at = now()
    from jsonb_to_recordset(${tx.json([...totals].map(([item_id, amount]) => ({ item_id, amount })) as unknown as JsonValue)})
      as derived (item_id uuid, amount int)
    where target.user_id = ${userId} and target.item_id = derived.item_id`;
  return revokedDrops;
}

export async function revokeDisqualifiedDrops(
  tx: Transaction,
  userId: string,
  current: readonly SessionLootCandidate[],
  replayedSessionIds: readonly string[],
  scope: DropRevocationScope,
  balanceVersion: number,
): Promise<RevokedActiveDrop[]> {
  const affectedSessionIds = [...replayedSessionIds, ...scope.deletedSessionIds];
  if (affectedSessionIds.length === 0) return [];
  const active = await readAlone(activeDropsRead(tx, userId, affectedSessionIds));
  const revocations = dropRevocations(active, current, scope, DEFAULT_LOOT, balanceVersion);
  const revoked = await revokeDrops(tx, userId, revocations);
  await refreshSummaryDrops(tx, replayedSessionIds);
  return revoked;
}
