import { convertToLibrary, indexLibrary, type ConversionReport } from "./library.js";
import { parseLegacyMove } from "./moves.js";
import { CURRENT_VERSION, JosekiDataSchema, JosekiDataV3Schema, type JosekiData, type JosekiDataV3 } from "./schema.js";

/*
 * Saved-data history:
 *  - original: a bare array of { id, comment, moves: ["x,y" | "pass"] }
 *  - "v0":     same array, each joseki gains `enabled`
 *  - v1:       { version: 1, groups: [{ name, enabled, josekis }] }
 *  - v2:       moves become "x,y,auto" / "p,auto"; adds userSettings
 *  - v3:       (this rebuild) moves become objects, groups get ids,
 *              userSettings is renamed settings
 *  - v4:       one graph of positions joined by moves; groups and setup
 *              stones become named start points (library.ts, convertToLibrary)
 */

type Legacy = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function toV1(data: Legacy): Legacy {
  if (Array.isArray(data)) {
    const josekis = data.map((j: Legacy) => ({ enabled: true, ...j }));
    return { version: 1, groups: [{ name: "Existing Josekis", enabled: true, josekis }] };
  }
  return data;
}

function toV2(data: Legacy): Legacy {
  if (data.version >= 2) return data;
  return {
    ...data,
    version: 2,
    userSettings: { allowUnrestrictedAutoStones: false },
    groups: data.groups.map((g: Legacy) => ({
      ...g,
      josekis: g.josekis.map((j: Legacy) => ({
        ...j,
        moves: j.moves.map((m: string) => {
          const mv = parseLegacyMove(m);
          return mv.kind === "pass" ? `p,${!!mv.auto}` : `${mv.x},${mv.y},${!!mv.auto}`;
        }),
      })),
    })),
  };
}

function toV3(data: Legacy): Legacy {
  if (data.version >= 3) return data;
  return {
    version: 3,
    settings: {
      allowUnrestrictedAutoStones: !!data.userSettings?.allowUnrestrictedAutoStones,
    },
    groups: data.groups.map((g: Legacy, i: number) => ({
      id: i + 1,
      name: typeof g.name === "string" && g.name.length > 0 ? g.name : `Group ${i + 1}`,
      enabled: g.enabled !== false,
      josekis: g.josekis.map((j: Legacy) => ({
        id: Number(j.id),
        comment: typeof j.comment === "string" ? j.comment : "",
        enabled: j.enabled !== false,
        moves: j.moves.map(parseLegacyMove),
      })),
    })),
  };
}

/**
 * Bring saved data in any historical format up to the current format and
 * validate it. Throws if the result does not match the schema or breaks a rule
 * of the graph (see indexLibrary).
 */
export function upgradeJosekiData(input: unknown): JosekiData {
  return upgradeWithReport(input).data;
}

/** As upgradeJosekiData, plus what the format 3 to 4 conversion did (null if the data was already format 4). */
export function upgradeWithReport(input: unknown): { data: JosekiData; report: ConversionReport | null } {
  const data = structuredClone(input) as Legacy;
  if (data === null || typeof data !== "object") {
    throw new Error("Joseki data must be an object or array");
  }
  if (!Array.isArray(data) && data.version === CURRENT_VERSION) {
    const library = JosekiDataSchema.parse(data);
    indexLibrary(library);
    return { data: library, report: null };
  }
  const { library, report } = convertToLibrary(upgradeToV3(data));
  return { data: library, report };
}

/** Bring data in a format before 4 up to format 3 (the groups of joseki the 3 to 4 conversion starts from). */
export function upgradeToV3(input: unknown): JosekiDataV3 {
  const data = structuredClone(input) as Legacy;
  if (data === null || typeof data !== "object") throw new Error("Joseki data must be an object or array");
  const v3 = toV3(toV2(toV1(data)));
  if (v3.version !== 3) throw new Error(`Unknown joseki data version ${v3.version}`);
  return JosekiDataV3Schema.parse(v3);
}
