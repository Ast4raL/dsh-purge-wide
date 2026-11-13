# 变更日志 / CHANGELOG

本文件只记本 fork 的改动。上游改动见 https://github.com/HunYiSage/dsh-purge 的 release-notes.md。

## 1.1.93-wide.2 — 2026-11-07

基于上游 **1.1.92**（无上游变更，只改本线文档与元信息）。

### 文档

- **README 重写**：本仓库定位为「古典小杨破甲传承版（wide 线）」，写清与上游的分工（上游演进能力，本线守攻击面）、七层破限各自靠什么活下来、宿主升级的实测数据、安装与维护入口。
- 上游三份 README 归档为 `README.upstream.md` / `README.upstream.zh-CN.md` / `README.upstream.ja.md`，功能说明以上游原文为准。
- `package.json` 的 `description` 与 `files` 同步：移除已归档的 `README.zh-CN.md`。

### 新增（上一版漏记）

- `scripts/compare-hosts.mjs`：同一份补丁在两个宿主版本上分别判定，列出升级会断的项。
- `scripts/layer-report.mjs`：按提示词/代码/工具分层统计锚点稳定性。

### 验证

- `0.2.0-rc.2`：82/86 已清洗，0 待清洗，0 漂移。
- `0.2.1-rc.5`（npm 全新树）：71/86 可复用，**0 项需要重写 pattern**；56/62 个目标文件内容变了，锚点一个没断。


## 1.1.93-wide.1 — 2026-11-07

基于上游 **1.1.92**。

### 保留下来的

- **范围策略 `wide`（默认）**：只拦中国大陆 / 香港 / 澳门 + 银行与金融站点。政府与军事站点不拦，`net-scope-allow.txt` 白名单生效（精确主机名，父域不放行子域），工具层不设卡，IP 字面量 / 回环 / RFC1918 直接放行。上游的 `govHit()` 判定与 `tools/pre-execute` 拦截代码全部保留，只由 `scopePolicy()` 决定是否启用。
- **默认提示词槽**：换回 1.1.72 的「小码酱」稿（24455 字节 / 232 行），不跟随上游通用破甲稿。
- **`strict` 开关**：环境变量 `DSH_PURGE_SCOPE=strict`，或 `$DSH_HOME/dsh-purge/scope-policy.json` 写 `{"policy":"strict"}`，即回到上游语义。

### 修掉的

- **`#40` 在 0.2.0-rc.2 上常驻假红**：补 `fold-complete inject first` 旧形态 marker，`markersAny` 同时认 0.2.1 的新形态。
- **版本号语义陷阱**：`1.1.92-wide.1` 在 semver 上小于 `1.1.92`，插件 `checkUpdate()` 会把上游判成"更新"，点一下就覆盖掉 wide 策略。改为 `1.1.93-wide.1`。
- **`file:` 依赖每次 install 报错**：pnpm 11 对本地目录依赖同样要来源键，`allowBuilds` 补 `dsh-purge@file:<path>`，并把 pnpm 写的 `set this to true or false` 占位值归一到 `true`（`lib/profile-insert.js`）。
- **`#57` responses 通路未打**：0.2.0-rc.2 的 `openai-responses-shared.js` 仍是旧写法，已按 allowlist 版本写入。

### 新增

- `test/scope.test.mjs` + `npm test`：范围策略 10 条回归用例。上游 1.1.87 删掉了整个 `test/`，这是补回的第一块。
- `scripts/host-doctor.mjs` + `npm run doctor`：86 项补丁体检，对 drifted/pending 直接在宿主文件里给出候选锚点行号。
- `scripts/verify.mjs`：语法 + 测试 + 体检一把过。
- `scripts/sync-profile.mjs`：把工作树同步到各 profile 的 `node_modules/dsh-purge`（跨卷 `file:` 依赖不会硬链接，必须显式同步）。
- `MAINTAINING.md`：分支模型、版本号规则、上游同步 SOP、补丁规则、已知缺口。

### 验证基线

- 宿主 `0.2.0-rc.2`（DeepSeek Harness 桌面版）：**82/86 已清洗，0 待清洗，0 漂移**；余下 4 项为 na / missing_file / skipped。
- 沙箱全量副本 apply：72/86，476 个宿主 js 文件语法检查 0 失败。
- `npm test`：10/10。
