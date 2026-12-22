// shared/tokens.ts - which texts are secrets, and what may stay visible of them.
/** Tested on the key without `_`, `-` or spaces. Hiding too much is harmless: the engine only compares these texts. */
const SECRET_WORD = String.raw`(?:token|secret|passw(?:or)?d|passphrase|credentials?|(?:api|private|access|secret|signing|encryption|shared|client|auth)[_-]?key)(?:[_-]?(?:value|hash))?`;
const SECRET_KEY = new RegExp(`(?:${SECRET_WORD}|authorization|url)s?$`, 'i');
export const isSecretKey = (k: string): boolean => SECRET_KEY.test(k.replace(/[_\-\s]/g, ''));
export const SAFE_HEADER = /^(content-type|accept|accept-language|user-agent)$/i;
/** From `{{` to the first `}}` or the end, like template() in engine/src/exec.rs. What only one of the two sees could give a false `proven`. */
export const SMART = /\{\{[^]*?(?:\}\}|$)/g;

/**
 * Tokens inside free text, after an optional `lead` that stays. Each pattern reads the whole text by itself, so none can eat the start of another.
 * They do not decide if a value is already hidden: hide() does, by looking it up. `~hidden:` has its own patterns because anyone can write it.
 */
const TOKENS = [
  String.raw`(?<lead>\bauthorization\\*["']?\s*[:=]\s*[\\"']*)\S[^\r\n]*`, // the whole line: schemes and quoted parts vary too much to pick from
  String.raw`(?<lead>\b(?:Bearer|Basic)\s+)(?:(?=\S*\d)[\w.~+/=-]{6,}|[\w.~+/=-]{16,}|[\w+/]{6,}={1,2})`,
  String.raw`(?<lead>\b(?:Bearer|Basic)\s+)~hidden:[\w.~+/=-]*`,
  String.raw`(?<lead>\bhttps?:\/\/)(?:\{\{[^{}]*\}\}|[^\s/?#"'<>{}])+(?=@)`,
  String.raw`(?<lead>(?:${SECRET_WORD}\\*["']?\s*[:=]\s*|\bkey=(?![A-Z][A-Z0-9_]*-\d+(?![\w-])))[\\"']*)(?!~hidden:|\\)[^\s"'&<>{},;()]{2,}`,
  // A quoted value may hold spaces and signs: everything up to the same quote. The limit keeps it linear.
  String.raw`(?<lead>${SECRET_WORD}\\*["']?\s*[:=]\s*(?<esc>\\*)(?<quote>["']))(?!~hidden:)[^\r\n]{2,300}?(?=\k<esc>\k<quote>)`,
  String.raw`(?<lead>(?:${SECRET_WORD}\\*["']?\s*[:=]\s*|\bkey=)[\\"']*)~hidden:[^\s"'&<>{},;()]*`,
  String.raw`\bAT(?:ATT|CTT|STT)[\w=.-]{8,}`,
  String.raw`\b(?:gh[pousr]_|github_pat_|glpat-|xox[abprs]-|xapp-|sk-|[rs]k_live_|npm_|AIza|AKIA)[\w-]{12,}`,
  String.raw`\beyJ(?:[\w-]{10,}(?:\.[\w-]+)*|[\w-]{1,9}\.[\w-]+\.[\w-]*)`,
  String.raw`https:\/\/hooks\.slack\.com\/[^\s"'<>{}]+`,
].map((p) => new RegExp(p, 'gi'));
/**
 * What the engine needs from a smart value that was hidden: its path, and any word that makes it change between runs.
 * Arguments can hold a secret, so they stay out. So does the path when it looks like a token or the smart value is not a plain one.
 */
export const readable = (smart: string): string => {
  const path = /^\{\{[#^/ ]*[\w.-]* */.exec(smart)![0], shown = /^\{\{[^{}]*\}\}$/.test(smart) && !TOKENS.some((t) => path.search(t) >= 0) ? path : '{{';
  const rest = smart.slice(shown.length).replace(/\}\}$/, '');
  return `${shown}${rest && `("…${(rest.match(/\{\{|now|random|uuid/gi) ?? []).join(' ')}")`}}}`;
};
export const MARK = /~hidden:\d+~/g;

/** The parts of a text to hide, in order and never overlapping: each token, or the whole smart value that holds a part of it. */
export function secretSpans(s: string): [number, number][] {
  const smart = [...s.matchAll(SMART)].map((m) => [m.index, m.index + m[0].length] as const), spans: [number, number][] = [];
  const found = TOKENS.flatMap((t) => [...s.matchAll(t)].map((m) => [m.index + (m.groups?.lead ?? '').length, m.index + m[0].length] as const)).sort((a, b) => a[0] - b[0]);
  let i = 0;
  for (let [from, to] of found) {
    while (i < smart.length && smart[i]![1] <= from) i++;
    for (let j = i; j < smart.length && smart[j]![0] < to; j++) { from = Math.min(from, smart[j]![0]); to = Math.max(to, smart[j]![1]); }
    const last = spans[spans.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to); else spans.push([from, to]);
  }
  return spans;
}
