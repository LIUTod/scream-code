/**
 * Prompt fidelity: the image prompt is held to the user's words — measured,
 * not just asked for in the skill.
 */

import { describe, expect, it } from 'vitest';

import type { ContextMessage } from '../../src/agent/context/types';
import {
  measurePromptFidelity,
  promptRewriteRefusal,
  promptSourcesFromHistory,
} from '../../src/tools/builtin/image/prompt-fidelity';

function msg(role: 'user' | 'assistant' | 'tool', text: string, extra: Partial<ContextMessage> = {}): ContextMessage {
  const origin = role === 'user' ? { origin: { kind: 'user' } } : {};
  return { role, content: [{ type: 'text', text }], toolCalls: [], ...origin, ...extra } as ContextMessage;
}

const POINTS =
  '1. 三十分钟极速充电 2. 两天超长续航 3. 一亿像素主摄 4. 防水防尘 5. 轻薄机身 6. 120Hz高刷屏 7. 双扬声器 8. 无线反充 9. 三年质保';

describe('measurePromptFidelity', () => {
  it('passes the user words as written', () => {
    expect(measurePromptFidelity('画一只猫', ['画一只猫']).tooMuchAdded).toBe(false);
    expect(measurePromptFidelity('a cat sitting on a red sofa', ['draw a cat sitting on a red sofa']).tooMuchAdded).toBe(
      false,
    );
  });

  it('allows joining words and reordered punctuation around the user copy', () => {
    const user = '做一张竖版海报，主标题『春日特惠』，副标题『全场五折』，暖色调';
    const prompt = '竖版海报。主标题：春日特惠；副标题：全场五折；暖色调';
    expect(measurePromptFidelity(prompt, [user]).tooMuchAdded).toBe(false);
  });

  it('flags a spec the assistant wrote around the user copy', () => {
    const user = `把这九条卖点做成一张手机海报，风格自拟：${POINTS}`;
    const prompt =
      `手机海报，主色值 #FF6A00 渐变到 #1A1A2E，三列九宫格布局，主标题字号 72pt 加粗，卖点字号 28pt，` +
      `底部留白 15%，玻璃拟态卡片，左上角放品牌标志：${POINTS}`;
    const fidelity = measurePromptFidelity(prompt, [user]);
    expect(fidelity.tooMuchAdded).toBe(true);
    expect(fidelity.added.join(' ')).toContain('FF6A00');
    expect(fidelity.added.join(' ')).toContain('九宫格');
    const refusal = promptRewriteRefusal(fidelity);
    expect(refusal).toContain('rewriteRequested');
    expect(refusal).toContain('FF6A00');
  });

  it('splits letters and digits from CJK written next to them', () => {
    const user = '海报卖点：6. 120Hz高刷屏 7. 双扬声器';
    expect(measurePromptFidelity('120Hz 高刷屏，双扬声器', [user]).tooMuchAdded).toBe(false);
    expect(measurePromptFidelity('主色值#FF6A00渐变，120Hz高刷屏', [user]).added.join(' ')).toContain('FF6A00');
  });

  it('flags a translation of the user words', () => {
    const fidelity = measurePromptFidelity('An orange cat holding an umbrella in the rain', ['画一只在雨中撑伞的橘猫']);
    expect(fidelity.tooMuchAdded).toBe(true);
  });

  it('takes copy the user pointed to in a file', () => {
    const prompt = `海报：${POINTS}`;
    expect(measurePromptFidelity(prompt, ['用 docs/points.md 里的卖点做海报', POINTS]).tooMuchAdded).toBe(false);
  });

  it('lets a fixed typo through but not a small embellishment', () => {
    expect(measurePromptFidelity('画一只在雨中撑伞的橘猫', ['画一只在雨中撑伞得橘猫']).tooMuchAdded).toBe(false);
    expect(measurePromptFidelity('画一只可爱的猫', ['画一只猫']).tooMuchAdded).toBe(true);
    expect(measurePromptFidelity('a cat sitting on a red sofa, watercolor', ['draw a cat sitting on a red sofa']).tooMuchAdded).toBe(
      true,
    );
  });

  it('does not count words that only appear split up in the sources', () => {
    const fidelity = measurePromptFidelity('一只橘猫在弹钢琴', ['橘猫', '钢琴']);
    expect(fidelity.addedChars).toBe(8);
    expect(fidelity.tooMuchAdded).toBe(true);
  });
});

describe('promptSourcesFromHistory', () => {
  it('uses user messages, tool results and earlier assistant text, not the current reply or injections', () => {
    const history = [
      msg('user', '帮我写九条卖点', { id: 'm1' }),
      msg('assistant', `好的：${POINTS}`),
      msg('user', '把上面的卖点做成海报', { id: 'm3' }),
      msg('user', 'memory hint', { origin: { kind: 'injection' } as ContextMessage['origin'] }),
      msg('user', 'hook said this', { origin: { kind: 'hook_result' } as ContextMessage['origin'] }),
      msg('tool', '文件内容'),
      msg('assistant', '主色值 #FF6A00 三列九宫格'),
    ];
    const sources = promptSourcesFromHistory(history);
    expect(sources.promptId).toBe('m3');
    expect(sources.texts).toContain(`好的：${POINTS}`);
    expect(sources.texts).toContain('文件内容');
    expect(sources.texts).not.toContain('memory hint');
    expect(sources.texts).not.toContain('hook said this');
    expect(sources.texts).not.toContain('主色值 #FF6A00 三列九宫格');
  });

  it('does not take text from the image tool results, so a refusal cannot launder what it quotes', () => {
    const history = [
      msg('user', '做一张海报', { id: 'm1' }),
      msg('assistant', '', { toolCalls: [{ type: 'function', id: 'c1', name: 'ImageGenerate', arguments: '{}' }] }),
      msg('tool', 'Not sent: ... ("主色值 #FF6A00 渐变，三列九宫格布局")', { toolCallId: 'c1' }),
      msg('assistant', '', { toolCalls: [{ type: 'function', id: 'c2', name: 'Read', arguments: '{}' }] }),
      msg('tool', '文件内容', { toolCallId: 'c2' }),
    ];
    const sources = promptSourcesFromHistory(history);
    expect(sources.texts).toContain('文件内容');
    expect(sources.texts.join(' ')).not.toContain('FF6A00');
  });
});
