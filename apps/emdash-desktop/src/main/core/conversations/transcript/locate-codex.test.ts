import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { locateCodexTranscript } from './locate-codex';

describe('locateCodexTranscript', () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-locate-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  async function writeRollout(
    rel: string,
    sessionId: string,
    cwd: string,
    mtime?: Date
  ): Promise<string> {
    const dir = path.join(root, rel);
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `rollout-2026-06-18T10-00-00-${sessionId}.jsonl`);
    const meta = JSON.stringify({ type: 'session_meta', payload: { id: sessionId, cwd } });
    await fs.writeFile(file, `${meta}\n`);
    if (mtime) await fs.utimes(file, mtime, mtime);
    return file;
  }

  it('matches by sessionId in the filename', async () => {
    const file = await writeRollout('2026/06/18', 'sess-1', '/work/a');
    expect(await locateCodexTranscript({ sessionId: 'sess-1', root })).toBe(file);
  });

  it('falls back to matching the cwd recorded in session_meta', async () => {
    await writeRollout('2026/06/17', 'other', '/work/other');
    const wanted = await writeRollout('2026/06/18', 'wanted', '/work/target');
    expect(await locateCodexTranscript({ cwd: '/work/target', root })).toBe(wanted);
  });

  it('prefers the newest session when several share a cwd', async () => {
    const old = new Date(Date.now() - 60_000);
    await writeRollout('2026/06/17', 'older', '/work/dup', old);
    const newer = await writeRollout('2026/06/18', 'newer', '/work/dup', new Date());
    expect(await locateCodexTranscript({ cwd: '/work/dup', root })).toBe(newer);
  });

  it('returns null when nothing matches', async () => {
    await writeRollout('2026/06/18', 'x', '/work/a');
    expect(await locateCodexTranscript({ cwd: '/work/none', root })).toBeNull();
    expect(await locateCodexTranscript({ sessionId: 'missing', root })).toBeNull();
  });

  it('returns null when the root does not exist', async () => {
    expect(
      await locateCodexTranscript({ cwd: '/x', root: path.join(root, 'nope') })
    ).toBeNull();
  });
});
