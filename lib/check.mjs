// Type-checks extracted code blocks against the published packages they import.
// Nothing from the docs or from the packages is executed: the code is only read by the TypeScript compiler.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

// Errors that say "this call does not match the published package".
// Everything else (missing context, implicit any, strict null) is normal for a docs snippet, so it is not reported.
const KINDS = {
  2305: 'import', 2614: 'import', 2724: 'import', 2613: 'import', 1192: 'import',
  2339: 'member', 2551: 'member', 2576: 'member',
  2554: 'arguments', 2555: 'arguments', 2559: 'arguments', 2345: 'arguments', 2769: 'arguments',
  2353: 'property', 2561: 'property', 2322: 'property', 2741: 'property', 2739: 'property', 2740: 'property',
  2348: 'new', 2349: 'call', 2351: 'new', 7009: 'new',
};

export const KIND_TEXT = {
  import: 'Imports a name that the package does not export',
  member: 'Uses a method or field that does not exist',
  arguments: 'Calls a function with the wrong arguments',
  property: 'Passes an option that is unknown, missing or has the wrong type',
  new: 'Uses a class without `new`, or the other way round',
  call: 'Calls something that is not a function',
  path: 'Imports a path that the package does not have',
};

const isBare = (spec) => !/^(\.|\/|node:)/.test(spec);

export function checkBlocks(blocks, { workDir, packages, focus }) {
  const dir = path.join(workDir, 'blocks');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const options = {
    strict: true,
    noImplicitAny: false,
    useUnknownInCatchVariables: false,
    strictPropertyInitialization: false,
    allowUnreachableCode: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    moduleDetection: ts.ModuleDetectionKind.Force,
    allowImportingTsExtensions: true,
    esModuleInterop: true,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: fs.existsSync(path.join(workDir, 'node_modules/@types/node')) ? ['node'] : [],
    jsx: ts.JsxEmit.Preserve,
    skipLibCheck: true,
    noEmit: true,
  };

  const files = new Map();
  blocks.forEach((b, i) => {
    const file = path.join(dir, `b${String(i + 1).padStart(5, '0')}.${b.ext}`).replace(/\\/g, '/');
    files.set(file, { block: b, text: b.code + '\nexport {};\n', shift: 0 });
  });
  const probe = path.join(workDir, 'blocks', '_probe.ts').replace(/\\/g, '/');

  const host = ts.createCompilerHost(options);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);
  const cache = new Map();
  let probeText = '';
  const virtual = (f) => (f === probe ? probeText : files.get(f)?.text);
  host.getCurrentDirectory = () => workDir;
  host.fileExists = (f) => virtual(f) !== undefined || fileExists(f);
  host.readFile = (f) => virtual(f) ?? readFile(f);
  host.getSourceFile = (f, target, onError, force) => {
    const text = virtual(f);
    if (text !== undefined) return ts.createSourceFile(f, text, target, true);
    if (!cache.has(f)) cache.set(f, getSourceFile(f, target, onError, force));
    return cache.get(f);
  };

  // What the installed packages export, so that a snippet that leaves out an import can still be checked.
  const exportsOf = new Map();
  const membersOf = new Map();
  probeText = focus.map((p, i) => `import * as m${i} from ${JSON.stringify(p)};`).join('\n');
  let program = ts.createProgram([probe], options, host);
  let checker = program.getTypeChecker();
  for (const s of program.getSourceFile(probe)?.statements ?? []) {
    const sym = checker.getSymbolAtLocation(s.moduleSpecifier);
    if (!sym) continue;
    const pkg = s.moduleSpecifier.text;
    const members = new Set();
    for (const e of checker.getExportsOfModule(sym)) {
      const real = e.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(e) : e;
      if (real.flags & ts.SymbolFlags.Class) for (const m of checker.getDeclaredTypeOfSymbol(real).getProperties()) members.add(m.name);
      // A bare namespace (`Square` from `square`) holds types. In a snippet that name is often a browser global.
      if (e.name === 'default' || !(real.flags & ts.SymbolFlags.Value & ~ts.SymbolFlags.ValueModule)) continue;
      if (!exportsOf.has(e.name)) exportsOf.set(e.name, []);
      exportsOf.get(e.name).push(pkg);
    }
    membersOf.set(pkg, members);
  }

  // Blocks with a syntax error cannot be type-checked, and they would hide the errors of the other blocks.
  const syntax = [];
  for (const [file, f] of files) {
    const sf = ts.createSourceFile(file, f.text, ts.ScriptTarget.ES2022, true, f.block.ext === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    if (sf.parseDiagnostics?.length) {
      syntax.push({ block: f.block, message: ts.flattenDiagnosticMessageText(sf.parseDiagnostics[0].messageText, ' ') });
      files.delete(file);
    }
  }

  const names = [...files.keys()];
  const compile = (old) => ts.createProgram(names, options, host, old);
  program = compile();

  // A docs page often creates `client` in one block and uses it in the next one. Take the declaration from an
  // earlier block of the same page, and missing imports from the packages. Only whole, simple declarations are used.
  const declared = new Map();
  const pageImports = new Map();
  for (const [file, f] of files) {
    const sf = program.getSourceFile(file);
    if (!sf) continue;
    const imports = new Map();
    for (const st of sf.statements) {
      if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && isBare(st.moduleSpecifier.text)) {
        const c = st.importClause;
        if (!c) continue;
        const from = JSON.stringify(st.moduleSpecifier.text);
        if (c.name) imports.set(c.name.text, `import ${c.name.text} from ${from};`);
        if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) imports.set(c.namedBindings.name.text, `import * as ${c.namedBindings.name.text} from ${from};`);
        if (c.namedBindings && ts.isNamedImports(c.namedBindings)) {
          for (const el of c.namedBindings.elements) imports.set(el.name.text, `import { ${el.propertyName ? `${el.propertyName.text} as ` : ''}${el.name.text} } from ${from};`);
        }
      }
    }
    if (!pageImports.has(f.block.page)) pageImports.set(f.block.page, new Map());
    const onPage = pageImports.get(f.block.page);
    for (const [name, imp] of imports) onPage.set(name, (onPage.get(name) ?? new Set()).add(imp));
    for (const st of sf.statements) {
      if (!ts.isVariableStatement(st)) continue;
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer || !ts.isNewExpression(d.initializer)) continue;
        const cls = d.initializer.expression;
        if (!ts.isIdentifier(cls) || !imports.has(cls.text)) continue;
        const key = `${f.block.page}\u0000${d.name.text}`;
        if (!declared.has(key)) declared.set(key, []);
        declared.get(key).push({ line: f.block.line, cls: cls.text, imp: imports.get(cls.text) });
      }
    }
  }

  // A snippet without an import takes the one that another block of the page shows for this name. Without it, only a
  // name that carries the brand (`LoopsClient` from `loops`) is safe: two packages can export the same `Client`.
  const importFor = (name, page) => {
    const shown = pageImports.get(page)?.get(name);
    if (shown) return shown.size === 1 ? [...shown][0] : null;
    const all = exportsOf.get(name) ?? [];
    const brand = (p) => (p.startsWith('@') ? p.slice(1).split('/')[0] : p).replace(/-?(ai|sdk|js|io|dev|hq)$/, '').replace(/[^a-z0-9]/g, '');
    return all.length === 1 && /^[A-Z]/.test(name) && name.toLowerCase().includes(brand(all[0]))
      ? `import { ${name} } from ${JSON.stringify(all[0])};` : null;
  };

  const missing = (p) => {
    const found = [];
    for (const [file, f] of files) {
      const sf = p.getSourceFile(file);
      if (!sf) continue;
      for (const d of p.getSemanticDiagnostics(sf)) {
        if (![2304, 2552, 2503, 2686, 18004].includes(d.code)) continue;
        const name = sf.text.slice(d.start, d.start + d.length);
        if (/^[A-Za-z_$][\w$]*$/.test(name)) found.push([f, name]);
      }
    }
    return found;
  };
  for (let round = 0; round < 2; round++) {
    let changed = false;
    for (const [f, name] of missing(program)) {
      f.added ??= new Map();
      if (f.added.has(name)) continue;
      const earlier = (declared.get(`${f.block.page}\u0000${name}`) ?? []).filter((d) => d.line < f.block.line && f.block.line - d.line < 400);
      // Two different classes under one name on a page: no way to tell which one this block means.
      if (new Set(earlier.map((d) => d.imp)).size > 1) continue;
      const before = earlier.pop();
      let add = null;
      if (before) {
        const alias = `__${name}_${before.cls}`;
        const imp = before.imp.startsWith('import {')
          ? before.imp.replace(/\{ (?:(\w+) as )?(\w+) \}/, (_, a, b) => `{ ${a ?? b} as ${alias} }`)
          : before.imp.startsWith('import *') ? null : before.imp.replace(/^import \w+/, `import ${alias}`);
        add = imp ? `${imp} declare const ${name}: InstanceType<typeof ${alias}>; ` : null;
      } else {
        const imp = importFor(name, f.block.page);
        if (imp) add = `${imp} `;
      }
      if (!add) continue;
      f.added.set(name, add);
      f.text = add + f.text;
      f.shift += add.length;
      changed = true;
    }
    if (!changed) break;
    program = compile(program);
  }

  checker = program.getTypeChecker();
  // A package often re-exports its neighbours (`@scope/react` from `@scope/js`), so the whole scope counts.
  const esc = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const focusPath = focus.map((p) => (p.startsWith('@') ? `${esc(p.split('/')[0])}/[^/]+` : esc(p))).join('|');
  const focusRe = new RegExp(`/node_modules/(?:${focusPath})/`);
  // A package can add fields to `Window` or `Request`. Those types still belong to the platform.
  const fromFocus = (sym) => {
    const at = (sym?.declarations ?? []).map((d) => d.getSourceFile().fileName.replace(/\\/g, '/'));
    return at.some((f) => focusRe.test(f)) && !at.some((f) => /\/node_modules\/(typescript|@types\/(node|react))\//.test(f) || /\/lib\.[\w.]+\.d\.ts$/.test(f));
  };
  const typeFromFocus = (type, depth = 0) => {
    if (!type || depth > 3) return false;
    if (fromFocus(type.aliasSymbol) || fromFocus(type.symbol)) return true;
    if (type.types?.some((t) => typeFromFocus(t, depth + 1))) return true;
    try { return (checker.getTypeArguments(type) ?? []).some((t) => typeFromFocus(t, depth + 1)); } catch { return false; }
  };
  /** True when the code at this position talks to one of the checked packages, and not to the reader's own code. */
  const aboutFocus = (sf, start) => {
    let node = ts.getTokenAtPosition ? ts.getTokenAtPosition(sf, start) : null;
    for (let n = node, k = 0; n && k < 14; n = n.parent, k++) {
      if (ts.isPropertyAccessExpression(n) && typeFromFocus(checker.getTypeAtLocation(n.expression))) return true;
      if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
        const sig = checker.getResolvedSignature(n);
        if (sig?.declaration && focusRe.test(sig.declaration.getSourceFile().fileName.replace(/\\/g, '/'))) return true;
        const callee = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(n.expression) ? n.expression.name : n.expression);
        const real = callee && callee.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(callee) : callee;
        return fromFocus(real);
      }
      if (ts.isVariableDeclaration(n)) return !!n.type && typeFromFocus(checker.getTypeFromTypeNode(n.type));
      if (ts.isJsxOpeningLikeElement(n)) {
        const s = checker.getSymbolAtLocation(n.tagName);
        return fromFocus(s && s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
      }
      if (ts.isBlock(n) || ts.isSourceFile(n) || ts.isFunctionLike(n)) return false;
    }
    return false;
  };

  /** True when the call or object around this position leaves something out with `...`, an empty object or a comment. */
  const shortened = (sf, start) => {
    for (let n = ts.getTokenAtPosition(sf, start); n; n = n.parent) {
      if (ts.isCallExpression(n) || ts.isNewExpression(n) || ts.isJsxOpeningLikeElement(n) || ts.isVariableStatement(n)) {
        const text = n.getText(sf);
        return /\.\.\.\s*(?:\*\/|\n|$|['"`)}\]])|\/\*|\/\/\s*(?:\.\.\.|…|other|rest|your|add|more|etc|same)|…|\{\s*\}/i.test(text);
      }
      if (ts.isBlock(n)) return false;
    }
    return false;
  };

  const findings = [];
  const usesFocus = new RegExp(`['"](?:${focus.map(esc).join('|')})(?:/[^'"]*)?['"]`);
  let checked = 0;
  for (const [file, f] of files) {
    const sf = program.getSourceFile(file);
    if (!sf) continue;
    if (usesFocus.test(f.text)) checked++;
    const perBlock = new Set();
    const calls = new Set();
    for (const d of program.getSemanticDiagnostics(sf)) {
      if (d.start === undefined || d.start < f.shift) continue;
      const message = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      let kind = KINDS[d.code];
      if (d.code === 2307) {
        const spec = message.match(/module '([^']+)'/)?.[1];
        const owner = focus.find((p) => spec?.startsWith(p + '/'));
        // The package is installed, but this path is not one of its entry points.
        if (owner && fs.existsSync(path.join(workDir, 'node_modules', owner)) && !/\.(css|scss|json|svg|png|wasm)$/.test(spec)) kind = 'path';
      }
      if (!kind) continue;
      if (kind === 'import') {
        const spec = message.match(/^Module '"?([^'"]+)"?'|^'"?([^'"]+)"?' has no exported|^Module '"([^"]+)"'/);
        const target = (spec?.[1] ?? spec?.[2] ?? '').replace(/\\/g, '/');
        if (!focus.some((p) => target === p || target.startsWith(p + '/') || target.includes(`/node_modules/${p}/`))) continue;
      } else if (kind !== 'path' && !aboutFocus(sf, d.start)) continue;
      // `x | undefined` against `x` is a missing null check in a short example, not a wrong API.
      if (/'(?:[^']*\| )?undefined' is not assignable|'null' is not assignable|\| undefined' is not assignable to (?:parameter of )?type/.test(message)) continue;
      // `const role = 'user'` widens to string. Plain JavaScript readers never meet this, and the API is right.
      if (/Type 'string' is not assignable to type '(?:"|\w+(?: \||'))|Argument of type 'string' is not assignable to parameter of type '"/.test(message) && !/does not exist|missing/.test(message)) continue;
      // `create({ ... })` with the options left out on purpose.
      if ((kind === 'arguments' || kind === 'property') && shortened(sf, d.start)) continue;
      // The type is unknown because the snippet leaves out the code that sets it.
      if (/'never'|never\[\]|Unknown\w*'|Type 'unknown|'unknown\[\]'|<string, unknown>' is not|ImportMetaEnv|globalThis'|Property 'children' is missing|\bExample[A-Z]/.test(message)) continue;
      // The return type of a handler body is the reader's code.
      if (d.code === 2322 && /^Type '(?:<[^>]+>)?\(/.test(message)) continue;
      // Two versions of a schema library in one project give errors that say nothing about the docs.
      if (!focus.includes('zod') && /\bZod|\$Zod|StandardSchema/.test(message)) continue;
      // `vapi.on()` on a page that shows a server client first: the method is there, but in the other package.
      if (kind === 'member' && f.added?.size) {
        const name = message.match(/^Property '([^']+)'/)?.[1];
        const base = ts.getTokenAtPosition(sf, d.start).parent?.expression;
        if (base && ts.isIdentifier(base) && f.added.has(base.text) && [...membersOf].some(([, m]) => m.has(name))) continue;
      }
      // One call with one wrong shape can give an error for every option in it.
      if (kind === 'arguments' || kind === 'property') {
        let outer = null;
        for (let n = ts.getTokenAtPosition(sf, d.start); n && !ts.isBlock(n) && !ts.isSourceFile(n); n = n.parent) {
          if (ts.isCallExpression(n) || ts.isNewExpression(n) || ts.isJsxOpeningLikeElement(n)) outer = n;
        }
        if (outer && calls.has(outer.pos)) continue;
        if (outer) calls.add(outer.pos);
      }
      // A property of a union response (`result.data` without a status check) is a shortened example.
      if (kind === 'member' && (/on type '[^']*( \| |\.\.\.)/.test(message) || (message.match(/does not exist on type/g) ?? []).length > 1)) continue;
      const pos = sf.getLineAndCharacterOfPosition(d.start);
      const key = `${d.code}:${pos.line}`;
      if (perBlock.has(key)) continue;
      perBlock.add(key);
      const codeLine = f.block.code.split('\n')[pos.line] ?? '';
      findings.push({
        page: f.block.page,
        line: f.block.line + pos.line,
        kind,
        code: `TS${d.code}`,
        message: message.split('\n').map((l) => l.trim()).slice(0, 2).join(' ').replace(/import\("[^"]*"\)\./g, '').replace(/"[^"]*\/node_modules\/([^"]+)"/g, '"$1"').slice(0, 300),
        source: codeLine.trim().slice(0, 160),
      });
    }
  }
  return { findings, syntax, checked, total: blocks.length };
}
