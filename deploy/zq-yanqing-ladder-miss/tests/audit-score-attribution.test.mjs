import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../scripts/audit-score-attribution.mjs");

test("audit flags legacy name leak for shanghai twin", () => {
  const dir = mkdtempSync(join(tmpdir(), "zq204-audit-"));
  const auth = join(dir, "auth.json");
  const scores = join(dir, "scores.json");
  writeFileSync(
    auth,
    JSON.stringify({
      users: {
        "18662147197": { displayName: "陈燕青", cityId: "wuxi", points: 129 },
        "13900000003": { displayName: "陈燕青", cityId: "shanghai", points: 0 },
        u_ivy: { displayName: "Ivy", cityId: "wuxi", points: 31 },
      },
    }),
  );
  writeFileSync(
    scores,
    JSON.stringify({
      scores: [
        {
          id: "ms-1",
          status: "confirmed",
          playerA: "陈燕青",
          playerB: "Ivy",
          playerAId: "18662147197",
          playerBId: "u_ivy",
          submitterPhone: "18662147197",
          opponentPhone: "u_ivy",
          hideFromPublicFeed: false,
          pointsApplied: true,
        },
      ],
    }),
  );

  const r = spawnSync(process.execPath, [script, "--auth", auth, "--scores", scores], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.confirmedCount, 1);
  assert.equal(out.scoreRows[0].risk, "ok");
  const twin = out.leakSims.find((x) => x.phone === "13900000003");
  assert.equal(twin.byIdCount, 0);
  assert.equal(twin.legacyNameExtraCount, 1);
  const real = out.leakSims.find((x) => x.phone === "18662147197");
  assert.equal(real.byIdCount, 1);
  assert.equal(real.legacyNameExtraCount, 0);
});
