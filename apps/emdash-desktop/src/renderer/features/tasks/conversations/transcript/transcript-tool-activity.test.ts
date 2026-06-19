import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '@shared/core/conversations/transcript/transcript-entry';
import {
  pairToolActivities,
  summarizeToolInput,
  toolActivityLabel,
} from './transcript-tool-activity';

describe('summarizeToolInput', () => {
  it('prefers command-like fields from tool input', () => {
    expect(
      summarizeToolInput({
        type: 'tool_use',
        id: 't1',
        name: 'Bash',
        input: { command: 'pnpm test', workdir: '/tmp' },
      })
    ).toBe('pnpm test');
    expect(
      summarizeToolInput({
        type: 'tool_use',
        id: 't2',
        name: 'exec_command',
        input: { cmd: 'ls -la' },
      })
    ).toBe('ls -la');
    expect(
      summarizeToolInput({
        type: 'tool_use',
        id: 't3',
        name: 'Read',
        input: { file_path: '/src/foo.ts' },
      })
    ).toBe('/src/foo.ts');
  });

  it('returns raw string input from malformed Codex arguments', () => {
    expect(
      summarizeToolInput({
        type: 'tool_use',
        id: 'bad',
        name: 'exec_command',
        input: '{not json',
      })
    ).toBe('{not json');
  });

  it('falls back to JSON for unknown input shapes', () => {
    expect(
      summarizeToolInput({
        type: 'tool_use',
        id: 't4',
        name: 'Custom',
        input: { foo: 1, bar: 'x' },
      })
    ).toBe('{"foo":1,"bar":"x"}');
  });
});

describe('toolActivityLabel', () => {
  it('maps known tool names to short labels', () => {
    expect(toolActivityLabel('Bash')).toBe('Ran command');
    expect(toolActivityLabel('Read', 'src/foo.ts')).toBe('Read file: src/foo.ts');
    expect(toolActivityLabel('UnknownTool', 'detail')).toBe('UnknownTool: detail');
  });
});

describe('pairToolActivities', () => {
  it('pairs tool_use and tool_result by id across messages', () => {
    const assistant: TranscriptMessage = {
      uuid: 'a1',
      role: 'assistant',
      timestamp: null,
      blocks: [
        { type: 'tool_use', id: 'call_a', name: 'Bash', input: { command: 'ls' } },
        { type: 'tool_use', id: 'call_b', name: 'Read', input: { file_path: 'README.md' } },
      ],
    };
    const results: TranscriptMessage = {
      uuid: 'r1',
      role: 'user',
      timestamp: null,
      blocks: [
        { type: 'tool_result', toolUseId: 'call_a', text: 'file.txt', isError: false },
        { type: 'tool_result', toolUseId: 'call_b', text: '# Title', isError: false },
      ],
    };

    expect(pairToolActivities([assistant, results])).toEqual([
      {
        id: 'call_a',
        name: 'Bash',
        input: { command: 'ls' },
        summary: 'ls',
        label: 'Ran command: ls',
        resultText: 'file.txt',
        isError: false,
      },
      {
        id: 'call_b',
        name: 'Read',
        input: { file_path: 'README.md' },
        summary: 'README.md',
        label: 'Read file: README.md',
        resultText: '# Title',
        isError: false,
      },
    ]);
  });

  it('leaves result fields undefined when no matching tool_result exists', () => {
    const assistant: TranscriptMessage = {
      uuid: 'a2',
      role: 'assistant',
      timestamp: null,
      blocks: [{ type: 'tool_use', id: 'pending', name: 'Bash', input: { command: 'sleep 1' } }],
    };
    expect(pairToolActivities([assistant])).toEqual([
      {
        id: 'pending',
        name: 'Bash',
        input: { command: 'sleep 1' },
        summary: 'sleep 1',
        label: 'Ran command: sleep 1',
        resultText: undefined,
        isError: undefined,
      },
    ]);
  });

  it('propagates error flags from tool_result', () => {
    const assistant: TranscriptMessage = {
      uuid: 'a3',
      role: 'assistant',
      timestamp: null,
      blocks: [{ type: 'tool_use', id: 'err', name: 'Bash', input: { command: 'false' } }],
    };
    const results: TranscriptMessage = {
      uuid: 'r3',
      role: 'user',
      timestamp: null,
      blocks: [{ type: 'tool_result', toolUseId: 'err', text: 'exit 1', isError: true }],
    };
    expect(pairToolActivities([assistant, results])[0]).toMatchObject({
      isError: true,
      resultText: 'exit 1',
    });
  });
});
