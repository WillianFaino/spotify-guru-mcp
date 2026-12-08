import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { SpotifyClient } from '../spotify/client.js';
import { runTool } from './helpers.js';

export function registerSearchTools(
  server: McpServer,
  spotifyClient: SpotifyClient,
): void {
  server.registerTool(
    'search_music',
    {
      title: 'Search Music',
      description:
        'Searches Spotify catalog for tracks, artists, albums, or playlists. Supports Spotify query filters like artist:, album:, genre:, and year:.',
      inputSchema: {
        query: z
          .string()
          .min(1)
          .describe('Search query (e.g. "Khruangbin" or "genre:ambient year:2020-2026").'),
        types: z
          .array(z.enum(['track', 'artist', 'album', 'playlist']))
          .min(1)
          .default(['track'])
          .describe('Entity types to search for.'),
        limit: z.number().int().min(1).max(25).default(10),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ query, types, limit }) =>
      runTool(async () => spotifyClient.search({ query, types, limit })),
  );
}
