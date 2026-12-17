import { parseLegacyMove } from "./moves.js";
import { CURRENT_VERSION, JosekiDataSchema, type JosekiData } from "./schema.js";

/*
 * Saved-data history:
 *  - original: a bare array of { id, comment, moves: ["x,y" | "pass"] }
 *  - "v0":     same array, each joseki gains `enabled`
 *  - v1:       { version: 1, groups: [{ name, enabled, josekis }] }
 *  - v2:       moves become "x,y,auto" / "p,auto"; adds userSettings
 *  - v3:       (this rebuild) moves become objects, groups get ids,
 *              userSettings is renamed settings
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
 * validate it. Throws if the result does not match the schema.
 */
export function upgradeJosekiData(input: unknown): JosekiData {
  const data = structuredClone(input) as Legacy;
  if (data === null || typeof data !== "object") {
    throw new Error("Joseki data must be an object or array");
  }
  const upgraded = toV3(toV2(toV1(data)));
  if (upgraded.version !== CURRENT_VERSION) {
    throw new Error(`Unknown joseki data version ${upgraded.version}`);
  }
  return JosekiDataSchema.parse(upgraded);
}
