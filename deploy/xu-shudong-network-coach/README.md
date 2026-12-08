# ZQ-182 · 真实网络教练 许曙东 + 视频/文字离线留言

## Product

1. 「真实网络教练」列表增加 **许曙东**（`coachId=xu_shudong`）。
2. 名称下展示 **认证标签** + **成绩**（燕青截图原文，见 `scripts/xu-shudong-bio.json`）。
3. 选中后「真实教练」槽立即显示许曙东（不再卡「无教练」）；展示 **一般回复时间**。
4. 打开该教练：球员可随时 **离线提问** + **附视频**；教练账号异步回复（非实时、非 AI）。AI 路径保持分离。

### Bio (verbatim)

认证：GPTCA B级教练员认证 · 国家职业资格认证 · PTR成人网球教练认证  

成绩：无锡业余网球公开赛甲组月赛 单双打冠军；ITF MT400 MS30组 男单亚军；江苏省第九届全民健身运动会男单季军；第14届市运动会网球团体冠军；常州市第十届江苏郭氏“高炉家”杯慈善网球赛 青年男双冠军。

## Kit layout

| Path | Role |
|------|------|
| `opt-patch/components/coach-view.tsx` | 网络留言附视频 + 教练离线回复 |
| `opt-patch/components/coach-chat-personas.tsx` | 我的教练：特长/成绩块 |
| `opt-patch/components/player-coach-picker.tsx` | 真实教练列表 + bio 块 |
| `opt-patch/lib/coach-publish.ts` | `specialty` / `achievements` / `typicalReplyWindow` |
| `opt-patch/lib/coach-selection.ts` | 卡片字段 + `COACH_SELECTED_EVENT` + 过滤假教练 |
| `opt-patch/components/coach-select-section.tsx` | 选用后转发完整 card |
| `opt-patch/app/api/player/coach/route.ts` | 会话 phone 作 playerId；返回 bio + reply window |
| `opt-patch/lib/network-coach-board.ts` | 客户端留言板 + `videoUrl` |
| `opt-patch/lib/network-coach-messages.ts` | 服务端留言 + 推送 |
| `opt-patch/app/api/coaches/route.ts` | 列表返回 specialty/achievements/typicalReplyWindow |
| `opt-patch/app/api/coach/messages/route.ts` | 留言 API 支持视频字段 |
| `opt-patch/app/api/coach/messages/upload/route.ts` | 视频上传 → `/tennis/network-coach-media/` |
| `scripts/patch-middleware-guest-coach-read.py` | 访客可读 GET coaches / player/coach |
| `scripts/xu-shudong-bio.json` | 燕青截图原文（认证 tags + 成绩 + 回复窗口） |
| `opt-patch/lib/xu-shudong-bio.ts` | 同文案 TS 常量 |
| `scripts/seed-xu-shudong.cjs` | 仅播种许曙东账号 + 发布档案（含 bio） |
| `scripts/fill-xu-shudong-bio.cjs` | `--from-kit` 回填 specialty/achievements/reply |
| `scripts/apply-on-server.sh` | 源码备份 + seed + fill bio；**off-box** 同步 `.next`（ZQ-195） |

## Prod apply

```bash
# 异机构建出 .next 后：
export OFFBOX_NEXT_ARTIFACT=/path/to/.next   # 或 next.tgz
bash /path/to/deploy/xu-shudong-network-coach/scripts/apply-on-server.sh /opt/tennis-ai
```

- Backup: `/opt/tennis-ai/.xu-shudong-network-coach-backup-<stamp>/`（仅源码/数据，**无**整树 `.next` bak）
- UI 发布：必须提供 `OFFBOX_NEXT_ARTIFACT`；缺省则 seed/patch 后拒绝本机构建（exit 75）
- Credentials: `…/xu-shudong-creds.json`（chmod 600，仅交燕青；**勿贴聊天**）
- 禁止：`rm -rf .next/*`、并行 `next build`、`cp -a .next .next.bak-*`

## Fill / refresh bio

Apply already runs `--from-kit`. Manual:

```bash
cd /opt/tennis-ai
node scripts/fill-xu-shudong-bio.cjs --from-kit
```

## Constraints honored

- 不编造其他用户 / 假比赛 / 排行榜数据
- 不删除其他用户
- 中文 UI；无 SwingVision / Watch 文案
- 四端：网页同源；APK/IPA/小程序清缓存或随壳更新
