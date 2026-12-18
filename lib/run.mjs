import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadDocs } from './load.mjs';
import { extractBlocks, countPackages } from './extract.mjs';
import { choosePackages, install } from './packages.mjs';
import { checkBlocks } from './check.mjs';

const OTHER_LANGUAGE = /\/(py|python|go|golang|ruby|rb|php|java|kotlin|swift|rust|dotnet|csharp|elixir)(\/|$)/i;
// Old code is shown on purpose on these pages.
const OLD_PAGES = /(migrat|changelog|change-log|upgrad|release-?notes|whats-new|breaking|deprecat|legacy|\/blog\/|\/\.mintlify\/)/i;
const OLD_BLOCK = /❌|\/\/\s*(?:bad|wrong|before|old|don't|deprecated|incorrect|avoid)\b|@ts-expect-error|@ts-ignore|@ts-nocheck/i;

export async function runCheck(input, { packages = [], workDir, log = () => {} } = {}) {
  const docs = await loadDocs(input, log);
  const all = docs.flatMap((d) => extractBlocks(d.text, d.source));
  log(`${docs.length} file(s), ${all.length} TypeScript or JavaScript examples`);
  if (!all.length) throw new Error('No TypeScript or JavaScript code blocks in these docs.');

  const chosen = await choosePackages(countPackages(all), [...docs.map((d) => d.source), ...all.map((b) => b.page)], packages);
  if (!chosen.focus.length) throw new Error('No npm package of this project found in the examples. Name it with --pkg.');
  log(`packages: ${chosen.focus.map((p) => `${p.name}@${p.version}`).join(', ')}`);

  const major = Math.max(...chosen.focus.map((p) => Number(p.version.split('.')[0])));
  const blocks = all.filter((b) => {
    const old = b.page.match(/\/v(\d+)(?:[./-]|$)/);
    return !OLD_PAGES.test(b.page) && !OTHER_LANGUAGE.test(b.page.replace(/^https?:\/\/[^/]+/, '')) && !OLD_BLOCK.test(`${b.meta}\n${b.code}`) && !(old && Number(old[1]) < major);
  });

  const dir = workDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'docs-checks-'));
  try {
    if (!fs.existsSync(path.join(dir, 'node_modules'))) {
      const extra = ['@types/node', '@types/react'].filter((n) => !chosen.context.some((c) => c.name === n)).map((name) => ({ name, version: 'latest' }));
      install(dir, chosen.focus, [...chosen.context, ...extra]);
    }
    const r = checkBlocks(blocks, { workDir: fs.realpathSync(dir).replace(/\\/g, '/'), packages: [...chosen.focus, ...chosen.context].map((p) => p.name), focus: chosen.focus.map((p) => p.name) });
    return {
      input, date: new Date().toISOString().slice(0, 10), single: docs.length === 1, packages: chosen.focus, notOnNpm: chosen.notOnNpm,
      total: all.length, checked: r.checked, skippedPages: all.length - blocks.length, syntax: r.syntax.length, findings: r.findings,
    };
  } finally {
    if (!workDir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
