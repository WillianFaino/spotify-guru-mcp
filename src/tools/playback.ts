import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { SpotifyClient } from '../spotify/client.js';
import { runTool } from './helpers.js';

export function registerPlaybackTools(
  server: McpServer,
  spotifyClient: SpotifyClient,
): void {
  server.registerTool(
    'get_devices',
    {
      title: 'Get Devices',
      description:
        'Lists available Spotify Connect playback devices (desktop, phone, speakers, web player) and which one is active.',
      inputSchema: {},
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async () => runTool(async () => ({ devices: await spotifyClient.getDevices() })),
  );

  server.registerTool(
    'control_playback',
    {
      title: 'Control Playback (DJ Mode)',
      description:
        'Controls Spotify Premium playback: play tracks/playlists, pause, skip next/previous, enqueue tracks, or transfer playback to another device.',
      inputSchema: {
        action: z.enum(['play', 'pause', 'next', 'previous', 'queue', 'transfer']),
        deviceId: z
          .string()
          .optional()
          .describe('Target device ID (required for transfer, optional otherwise).'),
        uris: z
          .array(z.string().min(1))
          .optional()
          .describe('Track URIs for play or queue actions (first URI is queued when using queue).'),
        contextUri: z
          .string()
          .optional()
          .describe('Album, artist, or playlist URI to play (only for play action).'),
        offsetPosition: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Track index inside contextUri to start playing from.'),
      },
      annotations: { readOnlyHint: false },
    },
    async ({ action, deviceId, uris, contextUri, offsetPosition }) =>
      runTool(async () => {
        switch (action) {
          case 'play':
            await spotifyClient.play({ deviceId, uris, contextUri, offsetPosition });
            return { ok: true, action, deviceId: deviceId ?? 'active' };
          case 'pause':
            await spotifyClient.pause(deviceId);
            return { ok: true, action, deviceId: deviceId ?? 'active' };
          case 'next':
            await spotifyClient.nextTrack(deviceId);
            return { ok: true, action, deviceId: deviceId ?? 'active' };
          case 'previous':
            await spotifyClient.previousTrack(deviceId);
            return { ok: true, action, deviceId: deviceId ?? 'active' };
          case 'queue': {
            if (!uris || uris.length === 0) {
              throw new Error('At least one track URI in `uris` is required for action="queue".');
            }
            for (const uri of uris) {
              await spotifyClient.addToQueue(uri, deviceId);
            }
            return { ok: true, action, queuedCount: uris.length, uris };
          }
          case 'transfer': {
            if (!deviceId) {
              throw new Error('`deviceId` is required when action="transfer".');
            }
            await spotifyClient.transferPlayback(deviceId, true);
            return { ok: true, action, deviceId };
          }
        }
      }),
  );
}
