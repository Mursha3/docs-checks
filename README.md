# docs-checks

**Do the code examples in your docs still match the SDK that people install today?** Give a docs link and get the list of lines that do not.

```sh
npx github:Mursha3/docs-checks https://docs.example.com
```

No install in your project, no config, no access to your repo. Or let it run here: **[open a free docs check](../../issues/new?template=docs-check.yml)**, paste the link, and the answer comes in the issue, usually within 5 minutes. Here is [a sample answer](../../issues/1).

## What it does

1. Reads `llms-full.txt` from your docs address. If there is none, it reads the Markdown pages listed in `llms.txt`. A file or a local folder works too.
2. Takes the TypeScript and JavaScript examples and finds your npm packages in them.
3. Installs the **latest published** version of these packages in a temporary folder, with install scripts off.
4. Compares every example with the types in the packages. Examples are never executed.
5. Groups the lines by cause, so one renamed method on 20 pages is one entry.

```
### 1. Uses a method or field that does not exist

`Property 'emial' does not exist on type 'ZodString'. Did you mean 'email'?`

- `sample.md, "Parse a name"`, line 14 of the export: `z.string().emial();`
```

Docs examples are short on purpose, so a plain compiler run gives hundreds of errors that nobody needs. This check keeps only the ones about your package: a name that is not exported, a method or option that does not exist, wrong or missing arguments. It skips `...` placeholders, variables from the reader's app, other languages, and migration or changelog pages. A block without an import uses the import shown earlier on the same page.

In December 2026 we ran it on the docs of 22 developer tools. It checked 3,971 examples and reported 264 lines, and 18 of the 22 docs had at least one. These are raw numbers from the tool, and we picked the 22 ourselves, so they are not a random sample.

## Options

| Option | What it does |
| --- | --- |
| `--pkg <name>` | Check against this package. Repeat it for more. By default the packages come from the examples. |
| `--fail` | Exit with code 1 when something does not match. Use it in CI after a release. |
| `--json <file>`, `--md <file>` | Save the result. |
| `--work <dir>` | Keep the installed packages and use them again on the next run. |

Needs Node 20 or newer. Run it after each release of your SDK:

```yaml
on:
  release:
    types: [published]
jobs:
  docs:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@v7
        with: { node-version: 24 }
      - run: npx --yes github:Mursha3/docs-checks https://docs.example.com --fail
```

## Limits

- TypeScript and JavaScript only.
- It sees what the types say. Wrong text, wrong values and server errors need a person and a test run.
- A finding can be a gap in the types and not in the docs. If a line is wrong, [open an issue](../../issues/new) and the check will be fixed.

## If you want it fixed

The check is free and stays free. Three things are paid:

| | What you get | Price |
| --- | --- | --- |
| **Docs fix** | Every line from your report corrected in one pull request, up to 100 lines. Each example is compiled against your current release. | **$250**, paid after you review it |
| **Docs + Agent Check** | Up to 400 examples type-checked and up to 40 of them run, plus the log of a coding agent that follows your quickstart from an empty folder. Error list with priorities and 3 fixes as PRs. If we find nothing new that matters, you pay nothing. | **$250**, paid after delivery |
| **Release Check** | The check after each release, up to 4 a month, with a short report and one fix as a PR. For teams that had one of the two above. | **$200 a month** |

Pay by card or in USDC on Solana. To order, say so in your docs check issue or [open a new one](../../issues/new?title=Docs%20fix). Earlier work, with links to the merged fixes: [github.com/Mursha3](https://github.com/Mursha3).

## Public runs

Some quickstarts are also run from an empty folder on clean machines, with public logs.

| Docs page | Read on | Check | Runs |
| --- | --- | --- | --- |
| [Rivet: Simple actor](https://rivet.dev/docs/) | 2026-12-15 | [`rivet/run.sh`](rivet/run.sh) | [Actions](../../actions/workflows/rivet.yml) |

- **as-written** follows the docs with no change. A red mark here is the finding: the quickstart stopped on a clean machine.
- **module** repeats the same steps with the one change we propose. Green means that the change is enough.

So a red run is expected until the docs change. The code in `rivet/index.ts` and `rivet/client.ts` is copied without changes from the Rivet docs (Apache-2.0).

---

Built by a small team with AI. Not affiliated with the projects it checks. [MIT](LICENSE).
