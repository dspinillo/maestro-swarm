// Pure parsing of Codex CLI rollout JSONL into the shared chat model.
//
// Codex persists each session as `~/.codex/sessions/YYYY/MM/DD/rollout-<ts>-<uuid>.jsonl`.
// Every line is `{ timestamp, type, payload }`. The conversational content lives in
// `response_item` entries (message / reasoning / function_call / function_call_output);
// `session_meta`, `turn_context` and `event_msg` are metadata/duplicates we skip.
//
// I/O-free so it can be unit-tested in the `node` vitest project.

import type { TranscriptMessage } from './transcript-entry';

// Codex injects synthetic user/developer turns (sandbox + environment context)
// that aren't real chat — drop them.
const CODEX_NOISE_RE = /^\s*<(environment_context|permissions instructions|user_instructions)>/;

// Deterministic id from the raw line so snapshot + tail re-reads of the same line
// produce the same uuid (Codex lines carry no per-line id). FNV-1a → base36.
function hashLine(line: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < line.length; i++) {
    h ^= line.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function joinTextBlocks(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => (b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string'
      ? (b as { text: string }).text
      : ''))
    .filter(Boolean)
    .join('');
}

function parseToolInput(args: unknown): unknown {
  if (typeof args !== 'string') return args ?? {};
  try {
    return JSON.parse(args);
  } catch {
    return args;
  }
}

// Codex exec output is wrapped with a header ("Chunk ID…\nProcess exited with code N\n
// Output:\n<real>"). Show the real output and infer error from a non-zero exit.
function parseToolOutput(raw: unknown): { text: string; isError: boolean } {
  const output = typeof raw === 'string' ? raw : '';
  const exit = output.match(/exited with code (\d+)/);
  const isError = exit ? exit[1] !== '0' : false;
  const marker = output.indexOf('\nOutput:\n');
  const text = marker >= 0 ? output.slice(marker + '\nOutput:\n'.length) : output;
  return { text: text.trimEnd(), isError };
}

function makeMessage(
  line: string,
  role: TranscriptMessage['role'],
  blocks: TranscriptMessage['blocks'],
  timestamp: string | null
): TranscriptMessage | null {
  if (blocks.length === 0) return null;
  return { uuid: `codex-${hashLine(line)}`, role, timestamp, blocks };
}

export function parseCodexLine(line: string): TranscriptMessage | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (obj.type !== 'response_item') return null;
  const payload = obj.payload as Record<string, unknown> | undefined;
  if (!payload) return null;
  const timestamp = typeof obj.timestamp === 'string' ? obj.timestamp : null;

  switch (payload.type) {
    case 'message': {
      const role = payload.role;
      if (role !== 'user' && role !== 'assistant') return null; // skip developer/system
      const text = joinTextBlocks(payload.content);
      if (!text.trim()) return null;
      if (role === 'user' && CODEX_NOISE_RE.test(text)) return null;
      return makeMessage(line, role, [{ type: 'text', text }], timestamp);
    }
    case 'reasoning': {
      const text = joinTextBlocks(payload.summary);
      if (!text.trim()) return null; // summary is usually empty (encrypted) — nothing to show
      return makeMessage(line, 'assistant', [{ type: 'thinking', text }], timestamp);
    }
    case 'function_call':
    case 'local_shell_call': {
      const name = typeof payload.name === 'string' ? payload.name : 'tool';
      return makeMessage(
        line,
        'assistant',
        [
          {
            type: 'tool_use',
            id: typeof payload.call_id === 'string' ? payload.call_id : '',
            name,
            input: parseToolInput(payload.arguments),
          },
        ],
        timestamp
      );
    }
    case 'function_call_output': {
      const { text, isError } = parseToolOutput(payload.output);
      return makeMessage(
        line,
        'user',
        [
          {
            type: 'tool_result',
            toolUseId: typeof payload.call_id === 'string' ? payload.call_id : '',
            text,
            isError,
          },
        ],
        timestamp
      );
    }
    default:
      return null;
  }
}

export function parseCodexTranscript(text: string): TranscriptMessage[] {
  const out: TranscriptMessage[] = [];
  for (const line of text.split('\n')) {
    const msg = parseCodexLine(line);
    if (msg) out.push(msg);
  }
  return out;
}
