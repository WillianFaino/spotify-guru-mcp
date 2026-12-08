import type {
  CompactAlbum,
  CompactArtist,
  CompactDevice,
  CompactPlaylist,
  CompactPlaylistTrack,
  CompactTrack,
  UserProfile,
} from './types.js';

export interface RawSpotifyArtist {
  id: string;
  name: string;
  uri: string;
  genres?: string[];
  popularity?: number;
}

export interface RawSpotifyAlbum {
  id: string;
  name: string;
  uri: string;
  artists?: Array<{ name: string }>;
  release_date?: string;
  total_tracks?: number;
}

export interface RawSpotifyTrack {
  id: string | null;
  uri: string;
  name: string;
  artists?: Array<{ name: string }>;
  album?: {
    name?: string;
    release_date?: string;
  };
  duration_ms?: number;
  popularity?: number;
  explicit?: boolean;
  type?: string;
}

export interface RawSpotifyPlaylist {
  id: string;
  uri: string;
  name: string;
  description?: string | null;
  owner?: { display_name?: string | null; id?: string };
  public?: boolean | null;
  collaborative?: boolean;
  tracks?: { total?: number };
  items?: { total?: number };
  snapshot_id?: string;
}

export interface RawSpotifyDevice {
  id: string | null;
  name: string;
  type: string;
  is_active: boolean;
  volume_percent: number | null;
}

export interface RawSpotifyUser {
  id: string;
  display_name?: string | null;
  country?: string;
  product?: string;
}

/**
 * Strips heavy fields like `available_markets` and image arrays so LLM context stays lean.
 */
export function mapTrack(raw: RawSpotifyTrack): CompactTrack {
  const releaseYear = raw.album?.release_date?.slice(0, 4);
  return {
    id: raw.id ?? raw.uri.split(':').pop() ?? '',
    uri: raw.uri,
    name: raw.name,
    artists: (raw.artists ?? []).map((a) => a.name),
    album: raw.album?.name ?? '',
    ...(releaseYear ? { releaseYear } : {}),
    durationMs: raw.duration_ms ?? 0,
    ...(raw.popularity !== undefined ? { popularity: raw.popularity } : {}),
    ...(raw.explicit !== undefined ? { explicit: raw.explicit } : {}),
  };
}

export function mapArtist(raw: RawSpotifyArtist): CompactArtist {
  return {
    id: raw.id,
    name: raw.name,
    uri: raw.uri,
    ...(raw.genres && raw.genres.length > 0 ? { genres: raw.genres } : {}),
    ...(raw.popularity !== undefined ? { popularity: raw.popularity } : {}),
  };
}

export function mapAlbum(raw: RawSpotifyAlbum): CompactAlbum {
  return {
    id: raw.id,
    name: raw.name,
    uri: raw.uri,
    artists: (raw.artists ?? []).map((a) => a.name),
    ...(raw.release_date ? { releaseDate: raw.release_date } : {}),
    ...(raw.total_tracks !== undefined ? { totalTracks: raw.total_tracks } : {}),
  };
}

export function mapPlaylist(raw: RawSpotifyPlaylist): CompactPlaylist {
  return {
    id: raw.id,
    uri: raw.uri,
    name: raw.name,
    description: raw.description ?? '',
    owner: raw.owner?.display_name || raw.owner?.id || '',
    public: raw.public ?? null,
    collaborative: Boolean(raw.collaborative),
    totalTracks: raw.tracks?.total ?? raw.items?.total ?? 0,
    snapshotId: raw.snapshot_id ?? '',
  };
}

export function mapPlaylistTrack(
  raw: RawSpotifyTrack,
  position: number,
  addedAt?: string,
): CompactPlaylistTrack {
  return {
    ...mapTrack(raw),
    position,
    ...(addedAt ? { addedAt } : {}),
  };
}

export function mapDevice(raw: RawSpotifyDevice): CompactDevice {
  return {
    id: raw.id,
    name: raw.name,
    type: raw.type,
    isActive: raw.is_active,
    volumePercent: raw.volume_percent,
  };
}

export function mapUser(raw: RawSpotifyUser): UserProfile {
  return {
    id: raw.id,
    displayName: raw.display_name || raw.id,
    ...(raw.country ? { country: raw.country } : {}),
    ...(raw.product ? { product: raw.product } : {}),
  };
}

/**
 * Produces a normalized key (`title::primaryArtist`) to detect near-duplicate tracks
 * across different album editions (e.g., Remastered / Deluxe / Live tags).
 */
export function normalizeTrackKey(name: string, primaryArtist: string): string {
  const cleanText = (value: string): string =>
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\((?:feat\.?|ft\.?|remaster(?:ed)?|deluxe|live|acoustic|radio edit)[^)]*\)/gi, '')
      .replace(/-\s*(?:remaster(?:ed)?|deluxe|live|acoustic|radio edit).*$/gi, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  return `${cleanText(name)}::${cleanText(primaryArtist)}`;
}
