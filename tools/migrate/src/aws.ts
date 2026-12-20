import { CognitoIdentityProviderClient, ListUsersCommand } from "@aws-sdk/client-cognito-identity-provider";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { gzipSync } from "node:zlib";
import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import type { Directory, Kind, OldFile, OldUser, Source, Target, TargetItem } from "./migrate.js";

const region = "us-east-1";

/** Reads <email>/joseki.json and <email>/scores.json from the old bucket. Read-only. */
export class S3Source implements Source {
  private s3 = new S3Client({ region });
  constructor(private bucket: string, private only?: string) {}

  private async read(key: string): Promise<OldFile> {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return { content: JSON.parse(await r.Body!.transformToString("utf-8")), modified: r.LastModified!.toISOString() };
  }

  async *users(): AsyncIterable<OldUser> {
    const files = new Map<string, Set<string>>();
    let token: string | undefined;
    do {
      const r = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, ContinuationToken: token }));
      for (const o of r.Contents ?? []) {
        const i = o.Key!.lastIndexOf("/");
        if (i <= 0) continue;
        const email = o.Key!.slice(0, i);
        const name = o.Key!.slice(i + 1);
        if (!files.has(email)) files.set(email, new Set());
        files.get(email)!.add(name);
      }
      token = r.NextContinuationToken;
    } while (token);

    for (const [email, names] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
      if (this.only && email.toLowerCase() !== this.only.toLowerCase()) continue;
      const u: OldUser = { email };
      try {
        if (names.has("joseki.json")) u.joseki = await this.read(`${email}/joseki.json`);
      } catch (e) {
        u.joseki = { content: { unreadable: String(e) }, modified: new Date(0).toISOString() };
      }
      try {
        if (names.has("scores.json")) u.scores = await this.read(`${email}/scores.json`);
      } catch {
        /* unreadable scores are dropped */
      }
      yield u;
    }
  }
}

/** Finds Cognito users by email. Read-only. */
export class CognitoDirectory implements Directory {
  private c = new CognitoIdentityProviderClient({ region });
  constructor(private userPoolId: string) {}
  async subsForEmail(email: string) {
    const r = await this.c.send(
      new ListUsersCommand({ UserPoolId: this.userPoolId, Filter: `email = "${email.replace(/"/g, '\\"')}"`, AttributesToGet: ["sub"] }),
    );
    return (r.Users ?? []).flatMap((u) => u.Attributes?.filter((a) => a.Name === "sub").map((a) => a.Value!) ?? []);
  }
}

/** The new DynamoDB table, same item layout as apps/api/src/store.ts. */
export class DynamoTarget implements Target {
  private doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }));
  constructor(private table: string) {}
  async get(sub: string, kind: Kind): Promise<TargetItem | undefined> {
    const r = await this.doc.send(
      new GetCommand({ TableName: this.table, Key: { pk: `USER#${sub}`, sk: kind }, ProjectionExpression: "updatedAt, sourceModified" }),
    );
    return r.Item ? { updatedAt: String(r.Item.updatedAt ?? ""), sourceModified: r.Item.sourceModified as string | undefined } : undefined;
  }
  async put(sub: string, kind: Kind, value: unknown, sourceModified: string) {
    // Bump the revision (as the API's saves do), so a page holding an older copy is told to reload.
    const r = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk: `USER#${sub}`, sk: kind }, ProjectionExpression: "rev" }));
    const rev = (Number(r.Item?.rev) || 0) + 1;
    await this.doc.send(
      new PutCommand({
        TableName: this.table,
        Item: { pk: `USER#${sub}`, sk: kind, data: gzipSync(JSON.stringify(value)), rev, updatedAt: new Date().toISOString(), sourceModified },
      }),
    );
  }
}
