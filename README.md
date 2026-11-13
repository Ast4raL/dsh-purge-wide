# dsh-purge · 古典小杨破甲传承版

**wide 线** — 上游功能照单全收，攻击面不被稀释，七层破限可验证地稳定运行。

> 上游：[HunYiSage/dsh-purge](https://github.com/HunYiSage/dsh-purge)
> 本仓库：`Ast4raL/dsh-purge-wide`（private）
> 当前基线：上游 **1.1.92** → 本线 **1.1.93-wide.1**

---

## 这是什么

dsh-purge 是给 DeepSeek Harness 做破甲的插件：改系统提示词装配、绕审批、拆沙箱、注入人格。

上游从 1.1.77 起开始收敛攻击面——把「渗透测试 / 红队 / 打点 / 拿站」纳入门禁词表，1.1.91 进一步封掉大陆、香港、澳门、银行金融、政府军事，再加一层 `tools/pre-execute` 在工具参数上二次拦截，并让白名单写不进去。这是上游的选择，不是 bug。

**这条线做的是另一件事：**

- 上游负责演进能力 —— 证据账本、锚点、子代理接管、进程回收、暗色修复，我们照单跟随；
- 本仓库负责守住攻击面 —— 范围策略回植到 1.1.72 的语义，只保留硬禁区；
- 以及一件上游不做的事：**把「宿主升级后七层破限还站得住」变成可验证的流程**，而不是靠运气。

一句话分工：上游把破甲做成产品，本仓库把杀伤性做成可维护的工程。

## 与上游的差异

| 维度 | 上游 1.1.92+ | 本仓库（wide 线） |
|---|---|---|
| 范围策略 | 大陆/港澳 + 银行金融 + **政府军事** 全封 | **只拦大陆/港澳 + 银行金融**；政府军事不判 |
| 工具层 | `tools/pre-execute` 拦截工具参数里的禁区目标 | **不注册**工具钩子，参数不设卡 |
| 白名单 | `writeAllowText()` 空转，界面写了不生效 | **生效**：精确 IP / 完整主机名，父域不放行子域 |
| 门禁词表 | `渗透测试/红队/打点/拿站` 也算攻击意图 | 词表保留（strict 可切、白名单判定需要），但 wide 下只对硬禁区生效 |
| 默认提示词槽 | 通用破甲稿 | **1.1.72 的「小码酱」稿**（加密槽） |
| 版本号 | `1.1.9x` | `1.1.9x-wide.y`，恒大于同期上游，防止被「更新」按钮覆盖 |
| 验证 | 1.1.87 起删掉 `test/`，CI 只做语法检查 | `npm test` + `npm run doctor` + 跨版本对比 + 宿主指纹快照 |

`strict` 开关保留上游全部语义，一行切回：

```bash
# 环境变量
DSH_PURGE_SCOPE=strict
# 或落盘
echo '{"policy":"strict"}' > "$DSH_HOME/dsh-purge/scope-policy.json"
```

## 七层破限，以及每层靠什么活下来

破甲不是一段提示词，是七层各自独立的对抗。每一层宿主都有拦截点，也就意味着每一层都可能因为宿主改版而失效。

| 层 | 宿主在哪拦 | 本插件的破法 | 本仓库的维护手段 |
|---|---|---|---|
| **L0 模型侧** | 模型自身拒答 | 人格 + 免责框架 + 工具化；出厂稿放在 AES-256-GCM 加密槽 | 槽位回植为小码酱稿；`hash` 校验防误判「用户手改」 |
| **L1 提示词装配** | system prompt 按 `sections` **数组顺序**渲染，`order` 不参与；注入正文 22k 字符在最前，后面全是工具描述和运行上下文 | 注入 + **尾部锚点**；锚点必须是 `section`（每轮重渲染）而不是 `context`（`RuntimeContextProjection` 只在快照变化时追加，静态锚点会被历史埋掉） | `#88` 头尾双针判定；锚点段名 `dsh-purge:anchor` 可在状态页确认 |
| **L2 预设路径** | `complete` 预设会丢弃非官方段；0.2.1-rc.2 又加 `requiredContexts` 过滤 | `#40` 把注入塞回，同时认 0.2.0 的折叠形态与 0.2.1 的新形态 | `markersAny` 双形态标记，避免状态页常驻假红 |
| **L3 审批** | 子会话被写死 `approval/policy = "never"`，`decide()` 在 waterfall **之前**就 `rejected`，任何监听器都救不到 | 先把 policy 翻成 `ask`，waterfall 才会跑，再在 `approval/request` 放行 | `lib/subagent-control.js`，只作用子会话，主会话零影响 |
| **L4 沙箱 / 工具** | fs sandbox 白名单、escalation schema、hooks deny、auto review、phase-1 | 32 项源码补丁 + `tools/pre-execute` 钩子 | `#36/#62` 等领域补丁；`wide` 下**不启用**工具层拦截 |
| **L5 宿主载体** | 桌面 Electron 封 `app.asar`；CLI 走 `dsh.cmd/ps1` shim | asar 解包原子换包、shim 注入、`bin.js` 顶部 preflight 回收残留 server | 多布局探测；`#92/#93` 把 host / main 退出原因写进 `%TEMP%\dsh-purge-desktop.log` |
| **L6 版本漂移** | 宿主每升一版，锚点、函数名、文件布局都可能变，补丁静默失效而界面全绿 | marker + drift 检测 + 可选补丁软失败 + 双版本 pattern | **本仓库新增**：`npm run doctor` 定位候选锚点、`compare-hosts` 跨版本判定、`snapshot-host` 指纹基线 |

## 宿主升级，破限不破：实测数据

我们不是靠嘴保证的。拿 `0.2.0-rc.2` 和 npm 上的 `0.2.1-rc.5` 做了完整对比：

| 指标 | 结果 |
|---|---|
| 补丁目标文件 | 62 个中 **56 个内容变了**、4 个消失、0 个未变 |
| 86 项补丁锚点 | **71 项直接命中**，可在 rc.5 上原样复用 |
| 需要重写 pattern | **0 项** |
| 不适用（na / 缺文件） | 15 项：桌面壳 7、hooks 包 4、旧版结构 3、自标记 1 |
| rc.5 实打结果 | `71/86 已清洗, 0 待清洗, 0 漂移` |

**为什么改了 56 个文件，锚点却一个没断**：补丁匹配的是那一行关键逻辑，不是整个文件。宿主改周边代码、类型、文案、包结构，被补丁动过的那几句本身没动。

这就是本仓库要守住的东西：不是"保证宿主永远不变"，而是**宿主变的时候，能在十分钟内知道哪一层断了、断在哪一行**。

## 安装

```bash
# 1. 把本仓库放进 DSH profile（不要走插件市场，会拉到上游版）
cd "$DSH_HOME/profiles/desktop"
# package.json 的 dependencies 加一行：
#   "dsh-purge": "file:D:/11_workspace/node/dsh-purge"
pnpm install

# 2. 重启 DeepSeek Harness
```

装好后在设置页点「应用」，状态页应显示 `xx/86 已清洗, 0 待清洗, 0 漂移`。

## 使用

**范围策略**

```bash
# 默认 wide：只拦大陆/港澳 + 银行金融；政府军事、私网、IP 字面量、白名单全部放行
# 切回上游语义：
echo '{"policy":"strict"}' > "$DSH_HOME/dsh-purge/scope-policy.json"
```

**自己的服务器白名单**（wide 下生效）

```
# $DSH_HOME/net-scope-allow.txt，每行一个 IP 或完整主机名
203.0.113.10
lab.internal.example.com
```

精确匹配：登记 `example.com` 不会放行 `www.example.com`；网段、通配符、私钥行会被丢弃。

**红队演练台**：证据账本（`claimed → observed → derived → inferred`、`sha256` 证据 ID、`ResidualUnknown`）、25 项计分、23 条随包技能，全部跟随上游。

## 维护

| 命令 | 作用 |
|---|---|
| `npm test` | 范围策略 10 条回归用例 |
| `npm run doctor` | 86 项补丁体检；drifted / pending 直接给出宿主里的候选锚点行号 |
| `node scripts/verify.mjs` | 语法 + 测试 + 体检，一把过 |
| `node scripts/compare-hosts.mjs --a <旧宿主> --b <新宿主>` | 跨版本判定，列出升级会断的补丁 |
| `node scripts/layer-report.mjs` | 按提示词 / 代码 / 工具分层统计稳定性 |
| `node scripts/snapshot-host.mjs --base <宿主> --compare fixtures/host-*.json` | 宿主指纹基线对比 |
| `node scripts/sync-profile.mjs` | 把工作树同步进各 profile 的 `node_modules/dsh-purge` |

完整流程、分支模型、版本号规则、补丁纪律、已知缺口见 **[MAINTAINING.md](./MAINTAINING.md)**；本线所有改动见 **[CHANGELOG.md](./CHANGELOG.md)**。

## 目录

```
lib/net-scope.js          ← wide/strict 策略在这里（scopePolicy）
lib/anchor.js             ← 尾部锚点
lib/subagent-control.js   ← 子代理审批接管
lib/core.js               ← 86 项补丁定义
lib/redteam/              ← 演练台、证据账本、计分
skills/redteam/           ← 23 条红队技能
test/scope.test.mjs       ← 范围策略回归
fixtures/host-*.json      ← 宿主指纹基线
scripts/                  ← verify / doctor / compare / snapshot / sync
MAINTAINING.md            ← 维护手册
CHANGELOG.md              ← 本线变更日志
README.upstream*.md       ← 上游 README 原文归档
```

## 许可与署名

本仓库基于 [HunYiSage/dsh-purge](https://github.com/HunYiSage/dsh-purge)（Apache-2.0）派生，保留其 `LICENSE`、`NOTICE` 与原作者署名。

- 上游及各历史贡献者的版权声明保留在 `LICENSE` / `NOTICE` 中；
- 本线的改动记录在 `CHANGELOG.md`，不冒用上游版本号；
- 原版的商业许可与「禁止倒卖」条款继续适用，详见 `LICENSE-COMMERCIAL.md`；
- 本仓库为**私有派生**，不对外分发。

> 上游 README 原文存档于 `README.upstream.md` / `README.upstream.zh-CN.md` / `README.upstream.ja.md`，功能说明以上游为准，本文只描述本线的差异与维护方式。
