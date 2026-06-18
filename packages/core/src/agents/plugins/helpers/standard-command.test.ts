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

  it('emits `<permissionModeFlag> <mode>` when a permission mode is selected', () => {
    const cmd = buildStandardCommand(ctx({ permissionMode: 'plan' }), {
      permissionModeFlag: '--permission-mode',
    });
    expect(cmd.args).toEqual(['--permission-mode', 'plan']);
  });

  it('omits the permission-mode flag when no mode is selected (agent default)', () => {
    const cmd = buildStandardCommand(ctx({ permissionMode: undefined }), {
      permissionModeFlag: '--permission-mode',
    });
    expect(cmd.args).not.toContain('--permission-mode');
  });

  it('omits the permission-mode flag when the provider declares no permissionModeFlag', () => {
    const cmd = buildStandardCommand(ctx({ permissionMode: 'plan' }), {});
    expect(cmd.args).toEqual([]);
  });

  it('suppresses the auto-approve flag when a permission mode is active', () => {
    const cmd = buildStandardCommand(ctx({ permissionMode: 'plan', autoApprove: true }), {
      autoApproveFlag: '--dangerously-skip-permissions',
      permissionModeFlag: '--permission-mode',
    });
    expect(cmd.args).toEqual(['--permission-mode', 'plan']);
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
