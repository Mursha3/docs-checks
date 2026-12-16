# docs-checks

Runs quickstarts from developer docs on clean machines, exactly as they are written, and keeps the logs public.

Each check starts in an empty folder, runs the commands from the docs, and then repeats the run with one change when the first one fails. The point is to show the cause with a log that anyone can open, not with an opinion.

| Docs page | Read on | Check | Runs |
| --- | --- | --- | --- |
| [Rivet: Simple actor](https://rivet.dev/docs/) | 2026-12-15 | [`rivet/run.sh`](rivet/run.sh) | [Actions](../../actions/workflows/rivet.yml) |

### How to read a run

- **as-written** follows the docs with no change. A red mark here is the finding: the quickstart stopped on a clean machine.
- **module** repeats the same steps with the one change we propose. Green means that the change is enough.

So a red run is expected until the docs change.

The code in `rivet/index.ts` and `rivet/client.ts` is copied without changes from the Rivet docs (Apache-2.0). This repository is not affiliated with the projects it checks.
