import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractBlocks, packageOf, countPackages } from '../lib/extract.mjs';
import { runCheck } from '../lib/run.mjs';
import { toMarkdown } from '../lib/report.mjs';

test('finds blocks, pages and packages', () => {
  const text = ['# One', '```ts', "import { a } from '@x/y/z';", '```', '# Two', '- step', '  ```js', '  // # not a title', "  const b = require('b');", '  ```', '```py', 'import c', '```'].join('\n');
  const blocks = extractBlocks(text, 'f.md');
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks.map((b) => [b.page, b.line]), [['f.md, "One"', 3], ['f.md, "Two"', 8]]);
  assert.equal(blocks[1].code, "// # not a title\nconst b = require('b');");
  assert.deepEqual([...countPackages(blocks)], [['@x/y', 1], ['b', 1]]);
});

test('takes the page from a Source line when the export has them', () => {
  const page = (n) => `# T${n}\nSource: https://x.dev/p${n}\n\`\`\`ts\na\n\`\`\`\n`;
  assert.deepEqual(extractBlocks(page(1) + page(2) + page(3), 's').map((b) => b.page), ['https://x.dev/p1', 'https://x.dev/p2', 'https://x.dev/p3']);
});

test('accepts only npm names', () => {
  assert.equal(packageOf('@scope/name/sub'), '@scope/name');
  for (const bad of ['./a', '@/lib', 'node:fs', 'a b', 'x;rm -rf', 'git+https://h/x', '$lib/x']) assert.equal(packageOf(bad), null, bad);
});

test('reports real mismatches only, against the live npm package', { timeout: 240_000 }, async () => {
  const r = await runCheck(new URL('sample.md', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), { packages: ['zod'] });
  assert.deepEqual(r.findings.map((f) => [f.kind, f.source]), [['member', 'z.string().emial();'], ['import', "import { objekt } from 'zod';"]]);
  const md = toMarkdown({ ...r, findings: [{ ...r.findings[0], page: 'a @someone <img>', source: 'x ``` @someone' }] });
  assert.match(md, /`a @someone <img>`, line \d+ of the export: `x ''' @someone`/);
});
