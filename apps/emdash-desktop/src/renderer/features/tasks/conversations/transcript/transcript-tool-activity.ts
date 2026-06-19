import type {
  TranscriptBlock,
  TranscriptMessage,
  TranscriptToolResultBlock,
  TranscriptToolUseBlock,
} from '@shared/core/conversations/transcript/transcript-entry';

/** One tool invocation and its optional result, paired by id. */
export interface ToolActivity {
  id: string;
  name: string;
  input: unknown;
  summary: string;
  label: string;
  resultText?: string;
  isError?: boolean;
}

const TOOL_ACTIVITY_LABELS: Record<string, string> = {
  Bash: 'Ran command',
  exec_command: 'Ran command',
  local_shell_call: 'Ran command',
  Read: 'Read file',
  Write: 'Wrote file',
  Edit: 'Edited file',
  Grep: 'Searched text',
  Glob: 'Searched files',
  LS: 'Listed directory',
  MultiEdit: 'Edited file',
  Task: 'Ran task',
  WebFetch: 'Fetched page',
  WebSearch: 'Searched web',
};

/** Pull a human-readable one-liner out of a tool_use input. */
export function summarizeToolInput(block: TranscriptToolUseBlock): string {
  const input = block.input;
  if (typeof input === 'string') return input;
  if (!input || typeof input !== 'object') return '';
  const i = input as Record<string, unknown>;
  const pick =
    i.command ??
    i.cmd ??
    i.file_path ??
    i.path ??
    i.pattern ??
    i.query ??
    i.url ??
    i.description ??
    i.workdir;
  if (typeof pick === 'string') return pick;
  try {
    return JSON.stringify(input);
  } catch {
    return '';
  }
}

/** Short activity label for a tool call (e.g. "Ran command"). */
export function toolActivityLabel(name: string, summary?: string): string {
  const base = TOOL_ACTIVITY_LABELS[name] ?? name;
  const detail = summary?.trim();
  return detail ? `${base}: ${detail}` : base;
}

function collectToolResults(messages: readonly TranscriptMessage[]): Map<string, TranscriptToolResultBlock> {
  const results = new Map<string, TranscriptToolResultBlock>();
  for (const message of messages) {
    for (const block of message.blocks) {
      if (block.type === 'tool_result' && block.toolUseId) {
        results.set(block.toolUseId, block);
      }
    }
  }
  return results;
}

function collectToolUses(blocks: readonly TranscriptBlock[]): TranscriptToolUseBlock[] {
  return blocks.filter((block): block is TranscriptToolUseBlock => block.type === 'tool_use');
}

/**
 * Pair tool_use blocks with matching tool_result blocks by id across a slice of
 * transcript messages (typically one agent turn).
 */
export function pairToolActivities(messages: readonly TranscriptMessage[]): ToolActivity[] {
  const results = collectToolResults(messages);
  const uses = messages.flatMap((message) => collectToolUses(message.blocks));

  return uses.map((use) => {
    const summary = summarizeToolInput(use);
    const result = use.id ? results.get(use.id) : undefined;
    return {
      id: use.id,
      name: use.name,
      input: use.input,
      summary,
      label: toolActivityLabel(use.name, summary),
      resultText: result?.text,
      isError: result?.isError,
    };
  });
}
