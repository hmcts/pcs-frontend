import { FilterXSS } from 'xss';

export const EMOJI_PATTERN = /\p{Emoji_Presentation}|\p{Extended_Pictographic}|\u200D|\uFE0F/u;

const STRIP_HTML_OPTIONS = {
  whiteList: {},
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script'],
  // Preserve stray '<' / '>' (e.g. "1 bed < 2 beds") instead of escaping them to &lt;/&gt;.
  escapeHtml: (str: string) => str,
};

const htmlStripFilter = new FilterXSS(STRIP_HTML_OPTIONS);

// Only run xss when input looks like HTML. Single-quantifier regex with disjoint
// character classes => strictly linear, no ReDoS risk for CodeQL to flag.
const HTML_LIKE_PATTERN = /<[\s/]*[A-Za-z!]/;

export function looksLikeHtml(text: string): boolean {
  return HTML_LIKE_PATTERN.test(text);
}

/**
 * Invisible formatting characters (Unicode category Cf), such as U+200B and U+200D, which show nothing on the page.
 * Some are part of how a name is spelled in some scripts, such as the zero-width non-joiner in Persian, so they are
 * only left out when deciding whether an answer is blank.
 */
const INVISIBLE_CHARACTERS = /\p{Cf}/gu;

/** Characters that never change how text reads: the zero-width space, word joiner and byte order mark. */
const MEANINGLESS_CHARACTERS = /[\u200B\u2060\uFEFF]/g;

export function withoutInvisibleCharacters(text: string): string {
  return text.replace(INVISIBLE_CHARACTERS, '');
}

export function withoutMeaninglessCharacters(text: string): string {
  return text.replace(MEANINGLESS_CHARACTERS, '');
}

export function stripHtmlTags(text: string): string {
  if (!looksLikeHtml(text)) {
    return text;
  }
  return htmlStripFilter.process(text);
}

export const noEmojiValidator =
  (errorKey: string) =>
  (value: unknown): boolean | string => {
    if (typeof value !== 'string' || !value.trim()) {
      return true;
    }
    return !EMOJI_PATTERN.test(value) || errorKey;
  };
