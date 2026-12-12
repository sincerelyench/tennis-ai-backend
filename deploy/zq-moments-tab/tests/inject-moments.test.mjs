import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, "..");
const scripts = path.join(kit, "scripts");

function run(script, file) {
  const r = spawnSync("python3", [path.join(scripts, script), file], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr || r.stdout);
}

function tmpCopy(src, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zq-moments-"));
  const dest = path.join(dir, name);
  fs.copyFileSync(src, dest);
  return dest;
}

const liveShell = "/tmp/zq-moments-live/components/app-shell.tsx";
const liveMw = "/tmp/zq-moments-live/middleware.ts";
const liveMsg = "/tmp/zq-moments-live/lib/i18n/messages.ts";

assert.ok(fs.existsSync(liveShell), "need live app-shell fixture");
assert.ok(fs.existsSync(liveMw), "need live middleware fixture");
assert.ok(fs.existsSync(liveMsg), "need live messages fixture");

const shell = tmpCopy(liveShell, "app-shell.tsx");
run("inject-app-shell-moments.py", shell);
const shellText = fs.readFileSync(shell, "utf8");
assert.match(shellText, /key: "moments"/);
assert.match(shellText, /Sparkles/);
assert.match(shellText, /"moments"/);
assert.ok(shellText.includes("GUEST_OK"));
assert.ok(shellText.includes('"moments"'));
// coach still filtered
assert.match(shellText, /SHOW_COACH_TAB/);

const mw = tmpCopy(liveMw, "middleware.ts");
run("inject-middleware-moments.py", mw);
const mwText = fs.readFileSync(mw, "utf8");
assert.match(mwText, /isGuestMoments/);
assert.match(mwText, /\/api\/guest\/moments/);
assert.match(mwText, /"\/ladder"/);
assert.match(mwText, /"\/api\/friends\/ladder"/);

const msg = tmpCopy(liveMsg, "messages.ts");
run("inject-messages-moments.py", msg);
const msgText = fs.readFileSync(msg, "utf8");
assert.match(msgText, /moments: "瞬间"/);
assert.match(msgText, /moments: "Moments"/);
assert.match(msgText, /title: "Moments"/);
assert.match(msgText, /title: "瞬间"/);
assert.equal((msgText.match(/kindHighlight/g) || []).length, 2);

// idempotent
run("inject-app-shell-moments.py", shell);
run("inject-middleware-moments.py", mw);
run("inject-messages-moments.py", msg);
assert.equal(
  (shellText.match(/key: "moments"/g) || []).length,
  (fs.readFileSync(shell, "utf8").match(/key: "moments"/g) || []).length,
);

console.log("inject-moments.test.mjs OK");
