# Legacy apply kits that still mention on-box build

These live on historical feature branches (not all present on `main`). They typically end with `atomic-next-rebuild.sh` / `sudo -u tennis npm run build` and often `cp -a .next .next.bak-*`.

**Do not re-run them as-is on `8.216.53.29`.** Either:

1. Install `deploy/prod-offbox-build` hygiene first (refuse-by-default `guarded-next-build.sh` + `atomic-next-rebuild.sh`), then supply `OFFBOX_NEXT_ARTIFACT` via `deploy/scripts/forbid-onbox-build.sh`, or
2. Rewrite the kit's rebuild section before the next apply.

## Fixed on main (ZQ-195)

- `deploy/xu-shudong-network-coach/scripts/apply-on-server.sh` — removed `.next` bak + on-box rebuild; uses `forbid-onbox-build.sh` + `OFFBOX_NEXT_ARTIFACT`.

## Known offenders (branch-local kits)

- `deploy/coach-ai-footer-video-subtabs/scripts/apply-on-server.sh`
- `deploy/guest-browse-perf-login/scripts/apply-on-server.sh`
- `deploy/web-coach-fullmatch-analysis/scripts/apply-on-server.sh`
- `deploy/zhangqiule-rename/scripts/apply-on-server.sh`
- `deploy/wechat-autofill-wechatid/scripts/apply-on-server.sh`
- `deploy/*/scripts/apply-on-server.sh` pattern across coach / ladder / friends / analyze kits
- Older `scripts/atomic-next-rebuild.sh` on `cursor/ladder-chunkload-rebuild-5127` (`rm -rf .next/* && npm run build`) — **superseded** by repo-root `scripts/atomic-next-rebuild.sh`

Even if a legacy kit still calls `npm run build` under `/opt/tennis-ai`, hygiene-installed `scripts/guarded-next-build.sh` refuses unless `ALLOW_ONBOX_BUILD=1`. Residual risk: kits that invoke `next build` directly (bypassing npm scripts) or Mac workers carrying old kit checkouts without the guard.
