import { ChevronRight, Terminal, Wrench } from 'lucide-react';
import { useState } from 'react';
import { MarkdownRenderer } from '@renderer/lib/ui/markdown-renderer';
import { cn } from '@renderer/utils/utils';
import type {
  TranscriptBlock,
  TranscriptMessage,
  TranscriptToolUseBlock,
} from '@shared/core/conversations/transcript/transcript-entry';

/** Pull a human-readable one-liner out of a tool_use input. */
function summarizeToolInput(block: TranscriptToolUseBlock): string {
  const input = block.input;
  if (!input || typeof input !== 'object') return '';
  const i = input as Record<string, unknown>;
  const pick =
    i.command ?? i.cmd ?? i.file_path ?? i.path ?? i.pattern ?? i.query ?? i.url ?? i.description;
  if (typeof pick === 'string') return pick;
  try {
    return JSON.stringify(input);
  } catch {
    return '';
  }
}

function clamp(text: string, max = 2000): string {
  return text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more chars)` : text;
}

function ThinkingBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 text-foreground-muted hover:text-foreground"
      >
        <ChevronRight className={cn('h-3 w-3 transition-transform', open && 'rotate-90')} />
        Thinking
      </button>
      {open ? (
        <div className="mt-1 whitespace-pre-wrap border-l-2 border-border pl-2 text-foreground-muted">
          {text}
        </div>
      ) : null}
    </div>
  );
}

function ToolBlock({ block }: { block: TranscriptToolUseBlock }) {
  const summary = summarizeToolInput(block);
  const isBash = block.name === 'Bash';
  return (
    <div className="flex items-start gap-2 rounded-md border border-border bg-background-secondary px-2 py-1 text-xs">
      {isBash ? (
        <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-foreground-muted" />
      ) : (
        <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-foreground-muted" />
      )}
      <div className="min-w-0">
        <span className="font-medium">{block.name}</span>
        {summary ? (
          <span className="ml-2 break-all font-mono text-foreground-muted">{clamp(summary, 240)}</span>
        ) : null}
      </div>
    </div>
  );
}

function ToolResultBlock({ text, isError }: { text: string; isError: boolean }) {
  if (!text.trim()) return null;
  return (
    <pre
      className={cn(
        'max-h-48 overflow-auto whitespace-pre-wrap rounded-md border px-2 py-1 font-mono text-xs',
        isError
          ? 'border-border-destructive/40 bg-background-destructive/10 text-foreground-destructive'
          : 'border-border bg-background-secondary text-foreground-muted'
      )}
    >
      {clamp(text)}
    </pre>
  );
}

function Block({ block }: { block: TranscriptBlock }) {
  switch (block.type) {
    case 'text':
      return (
        <div className="text-sm leading-relaxed">
          <MarkdownRenderer content={block.text} />
        </div>
      );
    case 'thinking':
      return <ThinkingBlock text={block.text} />;
    case 'tool_use':
      return <ToolBlock block={block} />;
    case 'tool_result':
      return <ToolResultBlock text={block.text} isError={block.isError} />;
    default:
      return null;
  }
}

/** The user's own message — a compact filled card (Cursor style), plain text. */
export function UserTurn({ message }: { message: TranscriptMessage }) {
  const text = message.blocks
    .filter((b): b is Extract<TranscriptBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('\n');
  return (
    <div className="whitespace-pre-wrap break-words rounded-lg bg-background-2 px-3 py-2 text-sm leading-relaxed">
      {text}
    </div>
  );
}

/**
 * One agent turn: all the assistant blocks (thinking, text, tool calls) and the
 * tool results they produced, flowing together below the user's message — no
 * card, so the user's card is the visual divider between turns.
 */
export function AgentTurn({ messages }: { messages: TranscriptMessage[] }) {
  return (
    <div className="flex flex-col gap-3 px-0.5">
      {messages.flatMap((message, mi) =>
        message.blocks.map((block, bi) => <Block key={`${mi}-${bi}`} block={block} />)
      )}
    </div>
  );
}
