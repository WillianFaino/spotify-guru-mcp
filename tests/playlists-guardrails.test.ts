import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../src/memory/store.js';
import { createGuruServer } from '../src/server.js';
import type { SpotifyClient } from '../src/spotify/client.js';

const tempDirs: string[] = [];

async function setupServerWithMockSpotify(mockSpotify: Partial<SpotifyClient>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'guru-guardrails-'));
  tempDirs.push(dir);
  const memoryStore = new MemoryStore(dir);
  const server = createGuruServer({
    spotifyClient: mockSpotify as SpotifyClient,
    memoryStore,
  });

  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    client,
    cleanup: async () => {
      await client.close();
      await server.close();
    },
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

const sampleTracks = {
  total: 3,
  snapshotId: 'snap-1',
  items: [
    {
      position: 0,
      id: '1',
      uri: 'spotify:track:1',
      name: 'Midnight City',
      artists: ['M83'],
      album: 'Hurry Up',
      durationMs: 243000,
    },
    {
      position: 1,
      id: '1b',
      uri: 'spotify:track:1',
      name: 'Midnight City',
      artists: ['M83'],
      album: 'Hurry Up',
      durationMs: 243000,
    },
    {
      position: 2,
      id: '2',
      uri: 'spotify:track:2',
      name: 'Midnight City (Remastered)',
      artists: ['M83'],
      album: 'Deluxe',
      durationMs: 245000,
    },
  ],
};

describe('playlist safe mode guardrails', () => {
  it('remove_tracks_from_playlist previews without mutating when confirm is omitted/false, and executes when confirm=true', async () => {
    const getPlaylistTracks = vi.fn().mockResolvedValue(sampleTracks);
    const removeTracksFromPlaylist = vi.fn().mockResolvedValue({ snapshotId: 'snap-2' });

    const { client, cleanup } = await setupServerWithMockSpotify({
      getPlaylistTracks,
      removeTracksFromPlaylist,
    });

    try {
      const dryRun = await client.callTool({
        name: 'remove_tracks_from_playlist',
        arguments: {
          playlistId: 'pl-1',
          uris: ['spotify:track:1'],
        },
      });
      const dryPayload = JSON.parse((dryRun.content[0] as { text: string }).text);
      expect(dryPayload.dryRun).toBe(true);
      expect(dryPayload.matchedCount).toBe(2);
      expect(removeTracksFromPlaylist).not.toHaveBeenCalled();

      const confirmed = await client.callTool({
        name: 'remove_tracks_from_playlist',
        arguments: {
          playlistId: 'pl-1',
          uris: ['spotify:track:1'],
          confirm: true,
        },
      });
      const execPayload = JSON.parse((confirmed.content[0] as { text: string }).text);
      expect(execPayload.dryRun).toBe(false);
      expect(execPayload.snapshotId).toBe('snap-2');
      expect(removeTracksFromPlaylist).toHaveBeenCalledTimes(1);
    } finally {
      await cleanup();
    }
  });

  it('deduplicate_playlist detects exact and normalized duplicates in dry-run and removes only duplicates on confirm=true', async () => {
    const getPlaylistTracks = vi.fn().mockResolvedValue(sampleTracks);
    const removeTracksFromPlaylist = vi.fn().mockResolvedValue({ snapshotId: 'snap-3' });

    const { client, cleanup } = await setupServerWithMockSpotify({
      getPlaylistTracks,
      removeTracksFromPlaylist,
    });

    try {
      const dryRun = await client.callTool({
        name: 'deduplicate_playlist',
        arguments: { playlistId: 'pl-1' },
      });
      const dryPayload = JSON.parse((dryRun.content[0] as { text: string }).text);
      expect(dryPayload.dryRun).toBe(true);
      expect(dryPayload.duplicatesFound).toBe(2);
      expect(removeTracksFromPlaylist).not.toHaveBeenCalled();

      const confirmed = await client.callTool({
        name: 'deduplicate_playlist',
        arguments: { playlistId: 'pl-1', confirm: true },
      });
      const execPayload = JSON.parse((confirmed.content[0] as { text: string }).text);
      expect(execPayload.dryRun).toBe(false);
      expect(execPayload.removedCount).toBe(2);
      expect(removeTracksFromPlaylist).toHaveBeenCalledWith(
        'pl-1',
        [
          { uri: 'spotify:track:1', positions: [1] },
          { uri: 'spotify:track:2', positions: [2] },
        ],
        'snap-1',
      );
    } finally {
      await cleanup();
    }
  });

  it('reorder_playlist previews without mutating when confirm=false and reorders when confirm=true', async () => {
    const getPlaylistTracks = vi.fn().mockResolvedValue(sampleTracks);
    const reorderPlaylistItems = vi.fn().mockResolvedValue({ snapshotId: 'snap-4' });

    const { client, cleanup } = await setupServerWithMockSpotify({
      getPlaylistTracks,
      reorderPlaylistItems,
    });

    try {
      const dryRun = await client.callTool({
        name: 'reorder_playlist',
        arguments: {
          playlistId: 'pl-1',
          rangeStart: 2,
          insertBefore: 0,
        },
      });
      const dryPayload = JSON.parse((dryRun.content[0] as { text: string }).text);
      expect(dryPayload.dryRun).toBe(true);
      expect(dryPayload.tracksBeingMoved).toHaveLength(1);
      expect(reorderPlaylistItems).not.toHaveBeenCalled();

      const confirmed = await client.callTool({
        name: 'reorder_playlist',
        arguments: {
          playlistId: 'pl-1',
          rangeStart: 2,
          insertBefore: 0,
          confirm: true,
        },
      });
      const execPayload = JSON.parse((confirmed.content[0] as { text: string }).text);
      expect(execPayload.dryRun).toBe(false);
      expect(execPayload.snapshotId).toBe('snap-4');
      expect(reorderPlaylistItems).toHaveBeenCalledWith('pl-1', {
        rangeStart: 2,
        insertBefore: 0,
        rangeLength: 1,
        snapshotId: 'snap-1',
      });
    } finally {
      await cleanup();
    }
  });
});
