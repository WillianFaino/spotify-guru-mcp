import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

export const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
export const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';

export const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-email',
  'user-top-read',
  'user-read-recently-played',
  'user-library-read',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
] as const;

export const StoredTokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number().int().positive(),
  tokenType: z.string().default('Bearer'),
  scope: z.string().default(''),
});

export type StoredTokens = z.infer<typeof StoredTokensSchema>;

export interface PkcePair {
  verifier: string;
  challenge: string;
}

interface SpotifyTokenResponse {
  access_token: string;
  token_type: string;
  scope?: string;
  expires_in: number;
  refresh_token?: string;
}

export type FetchLike = typeof fetch;

/**
 * Persists Spotify OAuth tokens in tokens.json using atomic writes.
 */
export class TokenStore {
  private readonly filePath: string;

  constructor(private readonly dataDir: string) {
    this.filePath = path.join(dataDir, 'tokens.json');
  }

  get path(): string {
    return this.filePath;
  }

  async load(): Promise<StoredTokens | null> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      return StoredTokensSchema.parse(JSON.parse(raw));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async save(tokens: StoredTokens): Promise<void> {
    const validated = StoredTokensSchema.parse(tokens);
    await fs.mkdir(this.dataDir, { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(validated, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    await fs.rename(tempPath, this.filePath);
  }
}

/**
 * Generates a cryptographically random PKCE verifier and S256 challenge.
 */
export function generatePkcePair(): PkcePair {
  const verifier = crypto.randomBytes(64).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/**
 * Builds the Spotify OAuth 2.0 authorization URL for PKCE flow.
 */
export function buildAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  scopes?: readonly string[];
}): string {
  const url = new URL(SPOTIFY_AUTHORIZE_URL);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('state', params.state);
  url.searchParams.set('scope', (params.scopes ?? SPOTIFY_SCOPES).join(' '));
  return url.toString();
}

async function postTokenRequest(
  body: URLSearchParams,
  fetchImpl: FetchLike,
): Promise<SpotifyTokenResponse> {
  const response = await fetchImpl(SPOTIFY_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Spotify OAuth token error (${response.status}): ${text}`);
  }

  return (await response.json()) as SpotifyTokenResponse;
}

/**
 * Exchanges an authorization code for access and refresh tokens via PKCE.
 */
export async function exchangeCodeForToken(params: {
  clientId: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  fetchImpl?: FetchLike;
  now?: () => number;
}): Promise<StoredTokens> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const now = params.now ?? Date.now;

  const body = new URLSearchParams({
    client_id: params.clientId,
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });

  const data = await postTokenRequest(body, fetchImpl);
  if (!data.refresh_token) {
    throw new Error('Spotify OAuth response did not include a refresh_token.');
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: now() + data.expires_in * 1000,
    tokenType: data.token_type || 'Bearer',
    scope: data.scope ?? '',
  };
}

/**
 * Refreshes an expired or expiring Spotify access token using PKCE refresh flow.
 */
export async function refreshAccessToken(params: {
  clientId: string;
  refreshToken: string;
  fetchImpl?: FetchLike;
  now?: () => number;
}): Promise<StoredTokens> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const now = params.now ?? Date.now;

  const body = new URLSearchParams({
    client_id: params.clientId,
    grant_type: 'refresh_token',
    refresh_token: params.refreshToken,
  });

  const data = await postTokenRequest(body, fetchImpl);

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? params.refreshToken,
    expiresAt: now() + data.expires_in * 1000,
    tokenType: data.token_type || 'Bearer',
    scope: data.scope ?? '',
  };
}
