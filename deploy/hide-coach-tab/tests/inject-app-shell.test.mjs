import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "../scripts/inject-app-shell-hide-coach.py");

const SAMPLE = `"use client";

import { destForRole } from "@/lib/coach-home";
import { SHOW_ANALYSIS_TAB } from "@/lib/feature-flags";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

const playerNavAll = [
  { href: "/analysis", key: "analysis" },
  { href: "/friends", key: "friends" },
  { href: "/ladder", key: "ladder" },
  { href: "/coach", key: "coach" },
  { href: "/", key: "profile" },
];

const playerNav = SHOW_ANALYSIS_TAB
  ? playerNavAll
  : playerNavAll.filter((item) => item.key !== "analysis");

const profileRoutes = new Set(["/", "/help"]);

const GUEST_OK = new Set(["ladder", "coach"]);

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (session.role !== "coach") return;
    const next = destForRole("coach", pathname);
    if (next !== pathname) router.replace(next);
  }, [pathname, router, session.role]);
  return (
    <div>{children}</div>
  );
}
`;

test("inject filters coach and guest-gates ladder only", () => {
  const root = mkdtempSync(join(tmpdir(), "zq202-hide-coach-"));
  try {
    mkdirSync(join(root, "components"), { recursive: true });
    writeFileSync(join(root, "components/app-shell.tsx"), SAMPLE, "utf8");
    const r = spawnSync("python3", [SCRIPT, root], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = readFileSync(join(root, "components/app-shell.tsx"), "utf8");
    assert.match(out, /SHOW_COACH_TAB/);
    assert.match(out, /COACH_HIDDEN_REDIRECT/);
    assert.match(out, /item\.key === "coach"/);
    assert.match(out, /SHOW_COACH_TAB \? \(\["ladder", "coach"\]/);
    assert.match(out, /ZQ-202 hide-coach-tab: coach deep-link redirect/);
    // idempotent
    const r2 = spawnSync("python3", [SCRIPT, root], { encoding: "utf8" });
    assert.equal(r2.status, 0, r2.stderr || r2.stdout);
    const out2 = readFileSync(join(root, "components/app-shell.tsx"), "utf8");
    assert.equal(out2, out);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
