import { z } from "zod";

export const MoveSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("play"),
    x: z.number().int().min(0).max(18),
    y: z.number().int().min(0).max(18),
    auto: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("pass"), auto: z.boolean().optional() }),
]);

export const JosekiSchema = z.object({
  id: z.number().int(),
  comment: z.string(),
  enabled: z.boolean(),
  moves: z.array(MoveSchema),
});

export const GroupSchema = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  enabled: z.boolean(),
  josekis: z.array(JosekiSchema),
});

export const SettingsSchema = z.object({
  allowUnrestrictedAutoStones: z.boolean(),
});

/**
 * The current saved-data format. To change it: bump CURRENT_VERSION, add a
 * step to upgrade.ts, and add a test with data in the old format.
 */
export const CURRENT_VERSION = 3 as const;

export const JosekiDataSchema = z.object({
  version: z.literal(CURRENT_VERSION),
  groups: z.array(GroupSchema),
  settings: SettingsSchema,
});

export type Joseki = z.infer<typeof JosekiSchema>;
export type JosekiGroup = z.infer<typeof GroupSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type JosekiData = z.infer<typeof JosekiDataSchema>;
