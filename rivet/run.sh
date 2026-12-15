#!/usr/bin/env bash
# Usage: run.sh <as-written|module>
# as-written: an empty folder and the steps from the docs.
# module:     the same, plus `npm pkg set type=module`.
set -u
variant="$1"
src="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
cd "$work"
echo "node $(node -v), npm $(npm -v), $(uname -s) $(uname -m), variant: $variant"

echo "::group::1. npm install rivetkit"
npm install rivetkit --no-fund --no-audit || exit 1
[ "$variant" = module ] && npm pkg set type=module
cat package.json
echo "::endgroup::"

cp "$src/index.ts" "$src/client.ts" .

# The docs list both commands in one block. index.ts keeps running,
# so it goes to the background here.
echo "::group::2. npx tsx index.ts (background)"
npx --yes tsx index.ts > server.log 2>&1 &
server=$!
for _ in $(seq 1 60); do
  curl -s -o /dev/null http://localhost:6420/ && break
  kill -0 "$server" 2>/dev/null || break
  sleep 1
done
sleep 3
if kill -0 "$server" 2>/dev/null; then echo "server: running"; else echo "server: stopped"; fi
cat server.log
echo "::endgroup::"

echo "3. npx tsx client.ts"
node -e '
const { spawn } = require("node:child_process");
const p = spawn("npx tsx client.ts", { shell: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
let out = "";
p.stdout.on("data", d => { out += d; process.stdout.write(d); });
p.stderr.on("data", d => { out += d; process.stdout.write(d); });
const finish = (how) => {
  const ok = /New count: 3/.test(out) && /Count changed: 4/.test(out);
  console.log("\nclient: " + how + "; expected output seen: " + (ok ? "yes" : "no"));
  try { process.platform === "win32" ? process.kill(p.pid) : process.kill(-p.pid, "SIGKILL"); } catch {}
  process.exit(ok ? 0 : 1);
};
p.on("exit", c => finish("exited with code " + c));
setTimeout(() => finish("still running after 45 s"), 45000);
'
code=$?
kill "$server" 2>/dev/null
exit $code
