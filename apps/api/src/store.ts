import { gunzipSync, gzipSync } from "node:zlib";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

/**
 * Per-user records. Each user has at most one item per kind, keyed by their
 * Cognito user id (`sub`): pk = "USER#<sub>", sk = "JOSEKI" | "SCORES".
 */
export type Kind = "JOSEKI" | "SCORES";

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
}
