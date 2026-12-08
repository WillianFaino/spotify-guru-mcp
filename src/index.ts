#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { getSpotifyConfig, loadDotEnvIfPresent } from './config.js';
import { MemoryStore } from './memory/store.js';
import { createGuruServer } from './server.js';
import { TokenStore } from './spotify/auth.js';
import { SpotifyClient } from './spotify/client.js';

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const config = getSpotifyConfig();

  const tokenStore = new TokenStore(config.dataDir);
  const memoryStore = new MemoryStore(config.dataDir);
  const spotifyClient = new SpotifyClient({
    clientId: config.clientId,
    tokenStore,
  });

  const server = createGuruServer({ spotifyClient, memoryStore });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error('Fatal error starting spotify-guru-mcp:', error);
  process.exit(1);
});
