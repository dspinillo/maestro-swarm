// Pure parsing of Claude Code transcript JSONL into a normalized chat model.
//
// Claude Code persists each session as a JSONL file under
// `~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl`. Every line is one JSON
// object with a discriminating `type`. For a chat-first UI we only care about
// `user` and `assistant` lines; everything else (mode, system, attachment,
// file-history-snapshot, ai-title, ...) is transport/bookkeeping noise.
//
// This module is intentionally I/O-free so it can be unit-tested in the `node`
// vitest project. File location, tailing and watching live in the main process
// (see `@main/core/conversations/transcript`).

export type TranscriptRole = 'user' | 'assistant';

export interface TranscriptTextBlock {
  type: 'text';
  text: string;
}

export interface TranscriptThinkingBlock {
  type: 'thinking';
  text: string;
}

export interface TranscriptToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: unknown;
}

export interface TranscriptToolResultBlock {
  type: 'tool_result';
  toolUseId: string;
  text: string;
  isError: boolean;
}

export type TranscriptBlock =
  | TranscriptTextBlock
  | TranscriptThinkingBlock
  | TranscriptToolUseBlock
  | TranscriptToolResultBlock;

export interface TranscriptMessage {
  /** Stable id from the JSONL line; falls back to a synthetic id when absent. */
  uuid: string;
  role: TranscriptRole;
  /** ISO timestamp from the line, or null when the line had none. */
  timestamp: string | null;
  blocks: TranscriptBlock[];
}

// User lines that are actually slash-command echoes or local-command plumbing.
// These carry no conversational meaning and should not appear as chat bubbles.
const COMMAND_TAG_RE =
  /^\s*<(command-name|command-message|command-args|command-contents|local-command-caveat|local-command-stdout|local-command-stderr)>/;

function isCommandNoise(text: string): boolean {
  return COMMAND_TAG_RE.test(text);
}

/** Flatten a tool_result `content` (string | array of text/other) into text. */
function flattenToolResultContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const p = part as Record<string, unknown>;
          if (typeof p.text === 'string') return p.text;
          if (p.type === 'image') return '[image]';
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function normalizeBlocks(content: unknown, role: TranscriptRole): TranscriptBlock[] {
  if (typeof content === 'string') {
    const text = content.trim();
    if (!text) return [];
    return [{ type: 'text', text: content }];
  }
  if (!Array.isArray(content)) return [];

  const blocks: TranscriptBlock[] = [];
  for (const raw of content) {
    if (!raw || typeof raw !== 'object') continue;
    const b = raw as Record<string, unknown>;
    switch (b.type) {
      case 'text': {
        const text = typeof b.text === 'string' ? b.text : '';
        if (text.trim()) blocks.push({ type: 'text', text });
        break;
      }
      case 'thinking': {
        const text = typeof b.thinking === 'string' ? b.thinking : '';
        if (text.trim()) blocks.push({ type: 'thinking', text });
        break;
      }
      case 'tool_use': {
        blocks.push({
          type: 'tool_use',
          id: typeof b.id === 'string' ? b.id : '',
          name: typeof b.name === 'string' ? b.name : 'tool',
          input: b.input ?? {},
        });
        break;
      }
      case 'tool_result': {
        blocks.push({
          type: 'tool_result',
          toolUseId: typeof b.tool_use_id === 'string' ? b.tool_use_id : '',
          text: flattenToolResultContent(b.content),
          isError: b.is_error === true,
        });
        break;
      }
      default:
        // ignore unknown block kinds (e.g. redacted_thinking) — keep forward-compatible
        break;
    }
  }
  // For user lines, suppress command/caveat plumbing that slipped in as text.
  if (role === 'user') {
    return blocks.filter((blk) => blk.type !== 'text' || !isCommandNoise(blk.text));
  }
  return blocks;
}

let syntheticCounter = 0;

/**
 * Parse one JSONL line into a normalized chat message, or `null` when the line
 * is not a renderable user/assistant turn (meta, plumbing, malformed, empty).
 */
export function parseTranscriptLine(line: string): TranscriptMessage | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }

  const type = obj.type;
  if (type !== 'user' && type !== 'assistant') return null;
  if (obj.isMeta === true) return null;

  const message = obj.message as Record<string, unknown> | undefined;
  if (!message) return null;

  // A plain string user line that is pure command noise → drop the whole line.
  if (type === 'user' && typeof message.content === 'string' && isCommandNoise(message.content)) {
    return null;
  }

  const blocks = normalizeBlocks(message.content, type);
  if (blocks.length === 0) return null;

  const uuid = typeof obj.uuid === 'string' ? obj.uuid : `synthetic-${syntheticCounter++}`;
  const timestamp = typeof obj.timestamp === 'string' ? obj.timestamp : null;

  return { uuid, role: type, timestamp, blocks };
}

/**
 * Parse a full (or partial) JSONL blob into ordered messages, skipping noise.
 * Lines without a trailing newline are still parsed; callers tailing a live
 * file should pass only the complete-line prefix (see read-transcript).
 */
export function parseTranscript(text: string): TranscriptMessage[] {
  const out: TranscriptMessage[] = [];
  for (const line of text.split('\n')) {
    const msg = parseTranscriptLine(line);
    if (msg) out.push(msg);
  }
  return out;
}
