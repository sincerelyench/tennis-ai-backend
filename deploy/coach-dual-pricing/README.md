# ZQ-190 · AI + 真实教练并排 + 收费草案 UI

## Product

1. **AI 教练**与**真实网络教练**左右并排，各自简介；**非**互斥只聊一侧。
2. 选用真人后右栏显示姓名（如许曙东），**不**再显示「无教练」。
3. 对话 / 视频：可分别发给 AI、真人；勾选「同一问题同时发给双方」。
4. 卡片与发送栏展示 **【草案】** CNY 价签（见 `opt-patch/lib/coach-pricing-draft.ts`）。
5. **不**接支付 / 收银 / 生产库收费表。

Canonical plan (user-facing): Project store  
`/cursor/stores/bc-f98fd786-b5b4-41c4-9e5b-4a743d4f7816/docs/coach-dual-pricing.md`

## Kit

| Path | Role |
|------|------|
| `opt-patch/components/coach-chat-personas.tsx` | 并排双栏 + 草案价签 |
| `opt-patch/components/coach-view.tsx` | 双线程展示 + 双发勾选 |
| `opt-patch/lib/coach-pricing-draft.ts` | AI / 许曙东 / 南哥 静态价目 |
| `opt-patch/lib/coach-free-quota.ts` | 首次免费：AI×10、真人×1（localStorage stub） |
| `scripts/apply-on-server.sh` | 拷贝 patch；**异机构建**后同步 `.next` |
| `preview/index.html` | 静态布局示意 |

南哥：**目录上架** `coachId=nan_ge`（复用现网条目；脚本 `publish-nange-catalog-only.cjs`）。specialty 现为「T立方最佳教练员」。**不**新建登录用户；若需教练后台回复，等燕青给 phone/username。

## Apply (prod)

生产机禁止本机 `next build`。拷源码后在构建机编 `.next` 再 sync（见 `workflows/prod-offbox-next-build.md`）。

```bash
bash deploy/coach-dual-pricing/scripts/apply-on-server.sh /opt/tennis-ai
# then off-box next build + sync-next-artifact
```

## Four-surface

网页同源；APK / IPA / 小程序随壳更新或清缓存后对齐。本 PR 为网页布局稿 + 价目文档。

## Constraints

- 产品名「涨球乐」；AI 显示「AI 教练」
- 许曙东 bio 沿用 ZQ-182 / preferences
- 不 invent 用户；不写生产库 money 表
- 与 ZQ-189 QIDO（PR #183）分轨
