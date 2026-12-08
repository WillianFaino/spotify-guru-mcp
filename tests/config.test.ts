import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REDIRECT_URI,
  getDataDir,
  getSpotifyConfig,
  validateRedirectUri,
} from '../src/config.js';

describe('config and redirect URI validation', () => {
  it('rejects localhost redirect URIs with a clear message', () => {
    expect(() => validateRedirectUri('http://localhost:8888/callback')).toThrow(
      /127\.0\.0\.1/,
    );
  });

  it('accepts 127.0.0.1 and [::1] loopback redirect URIs', () => {
    const ipv4 = validateRedirectUri('http://127.0.0.1:8888/callback');
    const ipv6 = validateRedirectUri('http://[::1]:8888/callback');

    expect(ipv4.hostname).toBe('127.0.0.1');
    expect(ipv6.hostname).toBe('[::1]');
  });

  it('rejects non-loopback http redirect URIs', () => {
    expect(() => validateRedirectUri('http://example.com/callback')).toThrow(
      /loopback/,
    );
  });

  it('uses GURU_DATA_DIR when provided and defaults to home directory otherwise', () => {
    const customDir = path.join(os.tmpdir(), 'custom-guru-dir');
    expect(getDataDir({ GURU_DATA_DIR: customDir })).toBe(path.resolve(customDir));
    expect(getDataDir({})).toBe(path.join(os.homedir(), '.spotify-guru-mcp'));
  });

  it('loads default redirect URI and throws when SPOTIFY_CLIENT_ID is missing', () => {
    expect(() => getSpotifyConfig({})).toThrow(/SPOTIFY_CLIENT_ID/);

    const config = getSpotifyConfig({ SPOTIFY_CLIENT_ID: 'abc123' });
    expect(config.clientId).toBe('abc123');
    expect(config.redirectUri).toBe(DEFAULT_REDIRECT_URI);
  });
});
