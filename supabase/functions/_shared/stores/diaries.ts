import { type Read } from '../batch.ts';
import { type DbRow, isoTimestamp, type Transaction } from '../db.ts';
import { type DiaryFacts } from '../domain/index.ts';

export interface TitleClaim {
  titleKey: string;
  claimedAt: string;
}

function claimFromRow(row: DbRow): TitleClaim {
  return { titleKey: row.title_key, claimedAt: isoTimestamp(row.claimed_at) };
}

export function titleClaimRead(tx: Transaction, userId: string, titleKey: string): Read<TitleClaim | null> {
  return {
    query: tx`
      select title_key, claimed_at from public.diary_claims
      where user_id = ${userId} and title_key = ${titleKey}`,
    parse: ([row]) => (row === undefined ? null : claimFromRow(row)),
  };
}

export function diaryFactsRead(tx: Transaction, userId: string): Read<DiaryFacts> {
  return { query: tx`select private.diary_facts(${userId}) as facts`, parse: ([row]) => row.facts };
}

export async function insertTitleClaim(tx: Transaction, userId: string, titleKey: string): Promise<TitleClaim> {
  const [row] = await tx`
    insert into public.diary_claims (user_id, title_key) values (${userId}, ${titleKey})
    returning title_key, claimed_at`;
  await tx`
    update public.profiles set title_key = ${titleKey}, updated_at = now()
    where id = ${userId} and title_key is null`;
  return claimFromRow(row);
}
