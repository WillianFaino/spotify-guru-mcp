# Spotify Guru MCP (`spotify-guru-mcp`)

A personal **Musical Guru** [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server for **Spotify Premium**, built in strict TypeScript with native Node.js `fetch`, OAuth 2.0 PKCE, safe-mode library guardrails, and persistent local memory.

Unlike generic Spotify remote-control wrappers, `spotify-guru-mcp` is designed specifically for AI music curation, real-time DJ sessions, mood playlist building, library cleanup, and tracking how your musical taste evolves over time.

---

## Features

- **Deep Taste Discovery (`get_music_profile`)**: Summarizes your top artists, genres, top tracks (`short_term`, `medium_term`, `long_term`), and recent plays in a lean LLM-friendly payload.
- **Real-Time DJ Mode (`get_now_playing`, `get_devices`, `control_playback`)**: Sees what is playing right now, checks the queue, and queues/plays/skips/transfers playback across Spotify Connect devices.
- **On-Demand Mood Playlists (`search_music`, `create_playlist`, `add_tracks_to_playlist`)**: Validates real Spotify URIs, skips duplicates automatically, and builds themed playlists directly in your account.
- **Safe-Mode Library Cleanup (`get_playlist_tracks`, `remove_tracks_from_playlist`, `deduplicate_playlist`, `reorder_playlist`)**:
  - Automatically scans playlists for exact URI duplicates **and** normalized title+artist near-duplicates (e.g., Remastered / Deluxe editions).
  - All destructive/reordering playlist tools default to `confirm: false` (**dry-run preview** with zero mutations) and only mutate Spotify when `confirm: true`.
- **Persistent Guru Memory (`get_guru_memory`, `update_guru_memory`, `capture_taste_snapshot`)**:
  - Stores preferences, artist/track/genre blocklists, reusable mood recipes, recommendation history with feedback (`suggested` / `liked` / `disliked` / `skipped`), and timestamped taste evolution snapshots in `~/.spotify-guru-mcp/memory.json` (outside git).
- **Modern Spotify Web API Compliance**:
  - Uses OAuth 2.0 Authorization Code with **PKCE** (no `CLIENT_SECRET` required) and explicit `127.0.0.1` loopback redirect URI (`localhost` is rejected upfront per Spotify's security rules).
  - Avoids deprecated/restricted endpoints (`/recommendations`, `/audio-features`, `/audio-analysis`, `/related-artists`, `/browse/featured-playlists`), letting the LLM handle creative curation while Spotify API handles profile, search, playlists, and playback.

---

## Prerequisites

1. **Node.js 20+** (tested on Node 24)
2. **Spotify Premium account** (required by Spotify for playback control and Development Mode apps)
3. **Spotify Developer App**:
   - Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and click **Create App**.
   - Set **Redirect URI** to:
     ```text
     http://127.0.0.1:8888/callback
     ```
     > **Important:** Do **not** use `localhost` — Spotify rejects `localhost` redirect URIs. Always use `127.0.0.1` or `[::1]`.
   - Copy your **Client ID** from the app settings.

---

## Installation & Authentication

```bash
git clone https://github.com/<your-username>/spotify-guru-mcp.git
cd spotify-guru-mcp
npm install
npm run build
```

Create your local `.env` file (never committed):

```bash
cp .env.example .env
```

Edit `.env` and set your `SPOTIFY_CLIENT_ID`:

```env
SPOTIFY_CLIENT_ID=your_spotify_client_id_here
SPOTIFY_REDIRECT_URI=http://127.0.0.1:8888/callback
# Optional override for tokens.json and memory.json location:
# GURU_DATA_DIR=
```

Run the one-time OAuth PKCE login flow:

```bash
npm run auth
```

Your browser will open for Spotify consent and save tokens locally to `~/.spotify-guru-mcp/tokens.json`. From then on, the MCP server refreshes tokens automatically.

---

## MCP Client Configuration

### Antigravity / Claude Desktop / Cursor (`stdio`)

Add the server to your MCP configuration (`mcp_config.json`, `claude_desktop_config.json`, or `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "spotify-guru": {
      "command": "node",
      "args": ["/ABS/PATH/TO/spotify-guru-mcp/dist/index.js"],
      "env": {
        "SPOTIFY_CLIENT_ID": "your_spotify_client_id_here",
        "SPOTIFY_REDIRECT_URI": "http://127.0.0.1:8888/callback"
      }
    }
  }
}
```

On Windows, use forward slashes or escaped backslashes, e.g. `C:/Users/<you>/spotify-guru-mcp/dist/index.js`.

---

## Available MCP Tools (16)

| Category | Tool | Safe Mode / Notes |
| :--- | :--- | :--- |
| **Profile** | `get_music_profile` | Read-only. Top artists, genres, tracks & recent plays. |
| **Profile** | `get_now_playing` | Read-only. Active track, device, and next 5 queued tracks. |
| **Profile** | `get_saved_tracks` | Read-only. Paginated Liked Songs. |
| **Search** | `search_music` | Read-only. Search tracks, artists, albums, or playlists. |
| **Playlists** | `get_my_playlists` | Read-only. Lists user playlists. |
| **Playlists** | `get_playlist_tracks` | Read-only. Tracks + automatic duplicate scan summary. |
| **Playlists** | `create_playlist` | Creates a new playlist (private by default). |
| **Playlists** | `add_tracks_to_playlist` | Supports `skipDuplicates: true` (default). |
| **Playlists** | `remove_tracks_from_playlist` | **Safe Mode**: `confirm: false` (dry-run preview) by default. |
| **Playlists** | `deduplicate_playlist` | **Safe Mode**: `confirm: false` (dry-run preview) by default. |
| **Playlists** | `reorder_playlist` | **Safe Mode**: `confirm: false` (dry-run preview) by default. |
| **Playback** | `get_devices` | Read-only. Lists Spotify Connect devices. |
| **Playback** | `control_playback` | `play`, `pause`, `next`, `previous`, `queue`, `transfer`. |
| **Memory** | `get_guru_memory` | Read-only. Preferences, blocklist, mood recipes, history, snapshots. |
| **Memory** | `update_guru_memory` | Updates preferences, blocklist, recipes, or track feedback. |
| **Memory** | `capture_taste_snapshot` | Saves a timestamped snapshot of your current taste profile. |

---

## Built-In MCP Prompts (4)

- `guru-musical` — Activates the Musical Guru persona for out-of-the-bubble discovery with explanations and memory tracking.
- `dj-session` — Inspects what is currently playing and queues seamless transitions.
- `mood-playlist` — Curates a cohesive mood playlist and saves its recipe for reuse.
- `library-cleanup` — Audits playlists for duplicates (dry-run first) and captures a taste evolution snapshot.

---

## Development & Verification

```bash
npm run build   # TypeScript strict compile (tsc)
npm test        # Vitest unit & MCP integration tests
npm run dev     # Run server directly via tsx
```

---

## License

MIT © 2026 Willian Cavaller Faino
