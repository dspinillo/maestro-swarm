import { type Dirent, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LocateTranscriptOptions } from './locate-transcript';

// Codex stores sessions under ~/.codex/sessions/YYYY/MM/DD/rollout-<ts>-<uuid>.jsonl.
// Unlike Claude, the directory is by date, not cwd — so we identify the right file
// by the sessionId embedded in the filename, or by the cwd recorded in the first
// line (`session_meta`). We cap the scan to the most recently modified files.
const MAX_SCAN = 200;

export function defaultCodexTranscriptRoot(): string {
  return path.join(os.homedir(), '.codex', 'sessions');
}

/** Recursively collect rollout-*.jsonl files with their mtime, newest first. */
async function listRolloutFiles(root: string): Promise<{ path: string; mtimeMs: number }[]> {
  const out: { path: string; mtimeMs: number }[] = [];

  async function walk(dir: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.name.startsWith('rollout-') && entry.name.endsWith('.jsonl')) {
        try {
          const st = await fs.stat(full);
          out.push({ path: full, mtimeMs: st.mtimeMs });
        } catch {
          // skip unreadable
        }
      }
    }
  }

  await walk(root);
  out.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return out;
}

/** Read just the first line of a file (the session_meta record). */
async function readFirstLine(filePath: string): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof fs.open>>;
  try {
    handle = await fs.open(filePath, 'r');
  } catch {
    return null;
  }
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const text = buffer.subarray(0, bytesRead).toString('utf8');
    const nl = text.indexOf('\n');
    return nl >= 0 ? text.slice(0, nl) : text;
  } finally {
    await handle.close();
  }
}

function sessionMetaCwd(firstLine: string): string | null {
  try {
    const obj = JSON.parse(firstLine) as { type?: string; payload?: { cwd?: unknown } };
    if (obj.type !== 'session_meta') return null;
    return typeof obj.payload?.cwd === 'string' ? obj.payload.cwd : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the Codex rollout transcript for a conversation. Prefers the sessionId
 * (matched against the filename) and otherwise finds the newest session whose
 * recorded cwd equals the worktree path. Returns null when nothing matches yet.
 */
export async function locateCodexTranscript(opts: LocateTranscriptOptions): Promise<string | null> {
  const root = opts.root ?? defaultCodexTranscriptRoot();
  const files = await listRolloutFiles(root);
  if (files.length === 0) return null;

  if (opts.sessionId) {
    const match = files.find((f) => path.basename(f.path).includes(opts.sessionId as string));
    if (match) return match.path;
  }

  if (opts.cwd) {
    for (const file of files.slice(0, MAX_SCAN)) {
      const firstLine = await readFirstLine(file.path);
      if (firstLine && sessionMetaCwd(firstLine) === opts.cwd) return file.path;
    }
  }

  return null;
}
