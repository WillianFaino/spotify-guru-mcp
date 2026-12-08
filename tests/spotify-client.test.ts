import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TokenStore, type StoredTokens } from '../src/spotify/auth.js';
import { SpotifyApiError, SpotifyClient } from '../src/spotify/client.js';

const tempDirs: string[] = [];

async function createTempTokenStore(initial?: StoredTokens): Promise<TokenStore> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'guru-token-test-'));
  tempDirs.push(dir);
  const store = new TokenStore(dir);
  if (initial) {
    await store.save(initial);
  }
  return store;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('SpotifyClient', () => {
  it('throws AUTH_REQUIRED when no tokens exist', async () => {
    const tokenStore = await createTempTokenStore();
    const client = new SpotifyClient({
      clientId: 'client-123',
      tokenStore,
      fetchImpl: vi.fn(),
    });

    await expect(client.getMe()).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
      status: 401,
    });
  });

  it('auto-refreshes expiring tokens before calling Spotify API', async () => {
    const nowMs = 1_700_000_000_000;
    const tokenStore = await createTempTokenStore({
      accessToken: 'old-access',
      refreshToken: 'refresh-1',
      expiresAt: nowMs + 30_000, // within 60s margin
      tokenType: 'Bearer',
      scope: 'user-read-private',
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'fresh-access',
            token_type: 'Bearer',
            expires_in: 3600,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ id: 'willian', display_name: 'Willian', product: 'premium' }),
        { status: 200 },
      );
    });

    const client = new SpotifyClient({
      clientId: 'client-123',
      tokenStore,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => nowMs,
    });

    const me = await client.getMe();
    expect(me.id).toBe('willian');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const saved = await tokenStore.load();
    expect(saved?.accessToken).toBe('fresh-access');
    expect(saved?.refreshToken).toBe('refresh-1');
  });

  it('retries once on 401 after forcing token refresh', async () => {
    const nowMs = 1_700_000_000_000;
    const tokenStore = await createTempTokenStore({
      accessToken: 'stale-access',
      refreshToken: 'refresh-1',
      expiresAt: nowMs + 3_600_000,
      tokenType: 'Bearer',
      scope: '',
    });

    let meCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'recovered-access',
            token_type: 'Bearer',
            expires_in: 3600,
          }),
          { status: 200 },
        );
      }

      meCalls += 1;
      if (meCalls === 1) {
        return new Response(JSON.stringify({ error: { message: 'Expired' } }), { status: 401 });
      }
      return new Response(JSON.stringify({ id: 'willian', display_name: 'Willian' }), {
        status: 200,
      });
    });

    const client = new SpotifyClient({
      clientId: 'client-123',
      tokenStore,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => nowMs,
    });

    const me = await client.getMe();
    expect(me.displayName).toBe('Willian');
    expect(meCalls).toBe(2);
  });

  it('retries on 429 honoring Retry-After header', async () => {
    const nowMs = 1_700_000_000_000;
    const tokenStore = await createTempTokenStore({
      accessToken: 'valid-access',
      refreshToken: 'refresh-1',
      expiresAt: nowMs + 3_600_000,
      tokenType: 'Bearer',
      scope: '',
    });

    const sleepMock = vi.fn(async () => {});
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('Rate limited', {
          status: 429,
          headers: { 'Retry-After': '2' },
        });
      }
      return new Response(JSON.stringify({ devices: [] }), { status: 200 });
    });

    const client = new SpotifyClient({
      clientId: 'client-123',
      tokenStore,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => nowMs,
      sleep: sleepMock,
    });

    const devices = await client.getDevices();
    expect(devices).toEqual([]);
    expect(sleepMock).toHaveBeenCalledWith(2000);
  });

  it('maps 403 PREMIUM_REQUIRED and handles 204 No Content', async () => {
    const nowMs = 1_700_000_000_000;
    const tokenStore = await createTempTokenStore({
      accessToken: 'valid-access',
      refreshToken: 'refresh-1',
      expiresAt: nowMs + 3_600_000,
      tokenType: 'Bearer',
      scope: '',
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { status: 403, reason: 'PREMIUM_REQUIRED', message: 'Premium required' } }),
          { status: 403 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const client = new SpotifyClient({
      clientId: 'client-123',
      tokenStore,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => nowMs,
    });

    await expect(client.pause()).rejects.toBeInstanceOf(SpotifyApiError);
    await expect(client.getPlaybackState()).resolves.toEqual({
      isPlaying: false,
      device: null,
      progressMs: null,
      currentTrack: null,
    });
  });
});
