import { gunzipSync, gzipSync } from "node:zlib";
import { ConditionalCheckFailedException, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

/**
 * Per-user records. Each user has at most one item per kind, keyed by their
 * Cognito user id (`sub`): pk = "USER#<sub>", sk = the kind.
 *  - LIBRARY: the joseki graph (format 4), with a revision number `rev` for checked saves
 *  - JOSEKI:  joseki saved before the graph (format 3); read only, converted on load until replaced by LIBRARY
 *  - SCORES:  the score history
 */
export type Kind = "LIBRARY" | "JOSEKI" | "SCORES";

/** DynamoDB items max out at 400 KB; stored data is gzipped and must fit under this. */
export const MAX_STORED_BYTES = 380_000;

export class TooLargeError extends Error {}

/** Item `data` is gzipped JSON (Binary). Older items may hold plain JSON strings. */
export function encodeData(value: unknown): Uint8Array {
  const z = gzipSync(JSON.stringify(value));
  if (z.byteLength > MAX_STORED_BYTES) throw new TooLargeError(`Data too large (${z.byteLength} bytes compressed)`);
  return z;
}

export function decodeData(data: unknown): unknown {
  if (typeof data === "string") return JSON.parse(data);
  return JSON.parse(gunzipSync(data as Uint8Array).toString("utf8"));
}

export interface UserStore {
  get(userId: string, kind: Kind): Promise<unknown | undefined>;
  put(userId: string, kind: Kind, value: unknown): Promise<void>;
  /** The item's value and revision (0 if it has none). */
  getWithRev(userId: string, kind: Kind): Promise<{ value: unknown; rev: number } | undefined>;
  /**
   * Write only if the stored revision is still `baseRev` (0: no item yet). Returns the new revision,
   * or null if the item changed since (another device saved).
   */
  putIfRev(userId: string, kind: Kind, value: unknown, baseRev: number): Promise<number | null>;
}

export class DynamoUserStore implements UserStore {
  private readonly doc: DynamoDBDocumentClient;

  constructor(private readonly table: string, client = new DynamoDBClient({})) {
    this.doc = DynamoDBDocumentClient.from(client);
  }

  async get(userId: string, kind: Kind) {
    const r = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk: `USER#${userId}`, sk: kind } }));
    return r.Item ? decodeData(r.Item.data) : undefined;
  }

  async put(userId: string, kind: Kind, value: unknown) {
    await this.doc.send(
      new PutCommand({
        TableName: this.table,
        Item: { pk: `USER#${userId}`, sk: kind, data: encodeData(value), updatedAt: new Date().toISOString() },
      }),
    );
  }

  async getWithRev(userId: string, kind: Kind) {
    const r = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk: `USER#${userId}`, sk: kind } }));
    return r.Item ? { value: decodeData(r.Item.data), rev: Number(r.Item.rev) || 0 } : undefined;
  }

  async putIfRev(userId: string, kind: Kind, value: unknown, baseRev: number) {
    const rev = baseRev + 1;
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.table,
          Item: { pk: `USER#${userId}`, sk: kind, data: encodeData(value), rev, updatedAt: new Date().toISOString() },
          ...(baseRev === 0
            ? { ConditionExpression: "attribute_not_exists(pk)" }
            : { ConditionExpression: "rev = :base", ExpressionAttributeValues: { ":base": baseRev } }),
        }),
      );
      return rev;
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) return null;
      throw e;
    }
  }
}

/** For tests and local development. */
export class MemoryUserStore implements UserStore {
  readonly items = new Map<string, string>();
  async get(userId: string, kind: Kind) {
    const v = this.items.get(`${userId}/${kind}`);
    return v === undefined ? undefined : JSON.parse(v);
  }
  async put(userId: string, kind: Kind, value: unknown) {
    encodeData(value); // same size limit as DynamoDB
    this.items.set(`${userId}/${kind}`, JSON.stringify(value));
  }
  readonly revs = new Map<string, number>();
  async getWithRev(userId: string, kind: Kind) {
    const value = await this.get(userId, kind);
    return value === undefined ? undefined : { value, rev: this.revs.get(`${userId}/${kind}`) ?? 0 };
  }
  async putIfRev(userId: string, kind: Kind, value: unknown, baseRev: number) {
    const k = `${userId}/${kind}`;
    const exists = this.items.has(k);
    // Like the DynamoDB condition: 0 means "no item yet"; otherwise the stored revision must match.
    if (baseRev === 0 ? exists : !exists || (this.revs.get(k) ?? 0) !== baseRev) return null;
    await this.put(userId, kind, value);
    this.revs.set(k, baseRev + 1);
    return baseRev + 1;
  }
}
