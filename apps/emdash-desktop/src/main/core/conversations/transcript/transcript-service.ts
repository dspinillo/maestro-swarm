import { type FSWatcher, watch as fsWatch } from 'node:fs';
import { eq } from 'drizzle-orm';
import { db } from '@main/db/client';
import { conversations, tasks, workspaces } from '@main/db/schema';
import { events } from '@main/lib/events';
import { log } from '@main/lib/logger';
import type { TranscriptMessage } from '@shared/core/conversations/transcript/transcript-entry';
import { transcriptAppendedChannel } from '@shared/core/conversations/transcript/transcript-events';
import { type TranscriptReader, getTranscriptReader } from './registry';
import { TranscriptTailer, readTranscriptChunk } from './read-transcript';

// How often to re-check for a transcript file that does not exist yet (a session
// may not have flushed its first line the instant it spawns), and the safety
// poll interval once watching (in case an fs.watch event is missed/coalesced).
const LOCATE_RETRY_MS = 1000;
const SAFETY_POLL_MS = 1500;

export interface TranscriptSnapshot {
  available: boolean;
  sessionId: string | null;
  messages: TranscriptMessage[];
}

interface ResolvedConversation {
  provider: string;
  reader: TranscriptReader;
  /** Set once Emdash has captured the session id from a hook; may be undefined early. */
  sessionId?: string;
  /** Worktree path — the agent's cwd, used to locate the transcript by workspace. */
  cwd?: string;
}

async function resolveConversation(conversationId: string): Promise<ResolvedConversation | null> {
  const [row] = await db
    .select({
      provider: conversations.provider,
      config: conversations.config,
      cwd: workspaces.path,
    })
    .from(conversations)
    .leftJoin(tasks, eq(tasks.id, conversations.taskId))
    .leftJoin(workspaces, eq(workspaces.id, tasks.workspaceId))
    .where(eq(conversations.id, conversationId))
    .limit(1);

  if (!row) return null;
  const reader = getTranscriptReader(row.provider);
  if (!reader || !row.provider) return null;
  return {
    provider: row.provider,
    reader,
    sessionId: row.config?.providerSessionId,
    cwd: row.cwd ?? undefined,
  };
}

/** One-shot read of the full transcript for a conversation (no watching). */
export async function getTranscriptSnapshot(conversationId: string): Promise<TranscriptSnapshot> {
  const resolved = await resolveConversation(conversationId);
  if (!resolved) return { available: false, sessionId: null, messages: [] };

  const filePath = await resolved.reader.locate({
    sessionId: resolved.sessionId,
    cwd: resolved.cwd,
  });
  const sessionId = resolved.sessionId ?? null;
  if (!filePath) return { available: true, sessionId, messages: [] };

  const chunk = await readTranscriptChunk(filePath, 0, resolved.reader.parse);
  return { available: true, sessionId, messages: chunk.messages };
}

interface WatchState {
  reader: TranscriptReader;
  sessionId?: string;
  cwd?: string;
  tailer: TranscriptTailer | null;
  fsWatcher: FSWatcher | null;
  locateTimer: NodeJS.Timeout | null;
  pollTimer: NodeJS.Timeout | null;
  flushing: boolean;
  stopped: boolean;
}

const watchers = new Map<string, WatchState>();

function emitMessages(conversationId: string, messages: TranscriptMessage[]): void {
  if (messages.length === 0) return;
  events.emit(transcriptAppendedChannel, { conversationId, messages });
}

async function flush(conversationId: string, state: WatchState): Promise<void> {
  if (!state.tailer || state.flushing || state.stopped) return;
  state.flushing = true;
  try {
    const messages = await state.tailer.poll();
    if (!state.stopped) emitMessages(conversationId, messages);
  } catch (err) {
    log.warn('transcript flush failed', { conversationId, err });
  } finally {
    state.flushing = false;
  }
}

function attachWatchTimers(conversationId: string, state: WatchState, filePath: string): void {
  try {
    state.fsWatcher = fsWatch(filePath, () => void flush(conversationId, state));
  } catch (err) {
    // fs.watch can fail on some filesystems; the safety poll still covers us.
    log.warn('transcript fs.watch failed; relying on poll', { conversationId, err });
  }
  state.pollTimer = setInterval(() => void flush(conversationId, state), SAFETY_POLL_MS);
}

// Used only when the file did not exist at start: poll for it, then tail from the
// beginning (the renderer's snapshot was empty, so emitting everything is correct).
async function tryLocate(conversationId: string, state: WatchState): Promise<void> {
  if (state.stopped) return;
  const filePath = await state.reader.locate({ sessionId: state.sessionId, cwd: state.cwd });
  if (state.stopped) return;
  if (!filePath) {
    state.locateTimer = setTimeout(() => void tryLocate(conversationId, state), LOCATE_RETRY_MS);
    return;
  }
  state.tailer = new TranscriptTailer(filePath, state.reader.parse, 0);
  attachWatchTimers(conversationId, state, filePath);
  await flush(conversationId, state);
}

/**
 * Start (or restart) watching a conversation's transcript and return the current
 * full snapshot. Subsequent appends are pushed over `transcriptAppendedChannel`.
 * The watcher's tailer is seeded at the snapshot's end offset, so snapshot and
 * deltas never overlap.
 */
export async function startTranscriptWatch(conversationId: string): Promise<TranscriptSnapshot> {
  stopTranscriptWatch(conversationId);

  const resolved = await resolveConversation(conversationId);
  if (!resolved) return { available: false, sessionId: null, messages: [] };

  const state: WatchState = {
    reader: resolved.reader,
    sessionId: resolved.sessionId,
    cwd: resolved.cwd,
    tailer: null,
    fsWatcher: null,
    locateTimer: null,
    pollTimer: null,
    flushing: false,
    stopped: false,
  };
  watchers.set(conversationId, state);

  const sessionId = resolved.sessionId ?? null;
  const filePath = await resolved.reader.locate({
    sessionId: resolved.sessionId,
    cwd: resolved.cwd,
  });
  if (state.stopped) return { available: true, sessionId, messages: [] };

  if (!filePath) {
    // No transcript yet — start polling for it; snapshot is empty.
    void tryLocate(conversationId, state);
    return { available: true, sessionId, messages: [] };
  }

  const chunk = await readTranscriptChunk(filePath, 0, resolved.reader.parse);
  state.tailer = new TranscriptTailer(filePath, resolved.reader.parse, chunk.offset);
  attachWatchTimers(conversationId, state, filePath);
  return { available: true, sessionId, messages: chunk.messages };
}

export function stopTranscriptWatch(conversationId: string): void {
  const state = watchers.get(conversationId);
  if (!state) return;
  state.stopped = true;
  state.fsWatcher?.close();
  if (state.locateTimer) clearTimeout(state.locateTimer);
  if (state.pollTimer) clearInterval(state.pollTimer);
  watchers.delete(conversationId);
}

/** Stop all watchers (app shutdown). */
export function stopAllTranscriptWatches(): void {
  for (const id of [...watchers.keys()]) stopTranscriptWatch(id);
}
