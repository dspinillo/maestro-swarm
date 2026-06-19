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
  sessionId: string;
  /** Workspace cwd — used as the primary, fast lookup hint when available. */
  cwd?: string;
  /** Override the transcript root (tests). Defaults to ~/.claude/projects. */
  root?: string;
}

/**
 * Resolve the on-disk transcript path for a session.
 *
 * The sessionId is a globally-unique UUID, so it is the authoritative key: we
 * try the encoded-cwd directory first (cheap, exact) and otherwise scan the
 * project dirs for a `<sessionId>.jsonl`. Returns null when not found yet — a
 * session may not have flushed its transcript the instant it spawns.
 */
export async function locateTranscript(opts: LocateTranscriptOptions): Promise<string | null> {
  const root = opts.root ?? defaultTranscriptRoot();
  const fileName = `${opts.sessionId}.jsonl`;

  if (opts.cwd) {
    const candidate = path.join(root, encodeProjectDirName(opts.cwd), fileName);
    if (await fileExists(candidate)) return candidate;
  }

  let dirents: string[];
  try {
    dirents = await fs.readdir(root);
  } catch {
    return null;
  }

  let best: { path: string; mtimeMs: number } | null = null;
  for (const dir of dirents) {
    const candidate = path.join(root, dir, fileName);
    try {
      const st = await fs.stat(candidate);
      if (!st.isFile()) continue;
      if (!best || st.mtimeMs > best.mtimeMs) {
        best = { path: candidate, mtimeMs: st.mtimeMs };
      }
    } catch {
      // not in this project dir — keep scanning
    }
  }
  return best?.path ?? null;
}
