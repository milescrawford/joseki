import starterV2 from "./starter-v2.json";
import { upgradeJosekiData } from "./upgrade.js";
import type { JosekiData } from "./schema.js";

/** The joseki a new user starts with (the old app's starter set). */
export const starterData = (): JosekiData => upgradeJosekiData(starterV2);
