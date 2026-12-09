import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { SpotifyClient } from '../spotify/client.js';
import type { TimeRange } from '../spotify/types.js';
import { runTool } from './helpers.js';

export function registerProfileTools(
  server: McpServer,
  spotifyClient: SpotifyClient,
): void {
  server.registerTool(
    'get_music_profile',
    {
      title: 'Get Music Profile',
      description:
        'Retrieves a compact summary of the user’s Spotify taste profile: top artists (with genres), top tracks, genre distribution, and recently played tracks across a time range.',
      inputSchema: {
        timeRange: z
          .enum(['short_term', 'medium_term', 'long_term'])
          .default('medium_term')
          .describe(
            'Listening window: short_term (~4 weeks), medium_term (~6 months), or long_term (several years).',
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(15)
          .describe('Max number of top artists, top tracks, and recent plays to return.'),
        includeRecent: z
          .boolean()
          .default(true)
          .describe('Include recently played tracks alongside top items.'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ timeRange, limit, includeRecent }) =>
      runTool(async () => {
        const range: TimeRange = timeRange;
        const warnings: string[] = [];
        const [profile, topArtists, topTracks, recentlyPlayed] = await Promise.all([
          spotifyClient.getMe(),
          spotifyClient.getTopArtists(range, limit),
          spotifyClient.getTopTracks(range, limit),
          includeRecent
            ? spotifyClient.getRecentlyPlayed(limit).catch((err: unknown) => {
                const msg = err instanceof Error ? err.message : String(err);
                warnings.push(`recentlyPlayed unavailable: ${msg}`);
                return [];
              })
            : Promise.resolve([]),
        ]);

        const genreCounts = new Map<string, number>();
        for (const artist of topArtists) {
          for (const genre of artist.genres ?? []) {
            genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
          }
        }

        const topGenres = [...genreCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 12)
          .map(([genre, count]) => ({ genre, count }));

        return {
          user: profile,
          timeRange: range,
          topGenres,
          topArtists,
          topTracks,
          ...(includeRecent ? { recentlyPlayed } : {}),
          ...(warnings.length > 0 ? { warnings } : {}),
        };
      }),
  );

  server.registerTool(
    'get_now_playing',
    {
      title: 'Get Now Playing',
      description:
        'Returns what is currently playing on the user’s Spotify account, active device, playback state, and the next up to 5 tracks in the queue.',
      inputSchema: {},
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async () => runTool(async () => spotifyClient.getCurrentlyPlaying()),
  );

  server.registerTool(
    'get_saved_tracks',
    {
      title: 'Get Saved Tracks',
      description:
        'Lists tracks saved in the user’s Liked Songs library (paginated) in compact format.',
      inputSchema: {
        limit: z.number().int().min(1).max(50).default(20),
        offset: z.number().int().min(0).default(0),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ limit, offset }) =>
      runTool(async () => spotifyClient.getSavedTracks(limit, offset)),
  );
}
