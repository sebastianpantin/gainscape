import type { DbRow, JsonValue, SqlFragment, Transaction } from './db.ts';

export interface Read<Result> {
  query: SqlFragment;
  parse: (rows: DbRow[]) => Result;
}

type Results<Reads extends readonly Read<unknown>[]> = {
  [Index in keyof Reads]: Reads[Index] extends Read<infer Result> ? Result : never;
};

function commaSeparated(tx: Transaction, fragments: readonly SqlFragment[]): SqlFragment {
  return fragments.reduce((joined, fragment) => tx`${joined}, ${fragment}`);
}

export async function readAlone<Result>({ query, parse }: Read<Result>): Promise<Result> {
  return parse(await query);
}

export async function readTogether<const Reads extends readonly Read<unknown>[]>(
  tx: Transaction,
  reads: Reads,
): Promise<Results<Reads>> {
  const rowsOfEach = reads.map(
    ({ query }) => tx`(select coalesce(json_agg(result), '[]'::json) from (${query}) as result)`,
  );
  const [row] = await tx`select json_build_array(${commaSeparated(tx, rowsOfEach)}) as rows_of_each`;
  return reads.map(({ parse }, index) => parse(row.rows_of_each[index])) as Results<Reads>;
}

export async function writeTogether(tx: Transaction, writes: readonly SqlFragment[]): Promise<void> {
  if (writes.length === 0) return;
  const steps = writes.map((write, index) => tx`${tx(`write_${index}`)} as (${write})`);
  await tx`with ${commaSeparated(tx, steps)} select 1`;
}

type StoredRow = Readonly<Record<string, unknown>>;

function rowsOfTable(tx: Transaction, table: string, rows: readonly StoredRow[]): SqlFragment {
  return tx`jsonb_populate_recordset(null::${tx(table)}, ${tx.json(rows as unknown as JsonValue)})`;
}

export function insertRows(tx: Transaction, table: string, rows: readonly StoredRow[]): SqlFragment {
  const columns = tx(Object.keys(rows[0]));
  return tx`insert into ${tx(table)} (${columns}) select ${columns} from ${rowsOfTable(tx, table, rows)}`;
}

interface Replacement {
  table: string;
  key: readonly string[];
  scope: SqlFragment;
  rows: readonly StoredRow[];
  touchesUpdatedAt?: boolean;
}

function upsertChangedRows(tx: Transaction, { table, key, rows, touchesUpdatedAt }: Replacement): SqlFragment {
  const values = Object.keys(rows[0]).filter((column) => !key.includes(column));
  const stored = commaSeparated(
    tx,
    values.map((column) => tx`target.${tx(column)}`),
  );
  const incoming = commaSeparated(
    tx,
    values.map((column) => tx`excluded.${tx(column)}`),
  );
  const assignments = values.map((column) => tx`${tx(column)} = excluded.${tx(column)}`);
  if (touchesUpdatedAt) assignments.push(tx`updated_at = now()`);
  const columns = tx(Object.keys(rows[0]));
  return tx`
    insert into ${tx(table)} as target (${columns})
    select ${columns} from ${rowsOfTable(tx, table, rows)}
    on conflict (${tx([...key])}) do update set ${commaSeparated(tx, assignments)}
    where (${stored}) is distinct from (${incoming})`;
}

export function replaceRows(tx: Transaction, replacement: Replacement): SqlFragment[] {
  const { table, key, scope, rows } = replacement;
  if (rows.length === 0) return [tx`delete from ${tx(table)} where ${scope}`];
  const keyColumns = tx([...key]);
  return [
    tx`delete from ${tx(table)}
       where ${scope} and (${keyColumns}) not in (select ${keyColumns} from ${rowsOfTable(tx, table, rows)})`,
    upsertChangedRows(tx, replacement),
  ];
}
