// shared/vault.ts - swaps every secret of a rule for a mark, and puts it back later. The secrets never leave this object.
import { isObj, type Obj } from './envelope';
import { isSecretKey, MARK, readable, SAFE_HEADER, secretSpans, SMART } from './tokens';

export class Vault {
  #to = new Map<string, string>(); #back = new Map<string, string>(); #whole = new Map<string, string>();
  /** Rule text is untrusted: with a guessable mark, a URL that says `~hidden:1~` would equal the first real secret and look unchanged. */
  #nonce = Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) => String(n).padStart(10, '0')).join('');
  hide(s: string): string {
    if (this.#back.has(s) || this.#whole.has(s)) return s; // exactly a mark this vault gave. Anything that only looks like one is hidden
    const known = this.#to.get(s); if (known) return known;
    const id = `~hidden:${this.#nonce}${this.#to.size + 1}~`, m = id + (s.match(SMART) ?? []).map(readable).join(''); // smart values stay visible: they are data dependencies
    this.#to.set(s, m); this.#back.set(m, s); this.#whole.set(id, m); return m;
  }
  /** Tokens written inside a comment or a body: hides only the token, or the whole smart value that holds a part of it. */
  hideTokens(s: string): string {
    let out = '', end = 0;
    for (const [from, to] of secretSpans(s)) { out += s.slice(end, from) + this.hide(s.slice(from, to)); end = to; }
    return out + s.slice(end);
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
    const go = (x: unknown): unknown => typeof x === 'string' ? this.#restore(x)
      : Array.isArray(x) ? x.map(go) : isObj(x) ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, go(y)])) : x;
    return go(v) as T;
  }
  /** A mark goes back with its own smart values. The ones after it were never part of the secret. */
  #restore(s: string): string {
    let out = '', end = 0;
    for (const { 0: id, index } of s.matchAll(MARK)) {
      const m = this.#whole.get(id);
      if (m && index >= end && s.startsWith(m, index)) { out += s.slice(end, index) + this.#back.get(m); end = index + m.length; }
    }
    return out + s.slice(end);
  }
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
