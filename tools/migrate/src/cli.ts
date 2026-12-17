import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CognitoDirectory, DynamoTarget, S3Source } from "./aws.js";
import { migrate } from "./migrate.js";

/*
 * Copy users' data from the old S3 bucket into the new DynamoDB table.
 *
 *   pnpm --filter @joseki/migrate migrate --table <TableName>            # dry run, changes nothing
 *   pnpm --filter @joseki/migrate migrate --table <TableName> --write    # actually write
 *
 * Options: --bucket (default joseki), --user-pool (default us-east-1_EveEoZbAP),
 * --only <email> (one user), --overwrite (replace users who already have new data),
 * --report <file> (default migration-report.json; contains emails, keep it private).
 */
const { values } = parseArgs({
  options: {
    table: { type: "string" },
    bucket: { type: "string", default: "joseki" },
    "user-pool": { type: "string", default: "us-east-1_EveEoZbAP" },
    only: { type: "string" },
    write: { type: "boolean", default: false },
    overwrite: { type: "boolean", default: false },
    report: { type: "string", default: "migration-report.json" },
  },
});
if (!values.table) {
  console.error("--table is required (the TableName output of the stack)");
  process.exit(1);
}

const report = await migrate({
  source: new S3Source(values.bucket!, values.only),
  directory: new CognitoDirectory(values["user-pool"]!),
  target: new DynamoTarget(values.table),
  write: values.write!,
  overwrite: values.overwrite,
});

writeFileSync(values.report!, JSON.stringify(report, null, 2));
console.log(values.write ? "WROTE to" : "DRY RUN (nothing written) for", values.table);
console.log(report.counts);
console.log(`Full report: ${values.report}`);
