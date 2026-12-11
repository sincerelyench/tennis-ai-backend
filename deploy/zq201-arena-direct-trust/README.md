# ZQ-201 · 擂台 + 直接挑战成功 + 信任比分

产品：涨球乐。约球 Tab 在「匹配」旁增加「擂台」；设置增加两独立开关（默认关）。

## 行为

| 能力 | 默认 | 说明 |
| --- | --- | --- |
| 约球子 Tab | — | **匹配** \| **擂台**（燕青 IA 2026-12-11） |
| 匹配 | — | 先选人；短说明「先匹配 → 再留言/线下约时间场地」；保留约球结果区（邀请/通过/比分） |
| 擂台 | — | **你的摆擂** + **擂台列表**（同城全员可见：开放/未来/进行中/已结束及结果）；先定时间场地与水平，等人应战 |
| 允许对方直接挑战成功 | **关** | 开：他人挑战/约战无需接受即成功（通知仍发） |
| 信任对方录入的比分 | **关** | 开：对方录分后无需你确认即写 UTR/排行 |

两开关互不影响；关时行为与现网一致。无 Postgres 列迁移（auth JSON 字段）。

## Kit

```text
deploy/zq201-arena-direct-trust/
  opt-patch/          # auth / intros / scores / profile / arena API / i18n …
  scripts/
    apply-on-server.sh
    inject-friends-arena.py              # 匹配|擂台 tabs（外科注入）
    restructure-match-arena-ia.py        # 匹配结果区 / 摆擂+看板 IA
  tests/
  mp-patch/ZQ201-NOTE.txt
  preview/index.html
```

## Apply（生产）

```bash
bash deploy/zq201-arena-direct-trust/scripts/apply-on-server.sh /opt/tennis-ai
# 然后异机构建 next + 同步 .next；禁止产机 next build
```

**生产库回填/改数前须先征得燕青同意。** 本 kit 不写种子用户、不改既有约球/比分行；仅用户自行切换设置时写入偏好。

## Tests

```bash
node --test deploy/zq201-arena-direct-trust/tests/*.mjs
```

## 四端

Web 同源；APK/IPA/小程序 WebView 继承。小程序无需新原生页（见 `mp-patch/ZQ201-NOTE.txt`）。
