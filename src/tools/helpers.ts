import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { SpotifyApiError } from '../spotify/client.js';

export function jsonToolResult(data: unknown): CallToolResult {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function errorToolResult(error: unknown): CallToolResult {
  if (error instanceof SpotifyApiError) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              error: error.code,
              status: error.status,
              message: error.message,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            error: 'TOOL_ERROR',
            message,
          },
          null,
          2,
        ),
      },
    ],
  };
}

export async function runTool<T>(fn: () => Promise<T>): Promise<CallToolResult> {
  try {
    const result = await fn();
    return jsonToolResult(result);
  } catch (error) {
    return errorToolResult(error);
  }
}
