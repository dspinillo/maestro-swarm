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

export function TranscriptMessageView({ message }: { message: TranscriptMessage }) {
  const isUser = message.role === 'user';
  // A user line that only carries tool results is agent plumbing, not a chat turn.
  const isToolResultOnly =
    isUser && message.blocks.every((b) => b.type === 'tool_result');

  if (isUser && !isToolResultOnly) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-background-secondary px-3 py-2 text-sm leading-relaxed">
          {message.blocks.map((block, i) => (
            <Block key={i} block={block} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {message.blocks.map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </div>
  );
}
