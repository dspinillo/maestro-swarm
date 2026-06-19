import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Where Claude Code stores per-session transcripts. Each project (cwd) becomes a
// directory whose name is the absolute cwd with every non-alphanumeric character
// replaced by `-`; inside it, one `<sessionId>.jsonl` file per session.
//
// Example: cwd `/Users/dhiego/maestro-swarm` →
//   ~/.claude/projects/-Users-dhiego-maestro-swarm/<sessionId>.jsonl

export function defaultTranscriptRoot(): string {
  return path.join(os.homedir(), '.claude', 'projects');
}

/** Encode an absolute cwd into Claude Code's project directory name. */
export function encodeProjectDirName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

async function fileExists(p: string): Promise<boolean> {
  try {
    const st = await fs.stat(p);
    return st.isFile();
  } catch {
    return false;
  }
}

export interface LocateTranscriptOptions {
  /** Claude session UUID, when known (authoritative). */
  sessionId?: string;
  /** Workspace cwd — fast hint with sessionId, and the fallback key without it. */
  cwd?: string;
  /** Override the transcript root (tests). Defaults to ~/.claude/projects. */
  root?: string;
}

/** Newest `<uuid>.jsonl` in a project dir, or null. Ignores non-transcript files. */
async function newestTranscriptInDir(dir: string): Promise<string | null> {
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return null;
  }
  let best: { path: string; mtimeMs: number } | null = null;
  for (const name of entries) {
    if (!name.endsWith('.jsonl')) continue;
    const candidate = path.join(dir, name);
    try {
      const st = await fs.stat(candidate);
      if (!st.isFile()) continue;
      if (!best || st.mtimeMs > best.mtimeMs) best = { path: candidate, mtimeMs: st.mtimeMs };
    } catch {
      // skip unreadable entries
    }
  }
  return best?.path ?? null;
}

/**
 * Resolve the on-disk transcript path for a Claude conversation.
 *
 * Preference order: exact `<sessionId>.jsonl` in the encoded-cwd dir → scan all
 * project dirs for that sessionId → newest transcript in the encoded-cwd dir.
 * The cwd fallback matters because Emdash only learns the providerSessionId after
 * the first hook fires; before that we can still find the session by its worktree.
 * Returns null when nothing exists yet.
 */
export async function locateTranscript(opts: LocateTranscriptOptions): Promise<string | null> {
  const root = opts.root ?? defaultTranscriptRoot();

  if (opts.sessionId) {
    const fileName = `${opts.sessionId}.jsonl`;

    if (opts.cwd) {
      const candidate = path.join(root, encodeProjectDirName(opts.cwd), fileName);
      if (await fileExists(candidate)) return candidate;
    }

    let dirents: string[];
    try {
      dirents = await fs.readdir(root);
    } catch {
      dirents = [];
    }
    let best: { path: string; mtimeMs: number } | null = null;
    for (const dir of dirents) {
      const candidate = path.join(root, dir, fileName);
      try {
        const st = await fs.stat(candidate);
        if (!st.isFile()) continue;
        if (!best || st.mtimeMs > best.mtimeMs) best = { path: candidate, mtimeMs: st.mtimeMs };
      } catch {
        // not in this project dir — keep scanning
      }
    }
    if (best) return best.path;
  }

  if (opts.cwd) {
    return newestTranscriptInDir(path.join(root, encodeProjectDirName(opts.cwd)));
  }

  return null;
}
