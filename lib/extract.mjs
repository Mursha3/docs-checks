// Finds the TypeScript and JavaScript code blocks in Markdown or MDX text.

const LANGS = new Map([
  ['ts', 'ts'], ['typescript', 'ts'], ['mts', 'ts'], ['cts', 'ts'],
  ['js', 'ts'], ['javascript', 'ts'], ['mjs', 'ts'],
  ['tsx', 'tsx'], ['jsx', 'tsx'],
]);

/** Removes `[!code ...]` markers and `1 2 3` gutters that some docs exporters leave in the code. */
function clean(lines) {
  let out = lines.map((l) => l.replace(/\s*\/\/\s*\[!code[^\]]*\].*$/, ''));
  if (out[0]?.trim() === '1' && out[1]?.trim() === '2') {
    let n = 1;
    out = out.filter((l) => (l.trim() === String(n) ? (n++, false) : true));
  }
  return out;
}

// One big export names each page in its own way: `Source: <url>`, `<!-- Source: <url> -->` or only a top heading.
const PAGE_LINK = /^(?:<!--\s*)?(?:Source|URL|url|source|@@PAGE):?\s+<?([^\s>]+?\.mdx?|https?:\/\/[^\s>]+?)>?\s*(?:-->)?\s*$/;
const PAGE_TITLE = /^#\s+(\S.*?)\s*$/;

/**
 * @param {string} text
 * @param {string} source name of the file or URL the text comes from
 * @returns {{page: string, line: number, ext: 'ts' | 'tsx', code: string, lang: string}[]}
 */
export function extractBlocks(text, source) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  const byLink = lines.filter((l) => PAGE_LINK.test(l)).length >= 3;
  let page = source;
  let open = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!open) {
      const start = line.match(byLink ? PAGE_LINK : PAGE_TITLE);
      if (start) page = byLink ? start[1] : `${source}, "${start[1].slice(0, 80)}"`;
      const fence = line.match(/^(\s*(?:>\s*)?)(`{3,}|~{3,})\s*([\w+-]*)(.*)$/);
      if (fence) open = { indent: fence[1], fence: fence[2], lang: fence[3].toLowerCase(), meta: fence[4], start: i + 2, buf: [] };
      continue;
    }
    const close = line.trim();
    if (close.startsWith(open.fence) && /^(`+|~+)$/.test(close)) {
      const ext = LANGS.get(open.lang);
      if (ext && open.buf.some((l) => l.trim())) {
        blocks.push({ page, line: open.start, ext, lang: open.lang, meta: open.meta.trim(), code: clean(open.buf).join('\n') });
      }
      open = null;
      continue;
    }
    open.buf.push(line.startsWith(open.indent) ? line.slice(open.indent.length) : line);
  }
  return blocks;
}

/** Package name of an import specifier, or null when it is a local path, an alias or a built-in. */
export function packageOf(spec) {
  if (/^(\.|\/|node:|https?:|@\/|~\/|#|virtual:|file:|jsr:|npm:|bun:|cloudflare:|deno:|astro:|\$)/.test(spec)) return null;
  const parts = spec.split('/');
  const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  return /^(@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/.test(name) ? name : null;
}

/** Counts in how many blocks every package is imported. */
export function countPackages(blocks) {
  const counts = new Map();
  for (const b of blocks) {
    const found = new Set();
    for (const m of b.code.matchAll(/(?:^|[\s;])(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"\n]+)['"]|(?:require|import)\(\s*['"]([^'"\n]+)['"]\s*\)/g)) {
      const name = packageOf(m[1] ?? m[2]);
      if (name) found.add(name);
    }
    for (const n of found) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  return new Map([...counts].sort((a, b) => b[1] - a[1]));
}
