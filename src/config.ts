import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_REDIRECT_URI = 'http://127.0.0.1:8888/callback';

export interface SpotifyAppConfig {
  clientId: string;
  redirectUri: string;
  dataDir: string;
}

/**
 * Loads key=value pairs from a local .env file into process.env without
 * overriding already-set variables and without writing anything to stdout.
 */
export function loadDotEnvIfPresent(cwd: string = process.cwd()): void {
  const envPath = path.join(cwd, '.env');
  if (!fs.existsSync(envPath)) {
    return;
  }

  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }

    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/**
 * Returns the local directory used to store tokens.json and memory.json outside git.
 */
export function getDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const custom = env.GURU_DATA_DIR?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  return path.join(os.homedir(), '.spotify-guru-mcp');
}

/**
 * Validates the OAuth redirect URI against Spotify's current security rules.
 * Explicitly rejects `localhost` and requires `127.0.0.1` or `[::1]` for HTTP loopback.
 */
export function validateRedirectUri(uri: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error(`Invalid SPOTIFY_REDIRECT_URI: "${uri}" is not a valid URL.`);
  }

  if (parsed.hostname.toLowerCase() === 'localhost') {
    throw new Error(
      'SPOTIFY_REDIRECT_URI cannot use "localhost". Spotify banned "localhost" redirect URIs; use "127.0.0.1" (e.g. http://127.0.0.1:8888/callback) or "[::1]".',
    );
  }

  const isLoopback =
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]' ||
    parsed.hostname === '::1';

  if (parsed.protocol === 'http:' && !isLoopback) {
    throw new Error(
      `SPOTIFY_REDIRECT_URI using http:// must target loopback "127.0.0.1" or "[::1]", got "${parsed.hostname}".`,
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `SPOTIFY_REDIRECT_URI must use http: (loopback) or https:, got "${parsed.protocol}".`,
    );
  }

  return parsed;
}

/**
 * Reads and validates Spotify configuration from environment variables.
 */
export function getSpotifyConfig(
  env: NodeJS.ProcessEnv = process.env,
): SpotifyAppConfig {
  const clientId = env.SPOTIFY_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error(
      'Missing SPOTIFY_CLIENT_ID. Set it in your environment or .env file (see .env.example).',
    );
  }

  const rawRedirectUri = env.SPOTIFY_REDIRECT_URI?.trim() || DEFAULT_REDIRECT_URI;
  const validated = validateRedirectUri(rawRedirectUri);

  return {
    clientId,
    redirectUri: validated.toString(),
    dataDir: getDataDir(env),
  };
}
