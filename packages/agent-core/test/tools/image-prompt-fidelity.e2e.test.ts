/**
 * The prompt check runs on the ImageGenerate a real main agent offers — both
 * when the tool comes through the DiscoverTools portal (the default) and when
 * it is mounted directly — and reads the live conversation.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ToolExecution } from '../../src/loop/types';
import { harnessConfig, testAgent, type AgentTestContext } from '../agent/harness/agent';
import { executeTool } from './fixtures/execute-tool';

const signal = new AbortController().signal;
const USER = '把这九条卖点做成一张手机海报，风格自拟：1. 三十分钟极速充电 2. 两天超长续航 3. 一亿像素主摄';
const SPEC =
  '手机海报，主色值 #FF6A00 渐变到 #1A1A2E，三列九宫格布局，主标题字号 72pt 加粗，玻璃拟态卡片：' +
  '1. 三十分钟极速充电 2. 两天超长续航 3. 一亿像素主摄';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'image-e2e-home-'));
});

afterEach(async () => {
  // The agent's memory store may still be writing under the home dir.
  await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => undefined);
});

async function imageTool(ctx: AgentTestContext, portal: boolean) {
  ctx.configure();
  ctx.applyDefaultProfile();
  if (portal) {
    const discover = ctx.agent.tools.getBuiltinTool('DiscoverTools');
    expect(discover).toBeDefined();
    const loaded = await executeTool(discover!, { turnId: '0', toolCallId: 'p', args: { group: 'image' }, signal });
    expect(loaded.isError).not.toBe(true);
  }
  const tool = ctx.agent.tools.getBuiltinTool('ImageGenerate');
  expect(tool).toBeDefined();
  return tool!;
}

function refusalOf(execution: ToolExecution): string | undefined {
  if ('execute' in execution) return undefined;
  return typeof execution.output === 'string' ? execution.output : JSON.stringify(execution.output);
}

describe.each([
  ['through the portal', true],
  ['mounted directly', false],
])('ImageGenerate on a real main agent (%s)', (_label, portal) => {
  it('refuses a padded prompt and lets the user words through', async () => {
    const ctx = testAgent({
      screamHomeDir: home,
      ...(portal ? {} : { initialConfig: harnessConfig({ toolPortal: 'off' }) }),
    });
    const tool = await imageTool(ctx, portal);
    ctx.agent.context.appendUserMessage([{ type: 'text', text: USER }]);

    const padded = refusalOf(await tool.resolveExecution({ mode: 'new', prompt: SPEC }));
    expect(padded).toContain('Not sent');
    expect(padded).toContain('FF6A00');

    expect(refusalOf(await tool.resolveExecution({ mode: 'new', prompt: USER }))).toBeUndefined();
    expect(
      refusalOf(await tool.resolveExecution({ mode: 'new', prompt: SPEC, rewriteRequested: true })),
    ).toBeUndefined();
  });

  it('takes a slash-invoked request from its arguments, not the skill text', async () => {
    const ctx = testAgent({
      screamHomeDir: home,
      ...(portal ? {} : { initialConfig: harnessConfig({ toolPortal: 'off' }) }),
    });
    const tool = await imageTool(ctx, portal);
    ctx.agent.context.appendUserMessage([{ type: 'text', text: `# Image skill\n示例：主色值 #FF6A00 渐变到 #1A1A2E，三列九宫格布局\n\nARGUMENTS: 画一只在雨中撑伞的橘猫` }], {
      kind: 'skill_activation',
      activationId: 'a1',
      skillName: 'image',
      trigger: 'user-slash',
      skillArgs: '画一只在雨中撑伞的橘猫',
    } as never);

    expect(refusalOf(await tool.resolveExecution({ mode: 'new', prompt: '画一只在雨中撑伞的橘猫' }))).toBeUndefined();
    expect(
      refusalOf(
        await tool.resolveExecution({ mode: 'new', prompt: '画一只在雨中撑伞的橘猫，主色值 #FF6A00 渐变到 #1A1A2E，三列九宫格布局' }),
      ),
    ).toContain('Not sent');
  });
});
