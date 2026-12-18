import { KIND_TEXT } from './check.mjs';

const code = (s) => { const t = s.replace(/[\r\n]+/g, ' ').replace(/`/g, "'"); return t ? `\`${t}\`` : ''; };

// The report can go into a public comment, so text from the docs must not turn into mentions, links or HTML.
const place = (s) => (/^https:\/\/[\w.-]+\/[\w./~%#?=&+@-]*$/.test(s) ? s : code(s));

/** Puts together the findings that have the same cause, so that one wrong name on 20 pages is one row. */
export function group(findings) {
  const groups = new Map();
  for (const f of findings) {
    const key = `${f.code}\u0000${f.message}`;
    if (!groups.has(key)) groups.set(key, { kind: f.kind, code: f.code, message: f.message, places: [] });
    groups.get(key).places.push({ page: f.page, line: f.line, source: f.source });
  }
  return [...groups.values()].sort((a, b) => b.places.length - a.places.length);
}

export function toMarkdown(r, { limit = 25 } = {}) {
  const out = [];
  const groups = group(r.findings);
  const pages = new Set(r.findings.map((f) => f.page)).size;
  out.push(`## Docs check: ${place(r.input)}`, '');
  out.push(groups.length
    ? `**${r.findings.length} ${r.findings.length === 1 ? 'line' : 'lines'} on ${pages} ${pages === 1 ? 'page does' : 'pages do'} not match the published packages** (${groups.length} different ${groups.length === 1 ? 'cause' : 'causes'}). ${r.checked} examples that use these packages were checked.`
    : `**No mismatch found.** ${r.checked} examples that use these packages were checked.`, '');
  out.push('| Package | Version checked |', '| --- | --- |');
  for (const p of r.packages) out.push(`| \`${p.name}\` | ${p.version}${p.deprecated ? ' (deprecated on npm)' : ''} |`);
  out.push('');
  if (r.notOnNpm.length) out.push(`Imported in the docs, but not on npm: ${r.notOnNpm.map((n) => `\`${n}\``).join(', ')}.`, '');
  groups.slice(0, limit).forEach((g, i) => {
    out.push(`### ${i + 1}. ${KIND_TEXT[g.kind]}`, '', code(g.message), '');
    for (const p of g.places.slice(0, 5)) out.push(`- ${place(p.page)}, line ${p.line}${r.single ? ' of the export' : ''}: ${code(p.source)}`);
    if (g.places.length > 5) out.push(`- and ${g.places.length - 5} more`);
    out.push('');
  });
  if (groups.length > limit) out.push(`${groups.length - limit} more causes are in the JSON report.`, '');
  out.push('<details><summary>What this check does and does not see</summary>', '');
  out.push('- It reads the TypeScript and JavaScript examples and compares them with the types in the latest published packages. No example is executed.');
  out.push('- It reports only names, arguments and options that do not match the packages. It skips shortened code, missing variables, and migration and changelog pages.');
  if (r.skippedPages) out.push(`- Examples skipped because they are on migration, changelog or old-version pages, or for another language: ${r.skippedPages}.`);
  if (r.syntax) out.push(`- Fragments that do not parse on their own, so they were not checked: ${r.syntax}.`);
  out.push('- A finding can still be a gap in the types and not in the docs, so look at the package source before you change a page.', '', '</details>');
  return out.join('\n');
}
