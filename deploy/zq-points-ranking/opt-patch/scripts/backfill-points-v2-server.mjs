#!/usr/bin/env node
/**
 * ZQ-200f · Server-side full replay via recomputeAllUserPointsV2.
 *
 *   bash /opt/tennis-ai/scripts/backup-db.sh /opt/tennis-ai
 *   cd /opt/tennis-ai
 *   npx tsx /path/to/backfill-points-v2-server.mjs          # dry-run
 *   CONFIRM_BACKFILL=燕青 npx tsx ... --write               # commit
 */
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const ROOT = process.env.ROOT || "/opt/tennis-ai";
const write = process.argv.includes("--write");

async function main() {
  if (write && process.env.CONFIRM_BACKFILL !== "燕青") {
    console.error("Refusing --write without CONFIRM_BACKFILL=燕青");
    process.exit(3);
  }
  const modPath = join(ROOT, "lib/apply-ladder-points.ts");
  const apply = await import(pathToFileURL(modPath).href);
  const result = apply.recomputeAllUserPointsV2({
    write,
    sampleNameHints: ["陈燕青", "燕青", "陈发财", "Ivy", "ivy"],
  });
  console.log(
    JSON.stringify(
      {
        mode: write ? "write" : "dry-run",
        ...result,
        note: write
          ? "Reset all points to 0 then chronological v2 replay"
          : "Dry-run counts only — pass --write with CONFIRM_BACKFILL=燕青",
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
