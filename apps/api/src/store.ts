import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

/**
 * Per-user records. Each user has at most one item per kind, keyed by their
 * Cognito user id (`sub`): pk = "USER#<sub>", sk = "JOSEKI" | "SCORES".
 */
export type Kind = "JOSEKI" | "SCORES";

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
    return r.Item ? JSON.parse(r.Item.data as string) : undefined;
  }

  async put(userId: string, kind: Kind, value: unknown) {
    await this.doc.send(
      new PutCommand({
        TableName: this.table,
        Item: { pk: `USER#${userId}`, sk: kind, data: JSON.stringify(value), updatedAt: new Date().toISOString() },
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
    this.items.set(`${userId}/${kind}`, JSON.stringify(value));
  }
}
