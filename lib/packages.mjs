// Decides which npm packages the docs are about, and installs them without running their scripts.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { packageOf } from './extract.mjs';

// Packages that many docs import, but that are rarely the subject of the docs.
const COMMON = /^(react|react-dom|react-native|next|vue|svelte|nuxt|astro|express|hono|fastify|koa|vite|typescript|tsx|zod|dotenv|axios|node-fetch|ws|vitest|jest|playwright|openai|ai|langchain|tailwindcss|drizzle-orm|viem|wagmi|ethers|rxjs|lodash|uuid|expo|bun|crypto|fs|path|http|https|os|url|util|stream|events|child_process|buffer|process|@types\/.+|@ai-sdk\/.+|@langchain\/.+|@tanstack\/.+|@anthropic-ai\/.+|@modelcontextprotocol\/.+)$/;
const BUILTIN = /^(assert|buffer|child_process|cluster|crypto|dns|events|fs|http|http2|https|module|net|os|path|perf_hooks|process|querystring|readline|stream|timers|tls|tty|url|util|v8|vm|worker_threads|zlib|bun|server-only)$/;

/** The brand word of the docs address: `docs.upstash.com` gives `upstash`. */
function brandOf(pages) {
  const hosts = new Map();
  for (const p of pages) {
    if (!URL.canParse(p)) continue;
    const h = new URL(p).hostname;
    hosts.set(h, (hosts.get(h) ?? 0) + 1);
  }
  const host = [...hosts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!host || /(^|\.)github(usercontent)?\.com$/.test(host)) return '';
  const labels = host.split('.').filter((l) => !/^(www|docs|developer|developers|api|help|learn)$/.test(l));
  return (labels.length > 1 ? labels.at(-2) : labels[0])?.replace(/[^a-z0-9]/g, '') ?? '';
}

async function latest(name) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}/latest`, { signal: AbortSignal.timeout(20_000) });
      if (r.status === 404) return { name, missing: true };
      if (r.ok) {
        const j = await r.json();
        return { name, version: j.version, deprecated: j.deprecated || undefined };
      }
    } catch { /* try again */ }
  }
  return { name, failed: true };
}

export async function choosePackages(counts, pages, wanted, maxContext = 12) {
  const bad = wanted.find((n) => packageOf(n) !== n);
  if (bad) throw new Error(`Not an npm package name: ${bad}`);
  const names = [...counts.keys()].filter((n) => !BUILTIN.test(n));
  let focus = wanted.length ? wanted : [];
  if (!focus.length) {
    const brand = brandOf(pages);
    if (brand.length > 2) focus = names.filter((n) => n.replace(/[^a-z0-9]/g, '').includes(brand));
    if (!focus.length) {
      const first = names.find((n) => !COMMON.test(n));
      if (first) focus = first.startsWith('@') ? names.filter((n) => n.startsWith(`${first.split('/')[0]}/`)) : [first];
    }
    focus = focus.slice(0, 15);
  }
  const context = names.filter((n) => !focus.includes(n) && counts.get(n) > 1).slice(0, maxContext);
  const info = await Promise.all([...focus, ...context].map(latest));
  const failed = info.filter((i) => i.failed).map((i) => i.name);
  if (failed.length) throw new Error(`The npm registry did not answer for ${failed.join(', ')}.`);
  return {
    focus: info.filter((i) => focus.includes(i.name) && i.version),
    context: info.filter((i) => !focus.includes(i.name) && i.version),
    notOnNpm: info.filter((i) => focus.includes(i.name) && i.missing).map((i) => i.name),
  };
}

function npmInstall(workDir, dependencies) {
  fs.writeFileSync(path.join(workDir, 'package.json'), JSON.stringify({ name: 'docs-checks-work', private: true, type: 'module', dependencies }));
  const r = spawnSync('npm install --ignore-scripts --no-audit --no-fund --force --loglevel=error', {
    cwd: workDir, encoding: 'utf8', shell: true, timeout: 10 * 60_000, maxBuffer: 1 << 26,
  });
  if (r.status !== 0) throw new Error(`npm install failed: ${(r.stderr || r.error?.message || '').trim().split('\n').slice(0, 5).join(' ')}`);
}

export function install(workDir, focus, context) {
  fs.mkdirSync(workDir, { recursive: true });
  const dependencies = Object.fromEntries([...focus, ...context].map((p) => [p.name, p.version]));
  npmInstall(workDir, dependencies);
  // When a checked package brings its own copy of `zod` and the like, the examples must use that same version.
  // With two versions side by side, correct examples get type errors.
  let again = false;
  for (const c of context) {
    for (const f of focus) {
      const own = path.join(workDir, 'node_modules', f.name, 'node_modules', c.name, 'package.json');
      if (!fs.existsSync(own)) continue;
      dependencies[c.name] = JSON.parse(fs.readFileSync(own, 'utf8')).version;
      again = true;
      break;
    }
  }
  if (again) npmInstall(workDir, dependencies);
}
