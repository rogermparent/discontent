import { NewerRecordError, RecordUpgradeError } from "./errors";

/**
 * How a type's stored records have changed shape, and how to bring an older
 * one up to date (`ContentTypeConfig.schema`).
 *
 * @example
 * ```ts
 * schema: {
 *   version: 2,
 *   upgrade: {
 *     // from 1 to 2: `time` is `cookTime`
 *     2: ({ time, ...rest }) => ({ ...rest, cookTime: time }),
 *   },
 * },
 * ```
 */
export interface ContentSchema {
  /** The shape this code reads and writes. Starts at 1, goes up by one. */
  version: number;
  /**
   * For each version after 1, the step that makes a record of it out of one of
   * the version before. Pure: it runs on every read of an older record, so it
   * reads nothing else and always gives the same answer. A step stays here for
   * as long as a record, or an old commit, may hold the older shape.
   */
  upgrade: Record<number, (data: StoredRecord) => StoredRecord>;
}

export type StoredRecord = Record<string, unknown>;

/**
 * Where a record says its shape. Written only by a type past version 1, so
 * declaring a schema changes no file, and a record that says nothing is
 * version 1.
 */
export const SCHEMA_VERSION_FIELD = "schemaVersion";

interface Typed {
  contentType: string;
  schema?: ContentSchema;
}

export function schemaVersionOf(data: unknown): number {
  const version = (data as StoredRecord | null | undefined)?.[
    SCHEMA_VERSION_FIELD
  ];
  return typeof version === "number" ? version : 1;
}

const currentVersion = (config: Typed) => config.schema?.version ?? 1;

/** Whether newer code than this wrote the record. */
export function isNewerRecord(config: Typed, data: unknown): boolean {
  return schemaVersionOf(data) > currentVersion(config);
}

/**
 * A stored record in the shape this code knows: an older one goes through each
 * step since, and says the version it now is. One that is already current is
 * handed back as it is.
 *
 * So is one that newer code wrote. It is still worth showing (most changes add
 * a field), and what matters is that it isn't saved over: `assertWritable`
 * refuses that.
 */
export function upgradeRecord<TData>(
  config: Typed,
  slug: string,
  data: TData,
): TData {
  const version = currentVersion(config);
  const from = schemaVersionOf(data);
  if (from >= version) return data;
  let record = data as StoredRecord;
  for (let next = from + 1; next <= version; next++) {
    const step = config.schema!.upgrade[next];
    if (!step) {
      throw new RecordUpgradeError(
        config.contentType,
        slug,
        next,
        `there is no step to version ${next}`,
      );
    }
    try {
      record = step(record);
    } catch (error) {
      throw new RecordUpgradeError(
        config.contentType,
        slug,
        next,
        error instanceof Error ? error.message : String(error),
        { cause: error },
      );
    }
  }
  return { ...record, [SCHEMA_VERSION_FIELD]: version } as TData;
}

/**
 * What a write stores: the caller's record, saying its version once the type
 * is past 1. A record that says nothing is taken to be in the current shape,
 * which is what a form gives; one that says an older version is upgraded, and
 * one that says a newer version is refused.
 */
export function recordToStore<TData>(
  config: Typed,
  slug: string,
  data: TData,
): TData {
  if (isNewerRecord(config, data)) {
    throw new NewerRecordError(config.contentType, slug);
  }
  const version = currentVersion(config);
  if (version === 1) return data;
  const said = (data as StoredRecord)[SCHEMA_VERSION_FIELD];
  if (typeof said === "number") return upgradeRecord(config, slug, data);
  return { ...data, [SCHEMA_VERSION_FIELD]: version };
}
