/**
 * Prompt fidelity for image generation: how much of a prompt the assistant
 * wrote itself instead of taking from what the user gave.
 *
 * The image model reads the user's own words best; an assistant that "helps"
 * by adding colour values, grids and type sizes narrows what the model can
 * do. Telling it not to in a skill or a tool description is advice it can
 * argue itself out of, so the tool measures the prompt instead: every run of
 * {@link FIDELITY_RUN_TOKENS} words (or CJK characters) that also appears in
 * the sources counts as taken; what is left over is added text.
 *
 * Sources are the user's messages, tool results (a file or page the user
 * pointed at; not the image tool's own), and the assistant's text from
 * earlier prompts (copy the user asked for before). The assistant's text in
 * the current prompt is not a source: writing a spec out loud first must not
 * make it count as the user's. A slash-invoked skill contributes only the
 * arguments the user typed, not the skill's own text.
 */

import type { ContextMessage } from '../../../agent/context/types';
import { isRealUserPrompt, isUserAuthoredMessage } from '../../../agent/context/identity';

const IMAGE_TOOL_NAME = 'ImageGenerate';

/** Length of the runs a prompt must share with the sources to count as taken. */
export const FIDELITY_RUN_TOKENS = 4;
/** Added text up to this many characters always passes: a fixed typo, a word joining the user's text. */
export const FIDELITY_ALLOWED_CHARS = 6;
/** Added text up to this share of the prompt passes. */
export const FIDELITY_ALLOWED_SHARE = 0.15;

export interface PromptSources {
  /** Texts the prompt may be taken from. */
  readonly texts: readonly string[];
  /** Id of the user prompt being answered; undefined when unknown. */
  readonly promptId?: string | undefined;
}

export interface PromptFidelity {
  /** Characters of the prompt not found in the sources (letters, digits, CJK; no spaces or punctuation). */
  readonly addedChars: number;
  readonly totalChars: number;
  /** The added stretches of the prompt, as written, in order. */
  readonly added: readonly string[];
  /** True when the added text is more than the allowance. */
  readonly tooMuchAdded: boolean;
}

interface Token {
  readonly key: string;
  readonly start: number;
  readonly end: number;
}

// One CJK character, or a run of other letters and digits (a run stops at a
// CJK character, so "120Hz高刷屏" is "120hz" then 高, 刷, 屏).
const TOKEN_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{N}\p{M}])+/gu;

/** Tokens of the text, with their place in it; matching ignores case, width and punctuation. */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(TOKEN_RE)) {
    const start = match.index;
    tokens.push({ key: match[0].normalize('NFKC').toLowerCase(), start, end: start + match[0].length });
  }
  return tokens;
}

/**
 * The text of a user-role message that the user wrote or chose: their
 * prompts, the arguments of a slash-invoked skill (not the skill's text), a
 * scheduled prompt, and the compaction summary that stands in for earlier
 * messages. Nothing from reminders, hook output, notifications or
 * model-invoked skills.
 */
function userSourceTexts(message: ContextMessage): string[] {
  const origin = message.origin;
  if (origin?.kind === 'skill_activation') {
    const args = isRealUserPrompt(message) ? origin.skillArgs?.trim() : undefined;
    return args === undefined || args.length === 0 ? [] : [args];
  }
  const usable =
    isUserAuthoredMessage(message) ||
    isRealUserPrompt(message) ||
    origin?.kind === 'cron_job' ||
    origin?.kind === 'compaction_summary';
  return usable ? textsOf(message) : [];
}

function textsOf(message: ContextMessage): string[] {
  const texts: string[] = [];
  for (const part of message.content) {
    if (part.type === 'text' && part.text.length > 0) texts.push(part.text);
  }
  return texts;
}

/** The texts a prompt may be taken from, out of the conversation as it stands. */
export function promptSourcesFromHistory(history: readonly ContextMessage[]): PromptSources {
  let current = -1;
  for (let i = history.length - 1; i >= 0; i--) {
    const message = history[i];
    if (message !== undefined && isRealUserPrompt(message)) {
      current = i;
      break;
    }
  }
  // The image tool's own results are not sources: a refusal quotes the text
  // the assistant added, which must not count as the user's on the next try.
  const ownCalls = new Set<string>();
  for (const message of history) {
    for (const call of message.toolCalls ?? []) if (call.name === IMAGE_TOOL_NAME) ownCalls.add(call.id);
  }
  const texts: string[] = [];
  history.forEach((message, index) => {
    if (message.role === 'assistant') {
      if (index < current) texts.push(...textsOf(message));
    } else if (message.role === 'tool') {
      if (message.toolCallId === undefined || !ownCalls.has(message.toolCallId)) texts.push(...textsOf(message));
    } else {
      texts.push(...userSourceTexts(message));
    }
  });
  return { texts, promptId: current >= 0 ? history[current]?.id : undefined };
}

/** How much of the prompt is not taken from the sources. */
export function measurePromptFidelity(prompt: string, sources: readonly string[]): PromptFidelity {
  const tokens = tokenize(prompt);
  const totalChars = tokens.reduce((sum, token) => sum + token.key.length, 0);
  if (tokens.length === 0) return { addedChars: 0, totalChars: 0, added: [], tooMuchAdded: false };

  // Runs of the prompt, keyed by their tokens; a short prompt is one run.
  const run = Math.min(FIDELITY_RUN_TOKENS, tokens.length);
  const wanted = new Map<string, number[]>();
  const firstKeys = new Set<string>();
  for (let i = 0; i + run <= tokens.length; i++) {
    const key = tokens
      .slice(i, i + run)
      .map((token) => token.key)
      .join('\u0001');
    const starts = wanted.get(key);
    if (starts === undefined) wanted.set(key, [i]);
    else starts.push(i);
    firstKeys.add(tokens[i]!.key);
  }

  // Walk the sources once; only runs that start with a wanted token are built.
  const covered: boolean[] = Array.from({ length: tokens.length }, () => false);
  for (const text of sources) {
    if (wanted.size === 0) break;
    const keys = tokenize(text).map((token) => token.key);
    for (let i = 0; i + run <= keys.length; i++) {
      if (!firstKeys.has(keys[i]!)) continue;
      const key = keys.slice(i, i + run).join('\u0001');
      const starts = wanted.get(key);
      if (starts === undefined) continue;
      for (const start of starts) for (let j = start; j < start + run; j++) covered[j] = true;
      wanted.delete(key);
    }
  }

  const added: string[] = [];
  let addedChars = 0;
  let stretchStart: number | undefined;
  let stretchEnd = 0;
  const close = (): void => {
    if (stretchStart !== undefined) added.push(prompt.slice(stretchStart, stretchEnd));
    stretchStart = undefined;
  };
  tokens.forEach((token, index) => {
    if (covered[index] === true) {
      close();
      return;
    }
    addedChars += token.key.length;
    stretchStart ??= token.start;
    stretchEnd = token.end;
  });
  close();

  const allowance = Math.max(FIDELITY_ALLOWED_CHARS, Math.floor(totalChars * FIDELITY_ALLOWED_SHARE));
  return { addedChars, totalChars, added, tooMuchAdded: addedChars > allowance };
}

/** Shorten a stretch for the refusal message. */
function clip(text: string, max = 40): string {
  const flat = text.replaceAll(/\s+/gu, ' ').trim();
  const chars = Array.from(flat);
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : flat;
}

/** What the model is told when its prompt adds too much of its own. */
export function promptRewriteRefusal(fidelity: PromptFidelity): string {
  const examples = fidelity.added
    .map((stretch) => clip(stretch))
    .filter((stretch) => stretch.length > 0)
    .slice(0, 6)
    .map((stretch) => `"${stretch}"`)
    .join(', ');
  return (
    `Not sent: about ${String(fidelity.addedChars)} of the prompt's ${String(fidelity.totalChars)} characters ` +
    `are not from the user or anything they pointed you to (${examples}). ` +
    'The image model decides style, layout, colours, type and composition itself and does that best from the ' +
    "user's own words. Call again with the user's wording as written: quote the text they gave or pointed to " +
    'exactly (do not shorten it either), and put size or aspect-ratio needs in `size`. A reference image the ' +
    'user sent goes in `imagePaths` with mode=edit rather than being described in words. ' +
    'Only if the user explicitly asked you to write, improve or translate the prompt, call again with ' +
    '`rewriteRequested: true`.'
  );
}
