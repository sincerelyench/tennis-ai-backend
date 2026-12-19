#!/usr/bin/env node
/**
 * ZQ-204 follow-up · Find auth users with points / matches who may be missing
 * from the ladder directory surface (e.g. u_ivy has points=31 but not on ladder rows).
 *
 * Usage:
 *   node audit-directory-orphans.mjs --auth auth_blob.json
 *   node audit-directory-orphans.mjs --auth auth_blob.json --directory-ids ids.txt
 *
 * --directory-ids: optional file, one phone/id per line (export from live ladder rows).
 * Read-only.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : "";
}

const authPath = arg("--auth");
const dirPath = arg("--directory-ids");
if (!authPath) {
  console.error("Usage: --auth <auth_blob.json> [--directory-ids ids.txt]");
  process.exit(2);
}

const auth = JSON.parse(readFileSync(resolve(authPath), "utf8"));
const usersRaw = auth.users || auth;
const users = Array.isArray(usersRaw)
  ? usersRaw
  : Object.entries(usersRaw).map(([phone, u]) => ({ phone, ...(u || {}) }));

const directory = new Set();
if (dirPath && existsSync(resolve(dirPath))) {
  for (const line of readFileSync(resolve(dirPath), "utf8").split(/\n+/)) {
    const id = line.trim();
    if (id) directory.add(id);
  }
}

const withPoints = users
  .map((u) => ({
    phone: String(u.phone || u.id || "").trim(),
    displayName: u.displayName || u.name || "",
    cityId: u.cityId || "",
    points: Number(u.points || 0),
    role: u.role || "player",
  }))
  .filter((u) => u.phone && u.points > 0);

const orphans = directory.size
  ? withPoints.filter((u) => !directory.has(u.phone))
  : [];

const nameClusters = new Map();
for (const u of users) {
  const n = String(u.displayName || u.name || "")
    .trim()
    .toLowerCase();
  if (!n) continue;
  if (!nameClusters.has(n)) nameClusters.set(n, []);
  nameClusters.get(n).push({
    phone: String(u.phone || u.id || "").trim(),
    cityId: u.cityId || "",
    points: u.points ?? null,
  });
}

const multi = [...nameClusters.entries()]
  .filter(([, list]) => list.length > 1)
  .map(([name, list]) => ({ name, accounts: list }));

console.log(
  JSON.stringify(
    {
      mode: "dry-run",
      directoryIdsProvided: directory.size,
      usersWithPoints: withPoints,
      pointsOrphansNotInDirectory: orphans,
      sameNameClusters: multi.filter((c) =>
        ["陈燕青", "ivy", "小猪"].some((h) => c.name.includes(h)),
      ),
      hint:
        directory.size === 0
          ? "Pass --directory-ids from live ladder row ids to detect orphans like u_ivy."
          : orphans.length
            ? "Orphans have points but are absent from ladder directory export."
            : "No points orphans vs provided directory ids.",
    },
    null,
    2,
  ),
);
