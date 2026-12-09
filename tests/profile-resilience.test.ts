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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'guru-profile-'));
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

describe('get_music_profile resilience', () => {
  it('returns profile, topArtists, and topTracks with a warning when getRecentlyPlayed fails', async () => {
    const mockSpotify: Partial<SpotifyClient> = {
      getMe: vi.fn().mockResolvedValue({ id: 'user-1', displayName: 'Tester' }),
      getTopArtists: vi.fn().mockResolvedValue([
        { id: 'a1', name: 'Artist 1', genres: ['rock'], uri: 'spotify:artist:a1' },
      ]),
      getTopTracks: vi.fn().mockResolvedValue([
        {
          id: 't1',
          uri: 'spotify:track:t1',
          name: 'Track 1',
          artists: ['Artist 1'],
          album: 'Album 1',
          releaseYear: '2020',
          durationMs: 200000,
          explicit: false,
        },
      ]),
      getRecentlyPlayed: vi
        .fn()
        .mockRejectedValue(new Error('Spotify API error (503): Turnstile Unavailable')),
    };

    const { client, cleanup } = await setupServerWithMockSpotify(mockSpotify);
    try {
      const res = await client.callTool({
        name: 'get_music_profile',
        arguments: {},
      });

      expect(res.isError).toBeFalsy();
      const text = (res.content as Array<{ type: string; text: string }>)[0].text;
      const payload = JSON.parse(text);
      expect(payload.user.id).toBe('user-1');
      expect(payload.topArtists).toHaveLength(1);
      expect(payload.topTracks).toHaveLength(1);
      expect(payload.recentlyPlayed).toEqual([]);
      expect(payload.warnings).toEqual([
        'recentlyPlayed unavailable: Spotify API error (503): Turnstile Unavailable',
      ]);
    } finally {
      await cleanup();
    }
  });
});
