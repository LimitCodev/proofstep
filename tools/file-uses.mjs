// Reads one source file and lists the project files it uses, as [file, name] pairs. For tools/call-map.mjs.
import { existsSync, statSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import ts from 'typescript';

const isFile = (root, f) => existsSync(join(root, f)) && statSync(join(root, f)).isFile();
const ENDINGS = ['', '.ts', '.tsx', '.js', '/index.ts', '/index.tsx'];

/** TypeScript: imports, re-exports, import() and require() of relative paths. Types count like any other name. */
export function scriptUses(root, file, text) {
  const out = [];
  const add = (spec, names) => {
    if (!spec || !ts.isStringLiteralLike(spec) || !spec.text.startsWith('.')) return; // a package
    const path = posix.join(dirname(file), spec.text.replace(/\?.*$/, ''));
    const target = ENDINGS.map((e) => path + e).find((f) => isFile(root, f));
    if (!target) throw new Error(`${file}: cannot find ${spec.text}`);
    for (const name of names.length ? names : ['(whole file)']) out.push([target, name]);
  };
  const listed = (n) => (n && 'elements' in n ? n.elements.map((e) => (e.propertyName ?? e.name).text) : n ? ['(everything)'] : []);
  const visit = (n) => {
    if (ts.isImportDeclaration(n)) add(n.moduleSpecifier, [...(n.importClause?.name ? ['(default)'] : []), ...listed(n.importClause?.namedBindings)]);
    else if (ts.isExportDeclaration(n)) add(n.moduleSpecifier, n.exportClause ? listed(n.exportClause) : ['(everything)']);
    else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || n.expression.getText() === 'require')) add(n.arguments[0], ['(loaded when needed)']);
    ts.forEachChild(n, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return out;
}

/** Reads the path that starts at `tokens[0]`: a::b, a::{b, c::d}, a::*. Returns every full path in it. */
function rustPaths(tokens, prefix) {
  const path = [...prefix];
  while (tokens.length) {
    const t = tokens.shift();
    if (t === '{') {
      const all = [];
      while (tokens.length && tokens[0] !== '}') { all.push(...rustPaths(tokens, path)); if (tokens[0] === ',') tokens.shift(); }
      tokens.shift();
      return all;
    }
    if (t !== 'self') path.push(t);
    if (tokens[0] !== '::') break;
    tokens.shift();
  }
  if (tokens[0] === 'as') tokens.splice(0, 2);
  return [path];
}

/** Rust: every path that starts at the crate, in a `use` or in the code, and `use super::` at the top of a file. */
export function rustUses(root, file, text) {
  const src = 'engine/src', own = file.slice(src.length + 1).replace(/(\/mod)?\.rs$/, '').split('/'), out = [];
  const code = text.replace(/\/\/.*$/gm, '');
  for (const m of code.matchAll(/\b(?:crate|engine)::|(?<=^(?:pub(?:\(\w+\))? )?use )super::/gm)) {
    const rest = code.slice(m.index + m[0].length, m.index + 2000).match(/::|[\w*]+|\S/g);
    for (const path of rustPaths(rest, m[0] === 'super::' ? own.slice(0, -1) : [])) {
      let depth = path.length, target;
      for (; depth > 0 && !target; depth--) target = [`${src}/${path.slice(0, depth).join('/')}.rs`, `${src}/${path.slice(0, depth).join('/')}/mod.rs`].find((f) => isFile(root, f));
      const name = target ? path.slice(depth + 1).join('::') : path.join('::');
      out.push([target ?? `${src}/lib.rs`, name === '*' ? '(everything)' : name || '(the module)']);
    }
  }
  return out;
}
