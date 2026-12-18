// Reads docs from a URL, a file or a folder.
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_PAGES = 200;
const UA = 'docs-checks (+https://github.com/Mursha3/docs-checks)';

async function get(url) {
  let res;
  try {
    res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/markdown, text/plain, */*' }, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    return { error: e.cause?.code ?? e.message };
  }
  if (!res.ok) return { error: `HTTP ${res.status}` };
  const chunks = [];
  let size = 0;
  for await (const c of res.body) {
    size += c.length;
    if (size > MAX_BYTES) return { error: 'larger than 30 MB' };
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (/^\s*(<!doctype|<html)/i.test(text)) return { error: 'the server sent an HTML page' };
  return { text };
}

const isText = (p) => /\.(txt|md|mdx|markdown)$/i.test(p);

async function fromUrl(input, log) {
  const url = new URL(input);
  if (url.protocol !== 'https:') throw new Error('Only https:// links are supported.');
  if (/^[\d.]+$|^\[|^localhost$|\.(local|internal|localhost)$/i.test(url.hostname)) throw new Error('Give a public docs address.');
  url.hash = '';
  if (isText(url.pathname) && !/\/llms\.txt$/.test(url.pathname)) {
    const r = await get(url.href);
    if (r.error) throw new Error(`Could not read ${url.href}: ${r.error}`);
    return [{ source: url.href, text: r.text }];
  }

  // `https://x.dev/docs/intro` can keep its export at /docs/intro, /docs or /.
  const parts = url.pathname.replace(/\/llms\.txt$/, '').split('/').filter(Boolean);
  const bases = [];
  for (let i = parts.length; i >= 0; i--) bases.push(`${url.origin}/${parts.slice(0, i).join('/')}`.replace(/\/$/, ''));
  if (!parts.includes('docs')) bases.push(`${url.origin}/docs`);
  for (const b of bases) {
    const r = await get(`${b}/llms-full.txt`);
    log(`${b}/llms-full.txt: ${r.error ?? 'found'}`);
    if (r.text?.includes('```')) return [{ source: `${b}/llms-full.txt`, text: r.text }];
  }
  for (const b of bases) {
    const r = await get(`${b}/llms.txt`);
    log(`${b}/llms.txt: ${r.error ?? 'found'}`);
    if (!r.text) continue;
    const links = [...new Set([...r.text.matchAll(/\]\((\S+?)\)/g)].map((m) => { try { return new URL(m[1], `${b}/`).href; } catch { return null; } }))]
      .filter((l) => l && new URL(l).hostname === url.hostname && isText(new URL(l).pathname) && !/\/llms(-full)?\.txt$/.test(l));
    const pages = [];
    const queue = links.slice(0, MAX_PAGES);
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let l = queue.shift(); l; l = queue.shift()) {
        const p = await get(l);
        if (p.text) pages.push({ source: l, text: p.text });
      }
    }));
    if (pages.length) {
      if (links.length > MAX_PAGES) log(`llms.txt lists ${links.length} pages, reading the first ${MAX_PAGES}`);
      return pages.sort((a, c) => a.source.localeCompare(c.source));
    }
  }
  throw new Error(`No llms-full.txt or llms.txt with Markdown pages at ${url.origin}. Give a direct link to a .txt or .md file.`);
}

function fromDisk(input) {
  const root = path.resolve(input);
  if (fs.statSync(root).isFile()) return [{ source: path.basename(root), text: fs.readFileSync(root, 'utf8') }];
  const pages = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && isText(e.name)) pages.push({ source: path.relative(root, full).replace(/\\/g, '/'), text: fs.readFileSync(full, 'utf8') });
    }
  };
  walk(root);
  if (!pages.length) throw new Error(`No Markdown files in ${root}.`);
  return pages;
}

export async function loadDocs(input, log = () => {}) {
  return /^[a-z]+:\/\//i.test(input) ? fromUrl(input, log) : fromDisk(input);
}
