import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export function registerGuruPrompts(server: McpServer): void {
  server.registerPrompt(
    'guru-musical',
    {
      title: 'Guru Musical Persona',
      description:
        'Activates the Musical Guru persona for deep discovery outside the algorithm bubble, with explanations and memory tracking.',
      argsSchema: {
        goal: z
          .string()
          .optional()
          .describe('Optional musical goal or vibe to explore right now.'),
      },
    },
    ({ goal }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Atue como meu Guru Musical pessoal conectado ao meu Spotify.',
              'Regras obrigatórias:',
              '1. Antes de recomendar, consulte `get_music_profile` e `get_guru_memory` para entender meu gosto atual, preferências, bloqueios e histórico.',
              '2. Nunca recomende faixas bloqueadas nem repita faixas já registradas em `recommendations`.',
              '3. Busque conexões criativas fora da bolha óbvia (produtores, cenas, influências, lados B) e use `search_music` para validar os URIs reais no Spotify.',
              '4. Para cada faixa sugerida, explique em 1-2 frases *por que* ela conversa com o meu gosto.',
              '5. Registre as recomendações aceitas ou sugeridas via `update_guru_memory` (`log_recommendation`).',
              goal ? `\nObjetivo desta sessão: ${goal}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'dj-session',
    {
      title: 'DJ Session (Real-Time Queue)',
      description:
        'Starts a real-time DJ session that inspects what is currently playing and curates the playback queue.',
      argsSchema: {
        direction: z
          .string()
          .optional()
          .describe('Where to steer the vibe (e.g. "more upbeat", "late night dub").'),
      },
    },
    ({ direction }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Assuma o modo DJ em tempo real na minha conta do Spotify.',
              '1. Chame `get_now_playing` e `get_guru_memory` (respeitando bloqueios e histórico).',
              '2. Se não houver dispositivo ativo, liste os disponíveis com `get_devices` e me pergunte antes de tocar.',
              '3. Selecione 3 a 5 faixas que mantenham ou evoluam a transição a partir da música atual, valide os URIs com `search_music` e adicione à fila com `control_playback` (`action: "queue"`).',
              '4. Explique brevemente a narrativa da sequência e registre as faixas na memória do Guru.',
              direction ? `\nDireção desejada para o set: ${direction}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'mood-playlist',
    {
      title: 'Mood Playlist Builder',
      description:
        'Builds a cohesive thematic/mood playlist tailored to your profile and saves the mood recipe for reuse.',
      argsSchema: {
        mood: z.string().describe('Target mood or occasion (e.g. "foco profundo", "viagem noturna").'),
        length: z.string().optional().describe('Target number of tracks (default: ~15).'),
      },
    },
    ({ mood, length }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Monte uma playlist temática para o mood "${mood}" (${length || '15'} faixas).`,
              '1. Consulte `get_music_profile` e `get_guru_memory` (verifique se já existe uma receita de mood parecida).',
              '2. Monte uma curva de energia coerente (abertura, miolo e fechamento) evitando artistas/faixas bloqueados e duplicatas.',
              '3. Valide todas as faixas via `search_music`, crie a playlist com `create_playlist` e adicione as faixas com `add_tracks_to_playlist` (`skipDuplicates: true`).',
              '4. Salve ou atualize a receita do mood com `update_guru_memory` (`upsert_mood_recipe`) e registre as faixas sugeridas.',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'library-cleanup',
    {
      title: 'Library Cleanup & Taste Evolution',
      description:
        'Audits playlists for duplicates, proposes safe-mode cleanups (dry-run first), and captures a taste evolution snapshot.',
      argsSchema: {
        playlistName: z
          .string()
          .optional()
          .describe('Optional playlist name or ID to inspect first.'),
      },
    },
    ({ playlistName }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Faça uma auditoria e organização segura da minha biblioteca no Spotify.',
              '1. Liste minhas playlists com `get_my_playlists` (focando na solicitada, se houver) e inspecione faixas com `get_playlist_tracks`.',
              '2. Sempre execute `deduplicate_playlist`, `remove_tracks_from_playlist` ou `reorder_playlist` primeiro com `confirm: false` (dry-run).',
              '3. Mostre o preview completo para mim e só execute com `confirm: true` após minha aprovação explícita.',
              '4. Capture também um snapshot da minha fase atual com `capture_taste_snapshot` e compare com snapshots anteriores em `get_guru_memory`.',
              playlistName ? `\nPlaylist alvo inicial: ${playlistName}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
          },
        },
      ],
    }),
  );
}
