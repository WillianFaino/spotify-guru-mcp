import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { SpotifyClient } from '../spotify/client.js';
import { normalizeTrackKey } from '../spotify/mappers.js';
import type { CompactPlaylistTrack } from '../spotify/types.js';
import { runTool } from './helpers.js';

interface DuplicateOccurrence {
  reason: 'exact_uri' | 'normalized_title_artist';
  keptPosition: number;
  keptUri: string;
  duplicatePosition: number;
  duplicateUri: string;
  name: string;
  artists: string[];
}

export function findPlaylistDuplicates(
  items: CompactPlaylistTrack[],
  includeNearDuplicates = true,
): DuplicateOccurrence[] {
  const seenUris = new Map<string, CompactPlaylistTrack>();
  const seenNormalized = new Map<string, CompactPlaylistTrack>();
  const duplicates: DuplicateOccurrence[] = [];

  for (const track of items) {
    const exactMatch = seenUris.get(track.uri);
    if (exactMatch) {
      duplicates.push({
        reason: 'exact_uri',
        keptPosition: exactMatch.position,
        keptUri: exactMatch.uri,
        duplicatePosition: track.position,
        duplicateUri: track.uri,
        name: track.name,
        artists: track.artists,
      });
      continue;
    }

    seenUris.set(track.uri, track);

    if (includeNearDuplicates) {
      const key = normalizeTrackKey(track.name, track.artists[0] ?? '');
      const nearMatch = seenNormalized.get(key);
      if (nearMatch) {
        duplicates.push({
          reason: 'normalized_title_artist',
          keptPosition: nearMatch.position,
          keptUri: nearMatch.uri,
          duplicatePosition: track.position,
          duplicateUri: track.uri,
          name: track.name,
          artists: track.artists,
        });
        continue;
      }
      seenNormalized.set(key, track);
    }
  }

  return duplicates;
}

export function registerPlaylistTools(
  server: McpServer,
  spotifyClient: SpotifyClient,
): void {
  server.registerTool(
    'get_my_playlists',
    {
      title: 'Get My Playlists',
      description: 'Lists the current user’s playlists with track counts and snapshot IDs.',
      inputSchema: {
        limit: z.number().int().min(1).max(50).default(20),
        offset: z.number().int().min(0).default(0),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ limit, offset }) =>
      runTool(async () => spotifyClient.getUserPlaylists(limit, offset)),
  );

  server.registerTool(
    'get_playlist_tracks',
    {
      title: 'Get Playlist Tracks',
      description:
        'Retrieves tracks from a playlist along with positions and an automatic duplicate scan summary.',
      inputSchema: {
        playlistId: z.string().min(1).describe('Spotify playlist ID.'),
        limit: z.number().int().min(1).max(100).default(100),
        offset: z.number().int().min(0).default(0),
        fetchAll: z
          .boolean()
          .default(false)
          .describe('Set true to paginate and return all tracks in the playlist.'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ playlistId, limit, offset, fetchAll }) =>
      runTool(async () => {
        const result = await spotifyClient.getPlaylistTracks(playlistId, {
          limit,
          offset,
          fetchAll,
        });
        const duplicates = findPlaylistDuplicates(result.items, true);
        return {
          ...result,
          duplicateSummary: {
            count: duplicates.length,
            duplicates,
          },
        };
      }),
  );

  server.registerTool(
    'create_playlist',
    {
      title: 'Create Playlist',
      description: 'Creates a new playlist on the user’s Spotify account.',
      inputSchema: {
        name: z.string().min(1).describe('Playlist title.'),
        description: z.string().default('').describe('Playlist description.'),
        isPublic: z
          .boolean()
          .default(false)
          .describe('Whether the playlist is public (default: private).'),
      },
      annotations: { readOnlyHint: false },
    },
    async ({ name, description, isPublic }) =>
      runTool(async () =>
        spotifyClient.createPlaylist({ name, description, isPublic }),
      ),
  );

  server.registerTool(
    'add_tracks_to_playlist',
    {
      title: 'Add Tracks to Playlist',
      description:
        'Adds track URIs to a playlist. Set skipDuplicates=true to avoid inserting tracks already present in the playlist.',
      inputSchema: {
        playlistId: z.string().min(1),
        uris: z
          .array(z.string().min(1))
          .min(1)
          .describe('Spotify track URIs (e.g. "spotify:track:...").'),
        position: z.number().int().min(0).optional(),
        skipDuplicates: z
          .boolean()
          .default(true)
          .describe('Skip URIs that already exist in the playlist.'),
      },
      annotations: { readOnlyHint: false },
    },
    async ({ playlistId, uris, position, skipDuplicates }) =>
      runTool(async () => {
        let urisToAdd = uris;
        let skippedUris: string[] = [];

        if (skipDuplicates) {
          const existing = await spotifyClient.getPlaylistTracks(playlistId, {
            fetchAll: true,
          });
          const existingSet = new Set(existing.items.map((item) => item.uri));
          skippedUris = uris.filter((uri) => existingSet.has(uri));
          urisToAdd = uris.filter((uri) => !existingSet.has(uri));
        }

        if (urisToAdd.length === 0) {
          return {
            addedCount: 0,
            skippedCount: skippedUris.length,
            skippedUris,
            message: 'All requested tracks are already in the playlist.',
          };
        }

        const res = await spotifyClient.addTracksToPlaylist(
          playlistId,
          urisToAdd,
          position,
        );
        return {
          addedCount: urisToAdd.length,
          addedUris: urisToAdd,
          skippedCount: skippedUris.length,
          skippedUris,
          snapshotId: res.snapshotId,
        };
      }),
  );

  server.registerTool(
    'remove_tracks_from_playlist',
    {
      title: 'Remove Tracks from Playlist (Safe Mode)',
      description:
        'Removes track URIs from an existing playlist. Safe Mode: confirm defaults to false (dry-run preview with zero mutations). Ask the user for confirmation and call again with confirm=true to execute.',
      inputSchema: {
        playlistId: z.string().min(1),
        uris: z.array(z.string().min(1)).min(1),
        confirm: z
          .boolean()
          .default(false)
          .describe('Must be true to mutate Spotify. Defaults to false (dry-run preview).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ playlistId, uris, confirm }) =>
      runTool(async () => {
        const current = await spotifyClient.getPlaylistTracks(playlistId, {
          fetchAll: true,
        });
        const uriSet = new Set(uris);
        const matches = current.items.filter((item) => uriSet.has(item.uri));

        if (!confirm) {
          return {
            dryRun: true,
            action: 'remove_tracks_from_playlist',
            playlistId,
            matchedCount: matches.length,
            tracksToRemove: matches.map((m) => ({
              position: m.position,
              uri: m.uri,
              name: m.name,
              artists: m.artists,
            })),
            message:
              'Dry-run preview only. Show these tracks to the user and re-run with confirm=true to remove them.',
          };
        }

        if (matches.length === 0) {
          return {
            dryRun: false,
            removedCount: 0,
            message: 'No matching tracks found in the playlist.',
          };
        }

        const uniqueUrisToRemove = [...new Set(matches.map((m) => m.uri))].map((uri) => ({
          uri,
        }));
        const res = await spotifyClient.removeTracksFromPlaylist(
          playlistId,
          uniqueUrisToRemove,
          current.snapshotId,
        );

        return {
          dryRun: false,
          removedCount: matches.length,
          removedUris: uniqueUrisToRemove.map((t) => t.uri),
          snapshotId: res.snapshotId,
        };
      }),
  );

  server.registerTool(
    'deduplicate_playlist',
    {
      title: 'Deduplicate Playlist (Safe Mode)',
      description:
        'Finds duplicate tracks in a playlist (both exact URIs and normalized title+artist matches like Remastered/Deluxe versions). Safe Mode: confirm defaults to false (dry-run preview). Call with confirm=true after user approval to remove duplicates.',
      inputSchema: {
        playlistId: z.string().min(1),
        includeNearDuplicates: z
          .boolean()
          .default(true)
          .describe('Detect normalized title+artist matches across different releases.'),
        confirm: z
          .boolean()
          .default(false)
          .describe('Must be true to remove duplicates. Defaults to false (dry-run preview).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ playlistId, includeNearDuplicates, confirm }) =>
      runTool(async () => {
        const current = await spotifyClient.getPlaylistTracks(playlistId, {
          fetchAll: true,
        });
        const duplicates = findPlaylistDuplicates(
          current.items,
          includeNearDuplicates,
        );

        if (!confirm) {
          return {
            dryRun: true,
            action: 'deduplicate_playlist',
            playlistId,
            totalTracks: current.total,
            duplicatesFound: duplicates.length,
            duplicates,
            message:
              duplicates.length === 0
                ? 'No duplicates found in this playlist.'
                : 'Dry-run preview only. Present the duplicate list to the user and re-run with confirm=true to remove them.',
          };
        }

        if (duplicates.length === 0) {
          return {
            dryRun: false,
            removedCount: 0,
            message: 'No duplicates to remove.',
          };
        }

        const grouped = new Map<string, number[]>();
        for (const dup of duplicates) {
          const list = grouped.get(dup.duplicateUri) ?? [];
          list.push(dup.duplicatePosition);
          grouped.set(dup.duplicateUri, list);
        }

        const payload = [...grouped.entries()].map(([uri, positions]) => ({
          uri,
          positions,
        }));

        const res = await spotifyClient.removeTracksFromPlaylist(
          playlistId,
          payload,
          current.snapshotId,
        );

        return {
          dryRun: false,
          removedCount: duplicates.length,
          removed: duplicates,
          snapshotId: res.snapshotId,
        };
      }),
  );

  server.registerTool(
    'reorder_playlist',
    {
      title: 'Reorder Playlist (Safe Mode)',
      description:
        'Moves a range of tracks within a playlist from rangeStart to insertBefore. Safe Mode: confirm defaults to false (dry-run preview). Call with confirm=true after user approval.',
      inputSchema: {
        playlistId: z.string().min(1),
        rangeStart: z.number().int().min(0),
        insertBefore: z.number().int().min(0),
        rangeLength: z.number().int().min(1).default(1),
        confirm: z
          .boolean()
          .default(false)
          .describe('Must be true to execute the reorder. Defaults to false (dry-run preview).'),
      },
      annotations: { readOnlyHint: false },
    },
    async ({ playlistId, rangeStart, insertBefore, rangeLength, confirm }) =>
      runTool(async () => {
        const current = await spotifyClient.getPlaylistTracks(playlistId, {
          fetchAll: true,
        });
        const movedTracks = current.items.slice(rangeStart, rangeStart + rangeLength);

        if (!confirm) {
          return {
            dryRun: true,
            action: 'reorder_playlist',
            playlistId,
            rangeStart,
            insertBefore,
            rangeLength,
            tracksBeingMoved: movedTracks.map((t) => ({
              position: t.position,
              uri: t.uri,
              name: t.name,
              artists: t.artists,
            })),
            message:
              'Dry-run preview only. Confirm with the user and re-run with confirm=true to apply the new order.',
          };
        }

        const res = await spotifyClient.reorderPlaylistItems(playlistId, {
          rangeStart,
          insertBefore,
          rangeLength,
          snapshotId: current.snapshotId,
        });

        return {
          dryRun: false,
          reorderedCount: movedTracks.length,
          rangeStart,
          insertBefore,
          rangeLength,
          snapshotId: res.snapshotId,
        };
      }),
  );
}
