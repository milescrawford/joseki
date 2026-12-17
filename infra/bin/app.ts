import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { App } from "aws-cdk-lib";
import { stages } from "../lib/config.js";
import { JosekiStack } from "../lib/joseki-stack.js";

/*
 * Usage: pnpm --filter @joseki/infra deploy -c stage=staging
 * Build the web app first (pnpm --filter @joseki/web build).
 */
const app = new App();
const stageName = (app.node.tryGetContext("stage") ?? "staging") as keyof typeof stages;
const config = stages[stageName];
if (!config) throw new Error(`Unknown stage ${stageName}; use staging or prod`);

const here = path.dirname(fileURLToPath(import.meta.url));
new JosekiStack(app, `JosekiCat-${config.stage}`, {
  config,
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-1" },
  webDist: path.resolve(here, "../../apps/web/dist"),
});
