import {
  ChevronRight,
  FileSearch,
  FolderSearch,
  Globe,
  Pencil,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { MarkdownRenderer } from '@renderer/lib/ui/markdown-renderer';
import { cn } from '@renderer/utils/utils';
import type {
  TranscriptBlock,
  TranscriptMessage,
  TranscriptToolResultBlock,
  TranscriptToolUseBlock,
} from '@shared/core/conversations/transcript/transcript-entry';
import { summarizeToolInput, toolActivityLabel } from './transcript-tool-activity';

type RenderBlock =
  | Exclude<TranscriptBlock, TranscriptToolUseBlock | TranscriptToolResultBlock>
  | { type: 'tool_activity'; tool: TranscriptToolUseBlock; results: TranscriptToolResultBlock[] };

function ToolIcon({ name }: { name: string }) {
  switch (name) {
    case 'Bash':
    case 'exec_command':
    case 'local_shell_call':
      return <Terminal className="h-3.5 w-3.5 shrink-0" />;
    case 'Read':
      return <FileSearch className="h-3.5 w-3.5 shrink-0" />;
    case 'Edit':
    case 'MultiEdit':
      return <Pencil className="h-3.5 w-3.5 shrink-0" />;
    case 'Grep':
      return <Search className="h-3.5 w-3.5 shrink-0" />;
    case 'Glob':
    case 'LS':
      return <FolderSearch className="h-3.5 w-3.5 shrink-0" />;
    case 'WebFetch':
    case 'WebSearch':
      return <Globe className="h-3.5 w-3.5 shrink-0" />;
    default:
      return <Wrench className="h-3.5 w-3.5 shrink-0" />;
  }
}

function clamp(text: string, max = 2000): string {
  return text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more chars)` : text;
}

function compact(text: string, max = 180): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

function collectRenderBlocks(messages: TranscriptMessage[]): RenderBlock[] {
  const blocks: RenderBlock[] = [];
  const pendingTools = new Map<string, Extract<RenderBlock, { type: 'tool_activity' }>>();

  for (const message of messages) {
    for (const block of message.blocks) {
      if (block.type === 'tool_use') {
        const activity: Extract<RenderBlock, { type: 'tool_activity' }> = {
          type: 'tool_activity',
          tool: block,
          results: [],
        };
        blocks.push(activity);
        if (block.id) pendingTools.set(block.id, activity);
      } else if (block.type === 'tool_result') {
        const activity = pendingTools.get(block.toolUseId);
        if (activity) {
          activity.results.push(block);
          pendingTools.delete(block.toolUseId);
        } else {
          blocks.push({
            type: 'tool_activity',
            tool: { type: 'tool_use', id: block.toolUseId, name: 'Tool', input: {} },
            results: [block],
          });
        }
      } else {
        blocks.push(block);
      }
    }
  }

  return blocks;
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

function ToolActivityBlock({
  tool,
  results,
}: {
  tool: TranscriptToolUseBlock;
  results: TranscriptToolResultBlock[];
}) {
  const [open, setOpen] = useState(false);
  const summary = summarizeToolInput(tool);
  const output = results.map((result) => result.text).filter((text) => text.trim()).join('\n\n');
  const hasDetails = Boolean(summary || output.trim());
  const isError = results.some((result) => result.isError);

  return (
    <div className="text-xs text-foreground-muted">
      <button
        type="button"
        disabled={!hasDetails}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'group flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors',
          hasDetails && 'hover:bg-background-2 hover:text-foreground',
          isError && 'text-foreground-destructive'
        )}
      >
        {hasDetails ? (
          <ChevronRight className={cn('h-3 w-3 shrink-0 transition-transform', open && 'rotate-90')} />
        ) : (
          <span className="h-3 w-3 shrink-0" />
        )}
        <ToolIcon name={tool.name} />
        <span className="shrink-0 font-medium">{toolActivityLabel(tool.name)}</span>
        {summary ? (
          <span className="min-w-0 truncate font-mono opacity-75">{compact(summary)}</span>
        ) : null}
      </button>
      {open ? (
        <div className="ml-6 mt-1 space-y-2 border-l border-border pl-3">
          {summary ? (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-foreground-muted">
              {clamp(summary)}
            </pre>
          ) : null}
          {output.trim() ? (
            <pre
              className={cn(
                'max-h-52 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed',
                isError ? 'text-foreground-destructive' : 'text-foreground-muted'
              )}
            >
              {clamp(output)}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Block({ block }: { block: RenderBlock }) {
  switch (block.type) {
    case 'text':
      return (
        <div className="text-sm leading-relaxed">
          <MarkdownRenderer content={block.text} />
        </div>
      );
    case 'thinking':
      return <ThinkingBlock text={block.text} />;
    case 'tool_activity':
      return <ToolActivityBlock tool={block.tool} results={block.results} />;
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
    <div className="flex justify-start">
      <div className="w-fit max-w-full whitespace-pre-wrap break-words rounded-lg bg-background-2 px-3 py-2 text-sm leading-relaxed">
        {text}
      </div>
    </div>
  );
}

/**
 * One agent turn: all the assistant blocks (thinking, text, tool calls) and the
 * tool results they produced, flowing together below the user's message — no
 * card, so the user's card is the visual divider between turns.
 */
export function AgentTurn({ messages }: { messages: TranscriptMessage[] }) {
  const blocks = collectRenderBlocks(messages);
  return (
    <div className="flex flex-col gap-3 px-0.5">
      {blocks.map((block, i) => <Block key={i} block={block} />)}
    </div>
  );
}
