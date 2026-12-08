# Design Doc — `spotify-guru-mcp`

## 1. Intenção e Objetivo
Criar um servidor MCP local em TypeScript conectado à conta **Spotify Premium** para transformar qualquer cliente MCP (Antigravity, Claude Desktop, Cursor) em um **Guru Musical pessoal** com 4 modos de uso:
1. **Descoberta fora da bolha** com explicação de por que cada faixa combina com o ouvinte.
2. **Playlists temáticas / de mood** sob demanda direto na conta.
3. **DJ em tempo real** lendo o que está tocando e ajustando a fila/playback.
4. **Análise e organização da biblioteca** (duplicatas, limpeza, reordenação e evolução do gosto ao longo do tempo).

## 2. Metas, Não-Metas e Anti-Metas
- **Metas:** compatível com as regras atuais da Spotify Web API (`127.0.0.1`, OAuth PKCE, zero endpoint depreciado); respostas enxutas para o LLM; proteção por padrão contra alterações destrutivas; memória local rica; repositório público (MIT) pronto para portfólio.
- **Não-Metas (fora do MVP):** endpoints descontinuados (`/recommendations`, `/audio-features`, `/related-artists`, `/browse/featured-playlists`), integrações externas (Last.fm/MusicBrainz), interface web própria e deploy remoto (roda 100% local via `stdio`).
- **Anti-Metas (o que seria falha):** apagar/alterar faixas de playlists existentes sem preview/confirmação; sugerir músicas repetidas ou bloqueadas; vazar tokens ou memória pessoal no git; poluir `stdout` quebrando o protocolo MCP.

## 3. Abordagem Escolhida
**Arquitetura Modular com `SpotifyClient` nativo (Node 24 `fetch`) + `npm run auth` (OAuth PKCE)** — descartando `@spotify/web-api-ts-sdk` (carrega endpoints removidos e JSONs pesados) e OAuth sob demanda no `stdio` (causa timeouts em clientes MCP).

## 4. Estrutura do Projeto
```text
spotify-guru-mcp/
├── src/
│   ├── index.ts                # Entrypoint do servidor MCP (stdio)
│   ├── auth-cli.ts             # Comando `npm run auth` (OAuth 2.0 PKCE em 127.0.0.1)
│   ├── config.ts               # Carregamento de env, validação de redirect URI e diretórios
│   ├── server.ts               # Instanciação do McpServer e registro de tools/prompts
│   ├── spotify/
│   │   ├── auth.ts             # PKCE, TokenStore atômico e refresh token
│   │   ├── client.ts           # Fetch nativo, auto-refresh, retry 429, erros amigáveis
│   │   ├── mappers.ts          # Reduz payloads do Spotify para formato enxuto de LLM
│   │   └── types.ts
│   ├── memory/
│   │   ├── store.ts            # Leitura/escrita atômica em ~/.spotify-guru-mcp/memory.json
│   │   └── schema.ts           # Schemas Zod da memória do Guru
│   ├── tools/
│   │   ├── profile.ts          # Perfil musical, tocando agora, curtidas
│   │   ├── search.ts           # Busca de faixas, artistas, álbuns e playlists
│   │   ├── playlists.ts        # CRUD, duplicatas e reordenação (com modo seguro)
│   │   ├── playback.ts         # Dispositivos e controle de playback/fila
│   │   └── memory.ts           # Consulta/atualização de memória e snapshots
│   └── prompts/
│       └── guru.ts             # Prompts MCP pré-configurados
├── tests/                      # Testes unitários (Vitest)
├── docs/specs/                 # Design doc versionado
├── .env.example
├── LICENSE                     # MIT
└── README.md                   # Guia completo + configs Antigravity/Claude/Cursor
```

## 5. Autenticação e Dados Locais
- **Dados fora do git:** salvos em `~/.spotify-guru-mcp/` (ou `GURU_DATA_DIR`):
  - `tokens.json` (`access_token`, `refresh_token`, `expires_at`, scopes).
  - `memory.json` (preferências, bloqueios, receitas de mood, histórico de recomendações com status `suggested | liked | disliked | skipped`, snapshots de evolução).
- **Fluxo OAuth (`npm run auth`):** Authorization Code + **PKCE** (não exige `CLIENT_SECRET`), usando `SPOTIFY_CLIENT_ID` e `SPOTIFY_REDIRECT_URI` padrão `http://127.0.0.1:8888/callback` (rejeita `localhost` explicitamente com mensagem explicativa).
- **Auto-refresh:** `SpotifyClient` renova o token automaticamente 60s antes de expirar e trata `429 Retry-After`, `403 PREMIUM_REQUIRED` e `404` (sem dispositivo ativo) com mensagens claras para o agente.

## 6. Catálogo de Tools (16) e Prompts (4)
- **Perfil & Busca:** `get_music_profile`, `get_now_playing`, `get_saved_tracks`, `search_music`.
- **Playlists & Organização:** `get_my_playlists`, `get_playlist_tracks`, `create_playlist`, `add_tracks_to_playlist`, e **3 tools com Modo Seguro (`confirm: false` por padrão = dry-run/preview; executa só com `confirm: true`)**: `remove_tracks_from_playlist`, `deduplicate_playlist`, `reorder_playlist`.
- **Playback (DJ):** `get_devices`, `control_playback` (`play`, `pause`, `next`, `previous`, `queue`, `transfer`).
- **Memória do Guru:** `get_guru_memory`, `update_guru_memory` (preferências, bloqueios, receitas de mood, histórico + feedback), `capture_taste_snapshot` (evolução musical).
- **MCP Prompts:** `guru-musical`, `dj-session`, `mood-playlist`, `library-cleanup`.

## 7. Verificação e Aceite
- `npm run build` (TypeScript strict sem erros).
- `npm test` (Vitest cobrindo `SpotifyClient`, `MemoryStore`, guardrails de `confirm: false/true` e registro das 16 tools + 4 prompts no servidor MCP).
- Teste real via `npm run auth` + chamada real na conta Spotify Premium.
