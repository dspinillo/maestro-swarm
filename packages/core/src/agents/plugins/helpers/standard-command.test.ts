import { describe, expect, it } from 'vitest';
import type { CommandContext } from '../capabilities/prompt';
import { buildStandardCommand } from './standard-command';

function ctx(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    cli: '/usr/local/bin/claude',
    autoApprove: false,
    model: '',
    ...overrides,
  };
}

describe('buildStandardCommand model selection', () => {
  it('emits `<modelFlag> <model>` when a model is selected', () => {
    const cmd = buildStandardCommand(ctx({ model: 'sonnet' }), { modelFlag: '--model' });
    expect(cmd.args).toEqual(['--model', 'sonnet']);
  });

  it('omits the model flag when no model is selected (agent default)', () => {
    const cmd = buildStandardCommand(ctx({ model: '' }), { modelFlag: '--model' });
    expect(cmd.args).not.toContain('--model');
  });

  it('omits the model flag when the provider declares no modelFlag', () => {
    const cmd = buildStandardCommand(ctx({ model: 'sonnet' }), {});
    expect(cmd.args).toEqual([]);
  });

  it('supports `=`-style model flags without a separate arg', () => {
    const cmd = buildStandardCommand(ctx({ model: 'gemini-2.5-pro' }), { modelFlag: '--model=' });
    expect(cmd.args).toEqual(['--model=gemini-2.5-pro']);
  });

  it('places the model flag before the positional initial prompt', () => {
    const cmd = buildStandardCommand(ctx({ model: 'opus', initialPrompt: 'do the thing' }), {
      modelFlag: '--model',
      initialPromptFlag: '',
    });
    expect(cmd.args).toEqual(['--model', 'opus', 'do the thing']);
  });
});
