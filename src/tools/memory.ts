import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { MemoryStore } from '../memory/store.js';
import type { SpotifyClient } from '../spotify/client.js';
import { runTool } from './helpers.js';

export function registerMemoryTools(
  server: McpServer,
  spotifyClient: SpotifyClient,
  memoryStore: MemoryStore,
): void {
  server.registerTool(
    'get_guru_memory',
    {
      title: 'Get Guru Memory',
      description:
        'Reads the Musical Guru’s persistent local memory: explicit preferences, blocklist, saved mood recipes, recommendation history (to avoid repeats), and taste evolution snapshots.',
      inputSchema: {
        section: z
          .enum([
            'all',
            'preferences',
            'blocklist',
            'moodRecipes',
            'recommendations',
            'snapshots',
          ])
          .default('all'),
        limit: z.number().int().min(1).max(200).default(50),
        statusFilter: z
          .enum(['suggested', 'liked', 'disliked', 'skipped'])
          .optional()
          .describe('Optional filter when reading recommendations.'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ section, limit, statusFilter }) =>
      runTool(async () =>
        memoryStore.query({ section, limit, statusFilter }),
      ),
  );

  server.registerTool(
    'update_guru_memory',
    {
      title: 'Update Guru Memory',
      description:
        'Updates the Musical Guru’s persistent local memory: add/remove preferences or blocklist entries, save mood recipes, log recommended tracks, or record user feedback (liked/disliked/skipped).',
      inputSchema: {
        operation: z.enum([
          'add_preference',
          'remove_preference',
          'add_block',
          'remove_block',
          'upsert_mood_recipe',
          'log_recommendation',
          'update_feedback',
        ]),
        preference: z.string().optional(),
        blockType: z.enum(['artist', 'track', 'genre']).optional(),
        blockValue: z.string().optional(),
        blockReason: z.string().optional(),
        moodKey: z.string().optional(),
        moodName: z.string().optional(),
        moodDescription: z.string().optional(),
        seedArtists: z.array(z.string()).optional(),
        genres: z.array(z.string()).optional(),
        avoid: z.array(z.string()).optional(),
        notes: z.string().optional(),
        trackUri: z.string().optional(),
        trackName: z.string().optional(),
        artistName: z.string().optional(),
        reason: z.string().optional(),
        mood: z.string().optional(),
        status: z.enum(['suggested', 'liked', 'disliked', 'skipped']).optional(),
        feedbackNote: z.string().optional(),
      },
      annotations: { readOnlyHint: false },
    },
    async (args) =>
      runTool(async () => {
        switch (args.operation) {
          case 'add_preference': {
            if (!args.preference) {
              throw new Error('`preference` is required for add_preference.');
            }
            const next = await memoryStore.addPreference(args.preference);
            return { ok: true, operation: args.operation, preferences: next.preferences };
          }
          case 'remove_preference': {
            if (!args.preference) {
              throw new Error('`preference` is required for remove_preference.');
            }
            const next = await memoryStore.removePreference(args.preference);
            return { ok: true, operation: args.operation, preferences: next.preferences };
          }
          case 'add_block': {
            if (!args.blockType || !args.blockValue) {
              throw new Error('`blockType` and `blockValue` are required for add_block.');
            }
            const next = await memoryStore.addBlock({
              type: args.blockType,
              value: args.blockValue,
              reason: args.blockReason,
            });
            return { ok: true, operation: args.operation, blocklist: next.blocklist };
          }
          case 'remove_block': {
            if (!args.blockType || !args.blockValue) {
              throw new Error('`blockType` and `blockValue` are required for remove_block.');
            }
            const next = await memoryStore.removeBlock({
              type: args.blockType,
              value: args.blockValue,
            });
            return { ok: true, operation: args.operation, blocklist: next.blocklist };
          }
          case 'upsert_mood_recipe': {
            if (!args.moodKey) {
              throw new Error('`moodKey` is required for upsert_mood_recipe.');
            }
            const next = await memoryStore.upsertMoodRecipe({
              key: args.moodKey,
              name: args.moodName,
              description: args.moodDescription,
              seedArtists: args.seedArtists,
              genres: args.genres,
              avoid: args.avoid,
              notes: args.notes,
            });
            return { ok: true, operation: args.operation, moodRecipes: next.moodRecipes };
          }
          case 'log_recommendation': {
            if (!args.trackUri || !args.trackName || !args.artistName) {
              throw new Error(
                '`trackUri`, `trackName`, and `artistName` are required for log_recommendation.',
              );
            }
            const next = await memoryStore.logRecommendation({
              uri: args.trackUri,
              name: args.trackName,
              artist: args.artistName,
              reason: args.reason,
              mood: args.mood,
              status: args.status,
              feedbackNote: args.feedbackNote,
            });
            return {
              ok: true,
              operation: args.operation,
              recommendationsCount: next.recommendations.length,
            };
          }
          case 'update_feedback': {
            if (!args.trackUri || !args.status) {
              throw new Error('`trackUri` and `status` are required for update_feedback.');
            }
            const next = await memoryStore.updateRecommendationFeedback({
              uri: args.trackUri,
              status: args.status,
              feedbackNote: args.feedbackNote,
            });
            return {
              ok: true,
              operation: args.operation,
              updated: next.recommendations.find((r) => r.uri === args.trackUri),
            };
          }
        }
      }),
  );

  server.registerTool(
    'capture_taste_snapshot',
    {
      title: 'Capture Taste Snapshot',
      description:
        'Captures a timestamped snapshot of the user’s current top genres, artists, and tracks from Spotify and saves it to Guru memory to track musical evolution over time.',
      inputSchema: {
        timeRange: z
          .enum(['short_term', 'medium_term', 'long_term'])
          .default('short_term'),
        note: z.string().optional().describe('Optional context note (e.g. "Winter 2026 phase").'),
      },
      annotations: { readOnlyHint: false },
    },
    async ({ timeRange, note }) =>
      runTool(async () => {
        const [topArtists, topTracks] = await Promise.all([
          spotifyClient.getTopArtists(timeRange, 15),
          spotifyClient.getTopTracks(timeRange, 15),
        ]);

        const genreCounts = new Map<string, number>();
        for (const artist of topArtists) {
          for (const genre of artist.genres ?? []) {
            genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
          }
        }

        const topGenres = [...genreCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([genre, count]) => ({ genre, count }));

        const snapshot = {
          capturedAt: new Date().toISOString(),
          timeRange,
          topGenres,
          topArtists: topArtists.slice(0, 10).map((a) => a.name),
          topTracks: topTracks
            .slice(0, 10)
            .map((t) => `${t.name} — ${t.artists.join(', ')}`),
          ...(note ? { note } : {}),
        };

        const memory = await memoryStore.addSnapshot(snapshot);
        return {
          snapshot,
          totalSnapshots: memory.snapshots.length,
        };
      }),
  );
}
