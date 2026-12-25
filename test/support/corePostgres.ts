/**
 * Postgres as a content store and as an index, to find out whether the core's
 * contract holds for a database at the other end of a network. Not an adapter
 * a site can use: nobody runs it, and an adapter nobody runs goes stale.
 */
import { encodeKey, plainKey } from "@discontent/cms/store/keys";
import {
  IndexConflictError,
  type ContentStore,
  type IndexEntry,
  type IndexKey,
  type IndexStore,
  type RangeOptions,
  type RecordChange,
  type RecordData,
} from "@discontent/cms/store/types";

interface Client {
  query(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
  release(): void;
}
interface Pool {
  query: Client["query"];
  connect(): Promise<Client>;
  end(): Promise<void>;
}

async function openPool(schema: string, tables: string): Promise<Pool> {
  const loaded = (await import(
    /* @vite-ignore */ process.env.CORE_PG_CLIENT as string
  )) as { default: { Pool: new (options: object) => Pool } };
  const pool = new loaded.default.Pool({
    connectionString: process.env.CORE_PG_URL,
    options: `-c search_path=${schema}`,
    max: 8,
  });
  const client = await pool.connect();
  try {
    /* One process makes the tables; "if not exists" alone can still race. */
    await client.query("SELECT pg_advisory_lock(7)");
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await client.query(tables);
  } finally {
    await client.query("SELECT pg_advisory_unlock(7)");
    client.release();
  }
  return pool;
}

const lockId = (schema: string, salt: number) => {
  let hash = salt;
  for (const char of schema) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return hash;
};

async function inTransaction<T>(
  pool: Pool,
  lock: number,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    /* Held to the transaction's end, and let go if this process dies. */
    await client.query("SELECT pg_advisory_xact_lock($1)", [lock]);
    const value = await fn(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function postgresContent(schema: string): Promise<ContentStore> {
  const pool = await openPool(
    schema,
    /* `text`, not `jsonb`, which would reorder a record's fields. */
    `CREATE TABLE IF NOT EXISTS record (collection text, id text COLLATE "C",
       data text NOT NULL, PRIMARY KEY (collection, id));
     CREATE TABLE IF NOT EXISTS revision (n integer PRIMARY KEY,
       message text, author text, at bigint);
     CREATE TABLE IF NOT EXISTS change (collection text, id text,
       revision integer, data text, PRIMARY KEY (collection, id, revision));`,
  );
  const lock = lockId(schema, 1);
  const parse = (row?: Record<string, unknown>) =>
    row?.data ? (JSON.parse(row.data as string) as RecordData) : undefined;
  const textOf = async (on: Pick<Pool, "query">, c: string, id: string) =>
    ((
      await on.query(
        "SELECT data FROM record WHERE collection = $1 AND id = $2",
        [c, id],
      )
    ).rows[0]?.data as string | undefined) ?? null;
  const headOf = async (on: Pick<Pool, "query">) => {
    const { rows } = await on.query("SELECT max(n) AS n FROM revision");
    return rows[0].n === null ? null : String(rows[0].n);
  };
  const idsOf = async (on: Pick<Pool, "query">, collection: string) =>
    (
      await on.query(
        "SELECT id FROM record WHERE collection = $1 ORDER BY id",
        [collection],
      )
    ).rows.map(({ id }) => id as string);
  return {
    kind: "postgres",
    capabilities: { history: true, files: false, network: true },
    revision: () => headOf(pool),
    read: async (collection, id) => {
      const data = await textOf(pool, collection, id);
      return data === null ? undefined : JSON.parse(data);
    },
    ids: (collection) => idsOf(pool, collection),
    transact: (meta, fn) =>
      inTransaction(pool, lock, async (client) => {
        const from = await headOf(client);
        const before = new Map<string, [string, string, string | null]>();
        const touch = async (c: string, id: string) => {
          const key = `${c}\0${id}`;
          if (!before.has(key)) {
            before.set(key, [c, id, await textOf(client, c, id)]);
          }
        };
        const set = async (c: string, id: string, data: string) => {
          await touch(c, id);
          await client.query(
            `INSERT INTO record VALUES ($1, $2, $3)
             ON CONFLICT (collection, id) DO UPDATE SET data = $3`,
            [c, id, data],
          );
        };
        const unset = async (c: string, id: string) => {
          await touch(c, id);
          await client.query(
            "DELETE FROM record WHERE collection = $1 AND id = $2",
            [c, id],
          );
        };
        const value = await fn({
          read: async (c, id) => {
            const data = await textOf(client, c, id);
            return data === null ? undefined : JSON.parse(data);
          },
          ids: (c) => idsOf(client, c),
          put: (c, id, data) => set(c, id, JSON.stringify(data)),
          delete: unset,
          move: async (c, oldId, newId) => {
            const data = await textOf(client, c, oldId);
            if (data === null) return;
            await unset(c, oldId);
            await set(c, newId, data);
          },
        });
        const changes: RecordChange[] = [];
        const n = Number(from ?? 0) + 1;
        for (const [collection, id, old] of before.values()) {
          const now = await textOf(client, collection, id);
          if (now === old) continue;
          changes.push({
            collection,
            id,
            kind: now === null ? "delete" : "put",
          });
          await client.query("INSERT INTO change VALUES ($1, $2, $3, $4)", [
            collection,
            id,
            n,
            now,
          ]);
        }
        if (changes.length === 0) {
          return { value, from, revision: from, changes };
        }
        await client.query("INSERT INTO revision VALUES ($1, $2, $3, $4)", [
          n,
          meta.message,
          meta.author?.name ?? "",
          Date.now(),
        ]);
        return { value, from, revision: String(n), changes };
      }),
    changesSince: async (revision) => {
      const n = Number(revision);
      const head = Number((await headOf(pool)) ?? 0);
      if (!Number.isInteger(n) || n < 1 || n > head) return null;
      const { rows } = await pool.query(
        `SELECT DISTINCT c.collection, c.id, r.id IS NULL AS gone
         FROM change c LEFT JOIN record r
           ON r.collection = c.collection AND r.id = c.id
         WHERE c.revision > $1 ORDER BY 1, 2`,
        [n],
      );
      return rows.map(({ collection, id, gone }) => ({
        collection: collection as string,
        id: id as string,
        kind: gone ? ("delete" as const) : ("put" as const),
      }));
    },
    history: async (collection, id, { limit = 50 } = {}) =>
      (
        await pool.query(
          `SELECT v.* FROM change c JOIN revision v ON v.n = c.revision
           WHERE c.collection = $1 AND c.id = $2 ORDER BY v.n DESC LIMIT $3`,
          [collection, id, limit],
        )
      ).rows.map(({ n, message, author, at }) => ({
        revision: String(n),
        message: message as string,
        author: author as string,
        at: Number(at),
      })),
    readAt: async (revision, collection, id) =>
      parse(
        (
          await pool.query(
            `SELECT data FROM change WHERE collection = $1 AND id = $2
             AND revision <= $3 ORDER BY revision DESC LIMIT 1`,
            [collection, id, Number(revision)],
          )
        ).rows[0],
      ),
    close: () => pool.end(),
  };
}

export async function postgresIndex(schema: string): Promise<IndexStore> {
  const pool = await openPool(
    schema,
    `CREATE TABLE IF NOT EXISTS entry (space text, sort bytea, key text,
       value text, PRIMARY KEY (space, sort));
     CREATE TABLE IF NOT EXISTS stamp (space text PRIMARY KEY, n integer);`,
  );
  const writeLock = lockId(schema, 2);
  const exclusiveLock = lockId(schema, 3);
  const bytes = (key: IndexKey) => Buffer.from(encodeKey(key));
  const stampOf = async (on: Pick<Pool, "query">, space: string) => {
    const { rows } = await on.query("SELECT n FROM stamp WHERE space = $1", [
      space,
    ]);
    return rows[0] ? String(rows[0].n) : null;
  };
  return {
    kind: "postgres",
    has: async (space) => (await stampOf(pool, space)) !== null,
    async get<V>(space: string, key: IndexKey) {
      const { rows } = await pool.query(
        "SELECT value FROM entry WHERE space = $1 AND sort = $2",
        [space, bytes(key)],
      );
      return rows[0] ? (JSON.parse(rows[0].value as string) as V) : undefined;
    },
    async range<V>(space: string, options: RangeOptions = {}) {
      const { start, end, reverse, limit, offset } = options;
      const values: unknown[] = [space, limit ?? null, offset ?? 0];
      const where = ["space = $1"];
      if (start !== undefined) {
        where.push(`sort >= $${values.push(bytes(start))}`);
      }
      if (end !== undefined) where.push(`sort < $${values.push(bytes(end))}`);
      const { rows } = await pool.query(
        `SELECT key, value FROM entry WHERE ${where.join(" AND ")}
         ORDER BY sort ${reverse ? "DESC" : "ASC"} LIMIT $2 OFFSET $3`,
        values,
      );
      return rows.map(({ key, value }): IndexEntry<V> => ({
        key: JSON.parse(key as string),
        value: JSON.parse(value as string),
      }));
    },
    count: async (space) =>
      Number(
        (
          await pool.query("SELECT count(*) AS n FROM entry WHERE space = $1", [
            space,
          ])
        ).rows[0].n,
      ),
    stamp: (space) => stampOf(pool, space),
    batch: (space, ops, { clear, expect } = {}) =>
      inTransaction(pool, writeLock, async (client) => {
        if (expect !== undefined && (await stampOf(client, space)) !== expect) {
          throw new IndexConflictError(space);
        }
        if (clear) {
          await client.query("DELETE FROM entry WHERE space = $1", [space]);
        }
        for (const op of ops) {
          if ("put" in op) {
            await client.query(
              `INSERT INTO entry VALUES ($1, $2, $3, $4)
               ON CONFLICT (space, sort) DO UPDATE SET value = $4`,
              [
                space,
                bytes(op.put),
                JSON.stringify(plainKey(op.put)),
                JSON.stringify(op.value),
              ],
            );
          } else if ("remove" in op) {
            await client.query(
              "DELETE FROM entry WHERE space = $1 AND sort = $2",
              [space, bytes(op.remove)],
            );
          } else {
            await client.query(
              "DELETE FROM entry WHERE space = $1 AND sort >= $2 AND sort < $3",
              [space, bytes(op.removeRange.start), bytes(op.removeRange.end)],
            );
          }
        }
        await client.query(
          `INSERT INTO stamp VALUES ($1, 1)
           ON CONFLICT (space) DO UPDATE SET n = stamp.n + 1`,
          [space],
        );
      }),
    exclusive: (fn) => inTransaction(pool, exclusiveLock, () => fn()),
    close: () => pool.end(),
  };
}
