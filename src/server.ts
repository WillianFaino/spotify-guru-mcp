import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { MemoryStore } from './memory/store.js';
import { registerGuruPrompts } from './prompts/guru.js';
import type { SpotifyClient } from './spotify/client.js';
import { registerMemoryTools } from './tools/memory.js';
import { registerPlaybackTools } from './tools/playback.js';
import { registerPlaylistTools } from './tools/playlists.js';
import { registerProfileTools } from './tools/profile.js';
import { registerSearchTools } from './tools/search.js';

export interface GuruServerDeps {
  spotifyClient: SpotifyClient;
  memoryStore: MemoryStore;
}

export function createGuruServer(deps: GuruServerDeps): McpServer {
  const server = new McpServer({
    name: 'spotify-guru-mcp',
    version: '0.1.0',
  });

  registerProfileTools(server, deps.spotifyClient);
  registerSearchTools(server, deps.spotifyClient);
  registerPlaylistTools(server, deps.spotifyClient);
  registerPlaybackTools(server, deps.spotifyClient);
  registerMemoryTools(server, deps.spotifyClient, deps.memoryStore);
  registerGuruPrompts(server);

  return server;
}
