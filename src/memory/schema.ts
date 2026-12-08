import { z } from 'zod';

export const RecommendationStatusSchema = z.enum([
  'suggested',
  'liked',
  'disliked',
  'skipped',
]);

export const RecommendationEntrySchema = z.object({
  uri: z.string().min(1),
  name: z.string().min(1),
  artist: z.string().min(1),
  reason: z.string().default(''),
  mood: z.string().optional(),
  status: RecommendationStatusSchema.default('suggested'),
  feedbackNote: z.string().optional(),
  suggestedAt: z.string(),
  updatedAt: z.string(),
});

export const MoodRecipeSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
  seedArtists: z.array(z.string()).default([]),
  genres: z.array(z.string()).default([]),
  avoid: z.array(z.string()).default([]),
  notes: z.string().default(''),
  updatedAt: z.string(),
});

export const TasteSnapshotSchema = z.object({
  capturedAt: z.string(),
  timeRange: z.enum(['short_term', 'medium_term', 'long_term']),
  topGenres: z.array(
    z.object({
      genre: z.string(),
      count: z.number().int().nonnegative(),
    }),
  ),
  topArtists: z.array(z.string()),
  topTracks: z.array(z.string()),
  note: z.string().optional(),
});

export const BlockItemSchema = z.object({
  type: z.enum(['artist', 'track', 'genre']),
  value: z.string().min(1),
  reason: z.string().optional(),
  addedAt: z.string(),
});

export const GuruMemorySchema = z.object({
  version: z.literal(1).default(1),
  preferences: z.array(z.string()).default([]),
  blocklist: z.array(BlockItemSchema).default([]),
  moodRecipes: z.record(z.string(), MoodRecipeSchema).default({}),
  recommendations: z.array(RecommendationEntrySchema).default([]),
  snapshots: z.array(TasteSnapshotSchema).default([]),
});

export type RecommendationStatus = z.infer<typeof RecommendationStatusSchema>;
export type RecommendationEntry = z.infer<typeof RecommendationEntrySchema>;
export type MoodRecipe = z.infer<typeof MoodRecipeSchema>;
export type TasteSnapshot = z.infer<typeof TasteSnapshotSchema>;
export type BlockItem = z.infer<typeof BlockItemSchema>;
export type GuruMemory = z.infer<typeof GuruMemorySchema>;

export function createEmptyMemory(): GuruMemory {
  return {
    version: 1,
    preferences: [],
    blocklist: [],
    moodRecipes: {},
    recommendations: [],
    snapshots: [],
  };
}
