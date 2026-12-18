// Runs the check for a "Free docs check" issue. The issue text is data: it is read from the event file, checked, and never passed to a shell.
import fs from 'node:fs';
import { runCheck } from '../../lib/run.mjs';
import { toMarkdown } from '../../lib/report.mjs';
import { packageOf } from '../../lib/extract.mjs';

const body = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).issue.body ?? '';
const field = (label) => {
  const text = body.split(/^### /m).find((s) => s.startsWith(label))?.slice(label.length).trim() ?? '';
  return text === '_No response_' ? '' : text.split(/\r?\n/)[0].trim();
};

const FOOTER = `
---
Run it yourself at any time: \`npx github:Mursha3/docs-checks <docs link>\`. If a line here is wrong, please say so in this issue and I will fix the check.

Short on time? I can fix every line of this report in one pull request, each example compiled against your current release: **$250, paid after you review it**. Say "yes" here. [Details](https://github.com/Mursha3/docs-checks#if-you-want-it-fixed)`;

let out;
try {
  const docs = field('Docs link');
  if (!URL.canParse(docs) || !docs.startsWith('https://') || docs.length > 300) throw new Error('The docs link must start with https://');
  const packages = field('npm package').split(/[\s,]+/).filter(Boolean).slice(0, 10);
  if (packages.some((p) => packageOf(p) !== p)) throw new Error('One of the npm package names is not valid.');
  const result = await runCheck(docs, { packages, log: (m) => console.log(m) });
  fs.writeFileSync('report.json', JSON.stringify(result, null, 2));
  out = toMarkdown(result, { limit: 20 });
  if (out.length > 55_000) out = toMarkdown(result, { limit: 8 });
  out += `\n${result.findings.length ? FOOTER : FOOTER.split('\n\nShort on time?')[0]}`;
} catch (e) {
  const reason = String(e.message).replace(/[`@<>[\]]/g, '').slice(0, 300);
  out = `The check could not finish: ${reason}\n\nEdit the issue text and open a new one, or write here what is different about your docs and I will look at it.`;
}
fs.writeFileSync('report.md', out.slice(0, 60_000));
