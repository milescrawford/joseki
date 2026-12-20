import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CognitoDirectory, DynamoTarget, S3Source } from "./aws.js";
import { libraryReport } from "./library-report.js";
import { migrate } from "./migrate.js";

/*
 * Copy users' data from the old S3 bucket into the new DynamoDB table.
 *
 *   pnpm --filter @joseki/migrate migrate --table <TableName>            # dry run, changes nothing
 *   pnpm --filter @joseki/migrate migrate --table <TableName> --write    # actually write
 *
 * Safe to re-run: later runs refresh copies whose old file changed, keep data
 * users saved on the new site, and report "conflict" when both changed.
 *
 * Options: --bucket (default joseki), --user-pool (default us-east-1_EveEoZbAP),
 * --only <email> (one user), --overwrite (also replace data saved on the new site),
 * --report <file> (default migration-report.json; contains emails, keep it private).
 *
 *   pnpm --filter @joseki/migrate migrate --library-report   # read-only: version 4 conversion sizes and cases
 *
 * writes migration-report-library.json (contains emails, keep it private) and prints a summary.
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
    "library-report": { type: "boolean", default: false },
  },
});
if (values["library-report"]) {
  const r = await libraryReport(new S3Source(values.bucket!, values.only));
  const file = "migration-report-library.json";
  writeFileSync(file, JSON.stringify(r, null, 2));
  console.log("READ ONLY: version 4 conversion of", values.bucket);
  console.dir(r.summary, { depth: 4 });
  console.log(`Full report: ${file}`);
  process.exit(0);
}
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
