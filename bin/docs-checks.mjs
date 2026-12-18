#!/usr/bin/env node
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { runCheck } from '../lib/run.mjs';
import { toMarkdown } from '../lib/report.mjs';

const HELP = `Type-checks the code examples in developer docs against the latest published npm packages.

Usage:
  npx github:Mursha3/docs-checks <docs URL, file or folder> [options]

Options:
  --pkg <name>    npm package to check against (repeat for more). Default: found in the examples
  --json <file>   write the full result as JSON
  --md <file>     write the report to a file
  --work <dir>    keep the installed packages in this folder and use them again
  --fail          exit with code 1 when something does not match
  --help
`;

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      pkg: { type: 'string', multiple: true, default: [] }, json: { type: 'string' }, md: { type: 'string' },
      work: { type: 'string' }, fail: { type: 'boolean' }, help: { type: 'boolean' },
    },
  });
  if (values.help || positionals.length !== 1) {
    console.log(HELP);
    process.exit(values.help ? 0 : 2);
  }
  const result = await runCheck(positionals[0], { packages: values.pkg, workDir: values.work, log: (m) => console.error(`- ${m}`) });
  const md = toMarkdown(result);
  if (values.json) fs.writeFileSync(values.json, JSON.stringify(result, null, 2));
  if (values.md) fs.writeFileSync(values.md, md);
  else console.log(md);
  if (values.fail && result.findings.length) process.exitCode = 1;
} catch (e) {
  console.error(`docs-checks: ${e.message}`);
  process.exitCode = 2;
}
