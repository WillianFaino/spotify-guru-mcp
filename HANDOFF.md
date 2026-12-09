# HANDOFF - `spotify-guru-mcp`

**Data:** 2026-12-08  
**Branch:** `main` (alinhada com `origin/main`, último commit `c41308e`)  
**Repositório:** `c:\Users\Pichau\Desktop\Projetos\spotify-guru-mcp`

---

## 1. Resumo do Estado Atual

O código-fonte base do servidor MCP **Spotify Guru** está implementado em TypeScript estrito (`src/`), com 16 tools MCP, 4 prompts pré-configurados, cliente Spotify com OAuth 2.0 PKCE e 5 suítes de teste em Vitest (`tests/`).

### Histórico de Commits
- `02dca1d` - `chore: scaffold spotify-guru-mcp project and design doc`
- `109bf44` - `feat: add PKCE auth, Spotify client, and Guru memory store`
- `c41308e` - `feat: register 16 MCP tools, 4 prompts, and safe-mode guardrails`

---

## 2. Estado do Ambiente Local

Verificado em `2026-12-08`:

| Item | Status | Observação |
| :--- | :--- | :--- |
| Node.js / `npm` no `PATH` | Ausente | `npm` não está disponível no `PATH` atual desta máquina |
| `node_modules/` | Não existe | `npm install` ainda não foi executado neste diretório |
| `dist/` | Não existe | `npm run build` ainda não foi executado neste ambiente |
| `.env` | Não existe | Precisa ser criado a partir de `.env.example` |
| `~/.spotify-guru-mcp/tokens.json` | Não existe | Requer execução de `npm run auth` |
| `~/.spotify-guru-mcp/memory.json` | Não existe | Criado automaticamente pelo uso das tools de memória |

---

## 3. Mapa de Arquivos Implementados

- **Configuração e Entrypoints:**
  - `src/index.ts`: entrypoint `stdio` do servidor MCP.
  - `src/server.ts`: instanciação do `McpServer` e registro de tools e prompts.
  - `src/config.ts`: leitura de variáveis de ambiente, validação de redirect URI e diretórios.
  - `src/auth-cli.ts`: CLI de autenticação (`npm run auth`).
- **Camada Spotify (`src/spotify/`):**
  - `auth.ts`: fluxo OAuth 2.0 PKCE (`127.0.0.1`, sem `CLIENT_SECRET`), armazenamento e refresh de tokens.
  - `client.ts`: wrapper com `fetch` nativo, auto-refresh e tratamento de erros (`429`, `403`, `404`).
  - `mappers.ts` e `types.ts`: redução de payloads para o LLM e tipagem.
- **Memória Persistente (`src/memory/`):**
  - `schema.ts` e `store.ts`: leitura/escrita atômica em `~/.spotify-guru-mcp/memory.json` (ou `GURU_DATA_DIR`).
- **Tools MCP (`src/tools/` - 16 tools):**
  - `profile.ts`: `get_music_profile`, `get_now_playing`, `get_saved_tracks`.
  - `search.ts`: `search_music`.
  - `playlists.ts`: `get_my_playlists`, `get_playlist_tracks`, `create_playlist`, `add_tracks_to_playlist`, `remove_tracks_from_playlist`, `deduplicate_playlist`, `reorder_playlist`.
  - `playback.ts`: `get_devices`, `control_playback`.
  - `memory.ts`: `get_guru_memory`, `update_guru_memory`, `capture_taste_snapshot`.
  - `helpers.ts`: utilitários compartilhados das tools.
- **Prompts (`src/prompts/guru.ts` - 4 prompts):**
  - `guru-musical`, `dj-session`, `mood-playlist`, `library-cleanup`.
- **Testes (`tests/`):**
  - `config.test.ts`, `memory-store.test.ts`, `playlists-guardrails.test.ts`, `server.test.ts`, `spotify-client.test.ts`.
- **Documentação:**
  - `README.md` e `docs/specs/2026-12-08-spotify-guru-mcp-design.md`.

---

## 4. Próximos Passos (Em Ordem)

1. **Instalar/configurar Node.js >= 20** (o `package.json` define `engines.node >= 20.0.0`) e garantir `node` e `npm` no `PATH`.
2. **Instalar dependências e validar build/testes:**
   ```powershell
   npm install
   npm run build
   npm test
   ```
3. **Configurar credenciais locais:**
   - Criar `.env` copiando `.env.example`.
   - Preencher `SPOTIFY_CLIENT_ID` com o ID do app no Spotify Developer Dashboard.
   - Manter `SPOTIFY_REDIRECT_URI=http://127.0.0.1:8888/callback` (o Spotify rejeita `localhost`).
4. **Autenticar a conta Spotify Premium:**
   ```powershell
   npm run auth
   ```
   Confirma a criação de `~/.spotify-guru-mcp/tokens.json`.
5. **Conectar no cliente MCP e fazer teste real:**
   - Apontar o cliente MCP (Antigravity, Claude Desktop ou Cursor) para `node` + `<caminho-absoluto>/dist/index.js` via `stdio` (exemplo em `README.md`).
   - Testar uma chamada de leitura (ex.: `get_music_profile` ou `get_now_playing`).

---

## 5. Restrições e Convenções do Projeto

- **Safe Mode:** `remove_tracks_from_playlist`, `deduplicate_playlist` e `reorder_playlist` têm `confirm: false` (dry-run) como padrão e só alteram o Spotify com `confirm: true`.
- **Endpoints evitados:** não usar endpoints depreciados/restritos da Spotify Web API (`/recommendations`, `/audio-features`, `/audio-analysis`, `/related-artists`, `/browse/featured-playlists`).
- **Segurança:** nunca versionar `.env`, `tokens.json` ou `memory.json`. Não escrever logs em `stdout` para não quebrar o protocolo `stdio` do MCP.
- **Git:** a branch `main` é protegida. Novas alterações (incluindo este `HANDOFF.md`, se for versionado) devem ir em uma branch semântica (`docs/...`, `feature/...`, `fix/...`) com Pull Request via `gh pr create`, sem merge automático em `main`.
