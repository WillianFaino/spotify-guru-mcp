import {
  type FetchLike,
  type StoredTokens,
  TokenStore,
  refreshAccessToken,
} from './auth.js';
import {
  type RawSpotifyAlbum,
  type RawSpotifyArtist,
  type RawSpotifyDevice,
  type RawSpotifyPlaylist,
  type RawSpotifyTrack,
  type RawSpotifyUser,
  mapAlbum,
  mapArtist,
  mapDevice,
  mapPlaylist,
  mapPlaylistTrack,
  mapTrack,
  mapUser,
} from './mappers.js';
import type {
  CompactAlbum,
  CompactArtist,
  CompactDevice,
  CompactPlaylist,
  CompactPlaylistTrack,
  CompactTrack,
  NowPlayingSummary,
  SearchType,
  TimeRange,
  UserProfile,
} from './types.js';

export const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const REFRESH_MARGIN_MS = 60_000;
const MAX_RATE_LIMIT_RETRIES = 2;

export type SpotifyErrorCode =
  | 'AUTH_REQUIRED'
  | 'PREMIUM_REQUIRED'
  | 'NO_ACTIVE_DEVICE'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'API_ERROR';

/**
 * Typed Spotify API error with actionable error code for MCP tool responses.
 */
export class SpotifyApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: SpotifyErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SpotifyApiError';
  }
}

export interface SpotifyClientOptions {
  clientId: string;
  tokenStore: TokenStore;
  fetchImpl?: FetchLike;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Lightweight native-fetch Spotify Web API client with PKCE auto-refresh and 429 retries.
 */
export class SpotifyClient {
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private cachedTokens: StoredTokens | null = null;
  private refreshPromise: Promise<StoredTokens> | null = null;

  constructor(private readonly options: SpotifyClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? defaultSleep;
  }

  private async getValidTokens(forceRefresh = false): Promise<StoredTokens> {
    if (!this.cachedTokens) {
      this.cachedTokens = await this.options.tokenStore.load();
    }

    if (!this.cachedTokens) {
      throw new SpotifyApiError(
        401,
        'AUTH_REQUIRED',
        'Spotify is not authenticated yet. Run `npm run auth` in the project directory to sign in with your Spotify account.',
      );
    }

    const isExpiring = this.cachedTokens.expiresAt - REFRESH_MARGIN_MS <= this.now();
    if (!forceRefresh && !isExpiring) {
      return this.cachedTokens;
    }

    if (!this.refreshPromise) {
      const currentRefreshToken = this.cachedTokens.refreshToken;
      this.refreshPromise = refreshAccessToken({
        clientId: this.options.clientId,
        refreshToken: currentRefreshToken,
        fetchImpl: this.fetchImpl,
        now: this.now,
      })
        .then(async (nextTokens) => {
          this.cachedTokens = nextTokens;
          await this.options.tokenStore.save(nextTokens);
          return nextTokens;
        })
        .catch((error) => {
          throw new SpotifyApiError(
            401,
            'AUTH_REQUIRED',
            `Failed to refresh Spotify token (${(error as Error).message}). Please run \`npm run auth\` again.`,
          );
        })
        .finally(() => {
          this.refreshPromise = null;
        });
    }

    return this.refreshPromise;
  }

  private async request<T>(
    method: string,
    endpoint: string,
    options?: {
      query?: Record<string, string | number | boolean | undefined>;
      body?: unknown;
      allowEmpty?: boolean;
    },
  ): Promise<T> {
    const url = new URL(`${SPOTIFY_API_BASE}${endpoint}`);
    if (options?.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      }
    }

    let didAuthRetry = false;
    let rateLimitRetries = 0;

    while (true) {
      const tokens = await this.getValidTokens(false);
      const response = await this.fetchImpl(url.toString(), {
        method,
        headers: {
          Authorization: `Bearer ${tokens.accessToken}`,
          ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });

      if (response.status === 401 && !didAuthRetry) {
        didAuthRetry = true;
        await this.getValidTokens(true);
        continue;
      }

      if (response.status === 429 && rateLimitRetries < MAX_RATE_LIMIT_RETRIES) {
        rateLimitRetries += 1;
        const retryAfterRaw = response.headers.get('Retry-After');
        const retrySeconds = retryAfterRaw ? Number(retryAfterRaw) : 1;
        const delayMs = Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds * 1000 : 1000;
        await this.sleep(delayMs);
        continue;
      }

      if (response.status === 204 || (options?.allowEmpty && response.status === 200)) {
        const text = await response.text();
        if (!text) {
          return undefined as T;
        }
        return JSON.parse(text) as T;
      }

      if (!response.ok) {
        throw await this.buildError(response);
      }

      const text = await response.text();
      if (!text) {
        return undefined as T;
      }
      return JSON.parse(text) as T;
    }
  }

  private async buildError(response: Response): Promise<SpotifyApiError> {
    const rawBody = await response.text();
    let apiMessage = rawBody;
    let reason = '';

    try {
      const parsed = JSON.parse(rawBody) as {
        error?: { message?: string; reason?: string };
      };
      apiMessage = parsed.error?.message || rawBody;
      reason = parsed.error?.reason || '';
    } catch {
      // Keep raw text when body is not JSON.
    }

    if (response.status === 403 && (reason === 'PREMIUM_REQUIRED' || /premium/i.test(apiMessage))) {
      return new SpotifyApiError(
        403,
        'PREMIUM_REQUIRED',
        'Spotify Premium is required for playback control and queue operations.',
      );
    }

    if (response.status === 404 && (reason === 'NO_ACTIVE_DEVICE' || /device/i.test(apiMessage))) {
      return new SpotifyApiError(
        404,
        'NO_ACTIVE_DEVICE',
        'No active Spotify device found. Open Spotify on your phone, desktop, or web player and try again (or pass a deviceId from get_devices).',
      );
    }

    if (response.status === 404) {
      return new SpotifyApiError(404, 'NOT_FOUND', `Spotify resource not found: ${apiMessage}`);
    }

    if (response.status === 429) {
      return new SpotifyApiError(
        429,
        'RATE_LIMITED',
        'Spotify API rate limit exceeded. Wait a moment before retrying.',
      );
    }

    if (response.status === 401) {
      return new SpotifyApiError(
        401,
        'AUTH_REQUIRED',
        'Spotify session expired or unauthorized. Run `npm run auth` to re-authenticate.',
      );
    }

    return new SpotifyApiError(
      response.status,
      'API_ERROR',
      `Spotify API error (${response.status}): ${apiMessage}`,
    );
  }

  async getMe(): Promise<UserProfile> {
    const data = await this.request<RawSpotifyUser>('GET', '/me');
    return mapUser(data);
  }

  async getTopArtists(timeRange: TimeRange = 'medium_term', limit = 20): Promise<CompactArtist[]> {
    const data = await this.request<{ items: RawSpotifyArtist[] }>('GET', '/me/top/artists', {
      query: { time_range: timeRange, limit },
    });
    return data.items.map(mapArtist);
  }

  async getTopTracks(timeRange: TimeRange = 'medium_term', limit = 20): Promise<CompactTrack[]> {
    const data = await this.request<{ items: RawSpotifyTrack[] }>('GET', '/me/top/tracks', {
      query: { time_range: timeRange, limit },
    });
    return data.items.map(mapTrack);
  }

  async getRecentlyPlayed(limit = 20): Promise<Array<{ playedAt: string; track: CompactTrack }>> {
    const data = await this.request<{
      items: Array<{ played_at: string; track: RawSpotifyTrack }>;
    }>('GET', '/me/player/recently-played', {
      query: { limit },
    });
    return data.items.map((item) => ({
      playedAt: item.played_at,
      track: mapTrack(item.track),
    }));
  }

  async getSavedTracks(
    limit = 20,
    offset = 0,
  ): Promise<{ total: number; items: Array<{ addedAt: string; track: CompactTrack }> }> {
    const data = await this.request<{
      total: number;
      items: Array<{ added_at: string; track: RawSpotifyTrack }>;
    }>('GET', '/me/tracks', {
      query: { limit, offset },
    });
    return {
      total: data.total,
      items: data.items.map((item) => ({
        addedAt: item.added_at,
        track: mapTrack(item.track),
      })),
    };
  }

  async getCurrentlyPlaying(): Promise<NowPlayingSummary> {
    const state = await this.getPlaybackState();
    let nextInQueue: CompactTrack[] = [];

    try {
      const queue = await this.getQueue();
      nextInQueue = queue.slice(0, 5);
    } catch {
      // Queue endpoint can fail if no active playback exists; keep currently playing data.
    }

    return {
      ...state,
      nextInQueue,
    };
  }

  async getPlaybackState(): Promise<Omit<NowPlayingSummary, 'nextInQueue'>> {
    const data = await this.request<{
      is_playing: boolean;
      device?: RawSpotifyDevice;
      progress_ms?: number | null;
      shuffle_state?: boolean;
      repeat_state?: string;
      item?: RawSpotifyTrack | null;
    } | undefined>('GET', '/me/player', { allowEmpty: true });

    if (!data) {
      return {
        isPlaying: false,
        device: null,
        progressMs: null,
        currentTrack: null,
      };
    }

    return {
      isPlaying: data.is_playing,
      device: data.device ? mapDevice(data.device) : null,
      progressMs: data.progress_ms ?? null,
      shuffleState: data.shuffle_state,
      repeatState: data.repeat_state,
      currentTrack: data.item && data.item.uri ? mapTrack(data.item) : null,
    };
  }

  async getQueue(): Promise<CompactTrack[]> {
    const data = await this.request<{
      currently_playing?: RawSpotifyTrack | null;
      queue?: RawSpotifyTrack[];
    } | undefined>('GET', '/me/player/queue', { allowEmpty: true });

    if (!data?.queue) {
      return [];
    }
    return data.queue.filter((item) => Boolean(item?.uri)).map(mapTrack);
  }

  async getDevices(): Promise<CompactDevice[]> {
    const data = await this.request<{ devices: RawSpotifyDevice[] }>('GET', '/me/player/devices');
    return data.devices.map(mapDevice);
  }

  async play(options?: {
    deviceId?: string;
    uris?: string[];
    contextUri?: string;
    offsetPosition?: number;
  }): Promise<void> {
    const body: Record<string, unknown> = {};
    if (options?.uris && options.uris.length > 0) {
      body.uris = options.uris;
    }
    if (options?.contextUri) {
      body.context_uri = options.contextUri;
      if (options.offsetPosition !== undefined) {
        body.offset = { position: options.offsetPosition };
      }
    }

    await this.request<void>('PUT', '/me/player/play', {
      query: { device_id: options?.deviceId },
      body: Object.keys(body).length > 0 ? body : undefined,
      allowEmpty: true,
    });
  }

  async pause(deviceId?: string): Promise<void> {
    await this.request<void>('PUT', '/me/player/pause', {
      query: { device_id: deviceId },
      allowEmpty: true,
    });
  }

  async nextTrack(deviceId?: string): Promise<void> {
    await this.request<void>('POST', '/me/player/next', {
      query: { device_id: deviceId },
      allowEmpty: true,
    });
  }

  async previousTrack(deviceId?: string): Promise<void> {
    await this.request<void>('POST', '/me/player/previous', {
      query: { device_id: deviceId },
      allowEmpty: true,
    });
  }

  async addToQueue(uri: string, deviceId?: string): Promise<void> {
    await this.request<void>('POST', '/me/player/queue', {
      query: { uri, device_id: deviceId },
      allowEmpty: true,
    });
  }

  async transferPlayback(deviceId: string, play = true): Promise<void> {
    await this.request<void>('PUT', '/me/player', {
      body: { device_ids: [deviceId], play },
      allowEmpty: true,
    });
  }

  async search(params: {
    query: string;
    types: SearchType[];
    limit?: number;
  }): Promise<{
    tracks?: CompactTrack[];
    artists?: CompactArtist[];
    albums?: CompactAlbum[];
    playlists?: CompactPlaylist[];
  }> {
    const data = await this.request<{
      tracks?: { items: RawSpotifyTrack[] };
      artists?: { items: RawSpotifyArtist[] };
      albums?: { items: RawSpotifyAlbum[] };
      playlists?: { items: Array<RawSpotifyPlaylist | null> };
    }>('GET', '/search', {
      query: {
        q: params.query,
        type: params.types.join(','),
        limit: params.limit ?? 10,
      },
    });

    return {
      ...(data.tracks ? { tracks: data.tracks.items.filter(Boolean).map(mapTrack) } : {}),
      ...(data.artists ? { artists: data.artists.items.filter(Boolean).map(mapArtist) } : {}),
      ...(data.albums ? { albums: data.albums.items.filter(Boolean).map(mapAlbum) } : {}),
      ...(data.playlists
        ? {
            playlists: data.playlists.items
              .filter((p): p is RawSpotifyPlaylist => Boolean(p))
              .map(mapPlaylist),
          }
        : {}),
    };
  }

  async getUserPlaylists(
    limit = 20,
    offset = 0,
  ): Promise<{ total: number; items: CompactPlaylist[] }> {
    const data = await this.request<{
      total: number;
      items: Array<RawSpotifyPlaylist | null>;
    }>('GET', '/me/playlists', {
      query: { limit, offset },
    });
    return {
      total: data.total,
      items: data.items
        .filter((p): p is RawSpotifyPlaylist => Boolean(p))
        .map(mapPlaylist),
    };
  }

  async getPlaylistTracks(
    playlistId: string,
    options?: { limit?: number; offset?: number; fetchAll?: boolean },
  ): Promise<{
    total: number;
    snapshotId: string;
    items: CompactPlaylistTrack[];
  }> {
    const meta = await this.request<{ snapshot_id: string }>(
      'GET',
      `/playlists/${encodeURIComponent(playlistId)}`,
      { query: { fields: 'snapshot_id' } },
    );

    const limit = Math.min(options?.limit ?? 100, 100);
    let offset = options?.offset ?? 0;
    const items: CompactPlaylistTrack[] = [];
    let total = 0;

    do {
      const page = await this.request<{
        total: number;
        items: Array<{
          added_at?: string;
          item?: RawSpotifyTrack | null;
          track?: RawSpotifyTrack | null;
        }>;
      }>('GET', `/playlists/${encodeURIComponent(playlistId)}/items`, {
        query: { limit, offset },
      });

      total = page.total;
      page.items.forEach((entry, index) => {
        const track = entry.item ?? entry.track;
        if (track && track.uri) {
          items.push(mapPlaylistTrack(track, offset + index, entry.added_at));
        }
      });

      offset += page.items.length;
      if (!options?.fetchAll || page.items.length === 0) {
        break;
      }
    } while (offset < total);

    return {
      total,
      snapshotId: meta.snapshot_id,
      items,
    };
  }

  async createPlaylist(params: {
    name: string;
    description?: string;
    isPublic?: boolean;
  }): Promise<CompactPlaylist> {
    const me = await this.getMe();
    const created = await this.request<RawSpotifyPlaylist>(
      'POST',
      `/users/${encodeURIComponent(me.id)}/playlists`,
      {
        body: {
          name: params.name,
          description: params.description ?? '',
          public: params.isPublic ?? false,
        },
      },
    );
    return mapPlaylist(created);
  }

  async addTracksToPlaylist(
    playlistId: string,
    uris: string[],
    position?: number,
  ): Promise<{ snapshotId: string }> {
    let lastSnapshotId = '';
    for (let i = 0; i < uris.length; i += 100) {
      const chunk = uris.slice(i, i + 100);
      const body: Record<string, unknown> = { uris: chunk };
      if (position !== undefined) {
        body.position = position + i;
      }
      const res = await this.request<{ snapshot_id: string }>(
        'POST',
        `/playlists/${encodeURIComponent(playlistId)}/items`,
        { body },
      );
      lastSnapshotId = res.snapshot_id;
    }
    return { snapshotId: lastSnapshotId };
  }

  async removeTracksFromPlaylist(
    playlistId: string,
    tracks: Array<{ uri: string; positions?: number[] }>,
    snapshotId?: string,
  ): Promise<{ snapshotId: string }> {
    let currentSnapshot = snapshotId;
    for (let i = 0; i < tracks.length; i += 100) {
      const chunk = tracks.slice(i, i + 100);
      const body: Record<string, unknown> = { items: chunk };
      if (currentSnapshot) {
        body.snapshot_id = currentSnapshot;
      }
      const res = await this.request<{ snapshot_id: string }>(
        'DELETE',
        `/playlists/${encodeURIComponent(playlistId)}/items`,
        { body },
      );
      currentSnapshot = res.snapshot_id;
    }
    return { snapshotId: currentSnapshot ?? '' };
  }

  async reorderPlaylistItems(
    playlistId: string,
    params: {
      rangeStart: number;
      insertBefore: number;
      rangeLength?: number;
      snapshotId?: string;
    },
  ): Promise<{ snapshotId: string }> {
    const body: Record<string, unknown> = {
      range_start: params.rangeStart,
      insert_before: params.insertBefore,
      range_length: params.rangeLength ?? 1,
    };
    if (params.snapshotId) {
      body.snapshot_id = params.snapshotId;
    }

    const res = await this.request<{ snapshot_id: string }>(
      'PUT',
      `/playlists/${encodeURIComponent(playlistId)}/items`,
      { body },
    );
    return { snapshotId: res.snapshot_id };
  }
}
