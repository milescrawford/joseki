import { z } from "zod";

/*
 * Saved data formats. To change the format: bump CURRENT_VERSION, add a step to
 * upgrade.ts, and add a test with data in the old format. Real users' data in
 * every past format must keep loading (test/legacy-fixtures.json).
 */

/** The current saved-data format: version 4, the joseki graph. */
export const CURRENT_VERSION = 4 as const;

// ---- Version 4: each user's joseki are one graph of positions joined by moves ----

/** A move as stored: "x,y" or "pass". Its color follows from the side to move. */
export const StoredMoveSchema = z.string().regex(/^(pass|(1[0-8]|[0-9]),(1[0-8]|[0-9]))$/);

export const PositionSchema = z.object({
  /** Stable id, never reused. An end point's id is the joseki's id for stats. */
  id: z.string().min(1),
  /** Practice may begin here, with the moves above it already on the board. */
  start: z.literal(true).optional(),
  /** Reaching this position counts as a success. */
  end: z.literal(true).optional(),
  /** Required on start and end points, absent otherwise. */
  name: z.string().min(1).optional(),
  /** Optional notes on any position, shown in the editor. */
  comment: z.string().optional(),
});

/**
 * Stored as a list of positions and a list of moves `[from index, to index, move]`.
 * Position keys (the stones plus the side to move) are not stored; they are
 * recomputed on load by replaying moves from the root (see library.ts).
 */
export const LibrarySchema = z.object({
  version: z.literal(CURRENT_VERSION),
  /** The next id to hand out; ids are never reused. */
  nextId: z.number().int().nonnegative(),
  /** positions[0] is the root: the empty board, black to play. */
  positions: z.array(PositionSchema).min(1),
  moves: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative(), StoredMoveSchema])),
});

export type StoredMove = z.infer<typeof StoredMoveSchema>;
export type Position = z.infer<typeof PositionSchema>;
export type Library = z.infer<typeof LibrarySchema>;

/** The current format. */
export const JosekiDataSchema = LibrarySchema;
export type JosekiData = Library;

// ---- Version 3 (the rebuild before the graph): groups of joseki, each a list of moves ----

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

export const JosekiDataV3Schema = z.object({
  version: z.literal(3),
  groups: z.array(GroupSchema),
  settings: SettingsSchema,
});

export type Joseki = z.infer<typeof JosekiSchema>;
export type JosekiGroup = z.infer<typeof GroupSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type JosekiDataV3 = z.infer<typeof JosekiDataV3Schema>;
