import { createHandler } from "./app.js";
import { DynamoUserStore } from "./store.js";

/** Lambda entry point. TABLE_NAME is set by the infrastructure. */
export const handler = createHandler(new DynamoUserStore(process.env.TABLE_NAME!));
