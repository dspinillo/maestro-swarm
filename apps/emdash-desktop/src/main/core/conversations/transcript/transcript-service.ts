import { type FSWatcher, watch as fsWatch } from 'node:fs';
import { eq } from 'drizzle-orm';
import { db } from '@main/db/client';
import { conversations } from '@main/db/schema';
import { events } from '@main/lib/events';
import { log } from '@main/lib/logger';
import type { TranscriptMessage } from '@shared/core/conversations/transcript/transcript-entry';
import { transcriptAppendedChannel } from '@shared/core/conversations/transcript/transcript-events';
import { locateTranscript } from './locate-transcript';
import { TranscriptTailer, readTranscriptChunk } from './read-transcript';

// Only Claude Code writes the JSONL transcript format we parse. Other providers
// have no transcript, so the chat view falls back to the terminal for them.
const TRANSCRIPT_PROVIDER = 'claude';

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
  sessionId: string;
}

async function resolveConversation(conversationId: string): Promise<ResolvedConversation | null> {
  const [row] = await db
    .select({ provider: conversations.provider, config: conversations.config })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);

  if (!row) return null;
  if (row.provider !== TRANSCRIPT_PROVIDER) return null;
  const sessionId = row.config?.providerSessionId;
  if (!sessionId) return null;
  return { sessionId };
}

/** One-shot read of the full transcript for a conversation (no watching). */
export async function getTranscriptSnapshot(conversationId: string): Promise<TranscriptSnapshot> {
  const resolved = await resolveConversation(conversationId);
  if (!resolved) return { available: false, sessionId: null, messages: [] };

  const filePath = await locateTranscript({ sessionId: resolved.sessionId });
  if (!filePath) return { available: true, sessionId: resolved.sessionId, messages: [] };

  const chunk = await readTranscriptChunk(filePath, 0);
  return { available: true, sessionId: resolved.sessionId, messages: chunk.messages };
}

interface WatchState {
  sessionId: string;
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

function attachFileWatch(conversationId: string, state: WatchState, filePath: string): void {
  state.tailer = new TranscriptTailer(filePath);
  try {
    state.fsWatcher = fsWatch(filePath, () => void flush(conversationId, state));
  } catch (err) {
    // fs.watch can fail on some filesystems; the safety poll still covers us.
    log.warn('transcript fs.watch failed; relying on poll', { conversationId, err });
  }
  state.pollTimer = setInterval(() => void flush(conversationId, state), SAFETY_POLL_MS);
}

async function tryLocate(conversationId: string, state: WatchState, cwd?: string): Promise<void> {
  if (state.stopped) return;
  const filePath = await locateTranscript({ sessionId: state.sessionId, cwd });
  if (state.stopped) return;
  if (!filePath) {
    state.locateTimer = setTimeout(() => void tryLocate(conversationId, state, cwd), LOCATE_RETRY_MS);
    return;
  }
  attachFileWatch(conversationId, state, filePath);
  // Pick up anything written before the snapshot was returned, plus future appends.
  await flush(conversationId, state);
}

/**
 * Start (or restart) watching a conversation's transcript and return the current
 * full snapshot. Subsequent appends are pushed over `transcriptAppendedChannel`.
 * The returned snapshot and the first delta may overlap; the renderer dedupes by
 * `uuid`, so this is safe.
 */
export async function startTranscriptWatch(conversationId: string): Promise<TranscriptSnapshot> {
  stopTranscriptWatch(conversationId);

  const resolved = await resolveConversation(conversationId);
  if (!resolved) return { available: false, sessionId: null, messages: [] };

  const state: WatchState = {
    sessionId: resolved.sessionId,
    tailer: null,
    fsWatcher: null,
    locateTimer: null,
    pollTimer: null,
    flushing: false,
    stopped: false,
  };
  watchers.set(conversationId, state);

  const snapshot = await getTranscriptSnapshot(conversationId);
  if (!state.stopped) void tryLocate(conversationId, state);
  return snapshot;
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
