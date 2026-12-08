export type TimeRange = 'short_term' | 'medium_term' | 'long_term';

export type SearchType = 'track' | 'artist' | 'album' | 'playlist';

export interface CompactArtist {
  id: string;
  name: string;
  uri: string;
  genres?: string[];
  popularity?: number;
}

export interface CompactAlbum {
  id: string;
  name: string;
  uri: string;
  artists: string[];
  releaseDate?: string;
  totalTracks?: number;
}

export interface CompactTrack {
  id: string;
  uri: string;
  name: string;
  artists: string[];
  album: string;
  releaseYear?: string;
  durationMs: number;
  popularity?: number;
  explicit?: boolean;
}

export interface CompactPlaylist {
  id: string;
  uri: string;
  name: string;
  description: string;
  owner: string;
  public: boolean | null;
  collaborative: boolean;
  totalTracks: number;
  snapshotId: string;
}

export interface CompactPlaylistTrack extends CompactTrack {
  position: number;
  addedAt?: string;
}

export interface CompactDevice {
  id: string | null;
  name: string;
  type: string;
  isActive: boolean;
  volumePercent: number | null;
}

export interface UserProfile {
  id: string;
  displayName: string;
  country?: string;
  product?: string;
}

export interface NowPlayingSummary {
  isPlaying: boolean;
  device: CompactDevice | null;
  progressMs: number | null;
  shuffleState?: boolean;
  repeatState?: string;
  currentTrack: CompactTrack | null;
  nextInQueue: CompactTrack[];
}
