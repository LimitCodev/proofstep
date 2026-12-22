// shared/envelope.ts - everything that happens in the browser (or in an action) before the engine sees a rule.
// Only erasable types: Node runs this file as is, and `tsc --strict` accepts it.
import type { Logic, Node, Unknown } from './contracts';

type Obj = Record<string, unknown>;
export interface RuleJson extends Obj { trigger: Node; components: Node[]; canOtherRuleTrigger?: boolean | null }
export type Parsed =
  | { ok: true; root: Obj; rules: RuleJson[]; shape: 'export' | 'api' | 'rule' }
  | { ok: false; code: 'NOT_JSON' | 'NOT_AN_AUTOMATION_EXPORT' };

/** Tested on the key without `_`, `-` or spaces. Hiding too much is harmless: the engine only compares these texts. */
const SECRET_WORD = String.raw`(?:token|secret|passw(?:or)?d|passphrase|credentials?|(?:api|private|access|secret|signing|encryption|shared|client|auth)[_-]?key)(?:[_-]?(?:value|hash))?`;
const SECRET_KEY = new RegExp(`(?:${SECRET_WORD}|authorization|url)s?$`, 'i');
const isSecretKey = (k: string): boolean => SECRET_KEY.test(k.replace(/[_\-\s]/g, ''));
const SAFE_HEADER = /^(content-type|accept|accept-language|user-agent)$/i;
/** Up to the first `}}`, like the engine: `{{now.format("{yyyy}")}}` has braces of its own. */
const SMART = /\{\{(?:(?!\{\{|\}\})[^])*\}\}/g;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);

export const isRule = (r: unknown): r is RuleJson => isObj(r) && isObj(r.trigger) && Array.isArray(r.components);

export function parseExport(text: string): Parsed {
  let root: unknown;
  try { root = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return { ok: false, code: 'NOT_JSON' }; }
  if (!isObj(root)) return { ok: false, code: 'NOT_AN_AUTOMATION_EXPORT' };
  // Two rules in one wrapper: we would check one and Jira, or a person, could read the other.
  if (['rules', 'rule', 'trigger'].filter((k) => k in root).length > 1) return { ok: false, code: 'NOT_AN_AUTOMATION_EXPORT' };
  if (Array.isArray(root.rules)) return { ok: true, root, rules: root.rules as RuleJson[], shape: 'export' }; // entries may be broken: check isRule
  if (isRule(root.rule)) return { ok: true, root, rules: [root.rule], shape: 'api' }; // { rule, connections }
  if (isRule(root)) return { ok: true, root, rules: [root], shape: 'rule' };
  return { ok: false, code: 'NOT_AN_AUTOMATION_EXPORT' };
}

/** Only what the engine needs. Names, authors, ids, scopes and tags stay in the browser. Never compare two rules through this alone: use `pair`. */
export const toLogic = (r: RuleJson): Logic => ({ trigger: r.trigger, components: r.components, canOtherRuleTrigger: r.canOtherRuleTrigger ?? null });
/** Puts edited rules back into whatever wrapper the user gave us. */
export const wrap = (p: Extract<Parsed, { ok: true }>, rules: RuleJson[]): unknown =>
  p.shape === 'export' ? { ...p.root, rules } : p.shape === 'api' ? { ...p.root, rule: rules[0] } : rules[0];
export const fromLogic = (r: RuleJson, l: Logic): RuleJson => ({ ...r, trigger: l.trigger, components: l.components });

// ---------- what toLogic drops ----------
/** Keys that do not change what a run does: identity, dates, who may see or edit the rule, labels. Same list as NEUTRAL in engine/src/ir.rs. */
const NEUTRAL = new Set(['id', 'idUuid', 'uuid', 'clientKey', 'name', 'description', 'state', 'created', 'updated', 'authorAccountId', 'authorKey', 'collaborators',
  'labels', 'tags', 'partitionId', 'checksum', 'currentVersionId', 'draftId', 'writeAccessType', 'readAccessType', 'editRestrictions', 'trigger', 'components']);
const UNORDERED = new Set(['projects', 'ruleScopeARIs']);
const canon = (v: unknown): string => Array.isArray(v) ? `[${v.map(canon).join()}]`
  : isObj(v) ? `{${Object.keys(v).filter((k) => v[k] != null).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join()}}` : JSON.stringify(v ?? null);
const readsRule = (r: RuleJson): boolean => (JSON.stringify([r.trigger, r.components]).match(SMART) ?? []).some((s) => s.includes('rule'));

/** Same scope, projects, actor, "allow rule trigger", error notice and any key we don't know? Call it on the WHOLE rules, before toLogic. */
export function sameEnvelope(a: RuleJson, b: RuleJson): { same: true } | { same: false; key: string } {
  let renamed = false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const list = (v: unknown) => UNORDERED.has(k) && Array.isArray(v) ? v.map(canon).sort().join() : canon(v);
    if (list(a[k]) === list(b[k])) continue;
    if (!NEUTRAL.has(k)) return { same: false, key: k };
    if (k !== 'trigger' && k !== 'components') renamed = true;
  }
  return renamed && (readsRule(a) || readsRule(b)) ? { same: false, key: 'name' } : { same: true }; // {{rule.name}} prints it
}

/** Nobody else reacts to edits made by a rule. Only true for the full list of rules of the site; no rules = nothing known. */
export const quietSite = (rules: RuleJson[]): boolean => rules.length > 0 && rules.every((r) => r.canOtherRuleTrigger === false || r.state === 'DISABLED');

// ---------- secrets ----------
/** Tokens inside free text. The first alternative eats smart values, so they always stay visible. */
const TOKEN = new RegExp([
  String.raw`(?<keep>\{\{[^{}]*\}\}|~hidden:\d+~)`,
  String.raw`(?<auth>\bauthorization\\*["']?\s*[:=]\s*\\*["']?)(?!\s*\\*["']?~hidden:\d+~(?:\{\{[^\r\n]*\}\})?(?:[\r\n]|$))[^\r\n]+`, // the whole line: schemes and quoted parts vary too much to pick from. Unless it is already one mark
  String.raw`(?<bearer>\b(?:Bearer|Basic)\s+)(?!~hidden:)(?:(?=\S*\d)[\w.~+/=-]{6,}|[\w.~+/=-]{16,}|[\w+/]{6,}={1,2})`,
  String.raw`(?<userinfo>\bhttps?:\/\/)(?!~hidden:)(?:\{\{[^{}]*\}\}|[^\s/?#"'<>{}])+(?=@)`,
  String.raw`(?<assign>(?:${SECRET_WORD}\\*["']?\s*[:=]\s*\\*["']?|\bkey=(?![A-Z][A-Z0-9_]*-\d+(?![\w-]))))(?!~hidden:)[^\s"'&<>{},;()]{3,}`,
  String.raw`\bAT(?:ATT|CTT|STT)[\w=.-]{8,}`,
  String.raw`\b(?:gh[pousr]_|github_pat_|glpat-|xox[abprs]-|xapp-|sk-|[rs]k_live_|npm_|AIza|AKIA)[\w-]{12,}`,
  String.raw`\beyJ[\w-]{10,}(?:\.[\w-]+)*`,
  String.raw`https:\/\/hooks\.slack\.com\/[^\s"'<>{}]+`,
].join('|'), 'gi');
const MARK = new RegExp(`~hidden:\\d+~(?:${SMART.source})*`, 'g');
export class Vault {
  #to = new Map<string, string>(); #back = new Map<string, string>();
  /** Rule text is untrusted: with a guessable mark, a URL that says `~hidden:1~` would equal the first real secret and look unchanged. */
  #nonce = Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) => String(n).padStart(10, '0')).join('');
  hide(s: string): string {
    if (this.#back.has(s)) return s; // already went through this vault
    const known = this.#to.get(s); if (known) return known;
    const m = `~hidden:${this.#nonce}${this.#to.size + 1}~${(s.match(SMART) ?? []).join('')}`; // smart values stay visible: they are data dependencies
    this.#to.set(s, m); this.#back.set(m, s); return m;
  }
  /** Tokens written inside a comment or a body: hides only the token. */
  hideTokens(s: string): string {
    return s.replace(TOKEN, (hit: string, ...rest: unknown[]) => {
      const g = rest[rest.length - 1] as { keep?: string; auth?: string; bearer?: string; userinfo?: string; assign?: string };
      if (g.keep) return hit;
      const lead = g.auth ?? g.bearer ?? g.userinfo ?? g.assign ?? '';
      return lead + this.hide(hit.slice(lead.length));
    });
  }
  mask<T>(v: T): T { return this.#walk(v, '', null, false) as T; }
  #walk(v: unknown, key: string, parent: Obj | null, inHeaders: boolean): unknown {
    if (typeof v === 'string') {
      const label = key === 'value' ? [parent?.name, parent?.key].find((x) => typeof x === 'string') as string | undefined : undefined;
      const header = inHeaders ? !SAFE_HEADER.test(label ?? key) && !(!!parent && 'value' in parent && ['id', 'name', 'key'].includes(key))
        : typeof parent?.name === 'string' && label !== undefined && 'id' in parent && !SAFE_HEADER.test(label);
      return v && (isSecretKey(key) || header) ? this.hide(v) : this.hideTokens(v);
    }
    if (Array.isArray(v)) return v.map((x) => this.#walk(x, key, parent, inHeaders || /headers$/i.test(key)));
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.#walk(x, k === 'value' && isSecretKey(key) ? key : k, v, inHeaders || /headers$/i.test(key))]));
    return v;
  }
  unmask<T>(v: T): T {
    const go = (x: unknown): unknown => typeof x === 'string' ? this.#back.get(x) ?? x.replace(MARK, (m) => this.#back.get(m) ?? this.#restore(m))
      : Array.isArray(x) ? x.map(go) : isObj(x) ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, go(y)])) : x;
    return go(v) as T;
  }
  /** A hidden token can be followed by a smart value that was never part of it. */
  #restore(m: string): string { const id = m.slice(0, m.indexOf('~', 1) + 1), t = this.#back.get(id); return t === undefined ? m : t + m.slice(id.length); }
  /** Hides every secret this vault knows, wherever it appears in a text about the rule. */
  scrub(s: string): string {
    const marks = new Map<string, string>();
    for (const [secret, mark] of this.#to) if (secret.length > 2) marks.set(secret, mark).set(JSON.stringify(secret).slice(1, -1), mark);
    if (!marks.size) return s;
    // Every place where a secret appears. Places that overlap become one, so no piece of the longer secret is left.
    const found: [number, number, string][] = [];
    for (const [secret, mark] of marks) {
      let last: [number, number, string] | undefined; // "aaa" is in "aaaa…" at every letter: one place that grows, not thousands
      for (let at = s.indexOf(secret); at >= 0; at = s.indexOf(secret, at + 1))
        if (last && at < last[1]) last[1] = at + secret.length; else found.push(last = [at, at + secret.length, mark]);
    }
    found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let out = '', end = 0;
    for (const [from, to, mark] of found) {
      if (from >= end) out += s.slice(end, from) + mark.replace(/^(~hidden:\d+~).*$/s, '$1'); // the rest of a mark may hold another secret
      end = Math.max(end, to);
    }
    return out + s.slice(end);
  }
  get size(): number { return this.#to.size; }
}

/**
 * The only way to prepare two versions of a rule for `verify`: whole rules in, one Vault for both sides, scope compared first.
 * If `stop` is set, that is the answer: do not call the engine.
 */
export function pair(before: RuleJson, after: RuleJson, vault = new Vault()): { before: Logic; after: Logic; vault: Vault; stop?: Unknown } {
  const out = { before: vault.mask(toLogic(before)), after: vault.mask(toLogic(after)), vault };
  const e = sameEnvelope(before, after);
  return e.same ? out : { ...out, stop: { verdict: 'unknown', reason: 'SCOPE_CHANGED', detail: `the rules do not share the same ${e.key}` } };
}

const enc = new TextEncoder();
export function batch<T>(items: T[], maxBytes = 400 * 1024): ({ items: T[] } | { tooLarge: T })[] {
  const out: ({ items: T[] } | { tooLarge: T })[] = []; let cur: T[] = [], size = 2;
  for (const it of items) {
    const n = enc.encode(JSON.stringify(it)).length + 1;
    if (n > maxBytes) { out.push({ tooLarge: it }); continue; }
    if (size + n > maxBytes) { out.push({ items: cur }); cur = []; size = 2; }
    cur.push(it); size += n;
  }
  if (cur.length) out.push({ items: cur });
  return out;
}
