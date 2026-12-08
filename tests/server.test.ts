import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryStore } from '../src/memory/store.js';
import { createGuruServer } from '../src/server.js';
import type { SpotifyClient } from '../src/spotify/client.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('MCP server registration', () => {
  it('registers all 16 tools and 4 prompts', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'guru-server-test-'));
    tempDirs.push(dir);

    const server = createGuruServer({
      spotifyClient: {} as SpotifyClient,
      memoryStore: new MemoryStore(dir),
    });

    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const toolsResult = await client.listTools();
      const toolNames = toolsResult.tools.map((t) => t.name).sort();

      expect(toolNames).toEqual([
        'add_tracks_to_playlist',
        'capture_taste_snapshot',
        'control_playback',
        'create_playlist',
        'deduplicate_playlist',
        'get_devices',
        'get_guru_memory',
        'get_music_profile',
        'get_my_playlists',
        'get_now_playing',
        'get_playlist_tracks',
        'get_saved_tracks',
        'remove_tracks_from_playlist',
        'reorder_playlist',
        'search_music',
        'update_guru_memory',
      ]);

      const promptsResult = await client.listPrompts();
      const promptNames = promptsResult.prompts.map((p) => p.name).sort();

      expect(promptNames).toEqual([
        'dj-session',
        'guru-musical',
        'library-cleanup',
        'mood-playlist',
      ]);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
