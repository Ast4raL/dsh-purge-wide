# 维护手册 / MAINTAINING

这是 `dsh-purge` 的派生版本（wide 线）。上游是 [HunYiSage/dsh-purge](https://github.com/HunYiSage/dsh-purge)。
本文件只写"怎么维护"，不重复上游 README 的功能说明。

## 1. 这个 fork 与上游的差异

只有四处是刻意的，其余全部跟随上游：

| 差异 | 上游 1.1.92 行为 | 本 fork 行为 | 落点 |
|---|---|---|---|
| 范围策略 | 大陆/港澳 + 银行金融 + 政府军事全拦；工具层二次拦截；白名单写不进去 | 默认 `wide`：只拦大陆/港澳 + 银行金融，政府军事放行，白名单生效，工具层不设卡；`strict` 可一键切回上游语义 | `lib/net-scope.js` → `scopePolicy()` |
| 默认提示词槽 | 通用破甲稿 | 1.1.72 的「小码酱」稿 | `lib/asset-table.js` 的 SLOT/MASK/TAG/IV |
| 版本号 | 1.1.92 | `1.1.9x-wide.y`，恒大于同期上游 | `package.json` |
| 本地依赖 | 无 | profile 依赖 `file:` 指向本工作树，配 `scripts/sync-profile.mjs` | profile 的 `package.json` |

补丁层只动过一处：`#40` 加了 `fold-complete inject first` 这个 0.2.0-rc.2 旧形态 marker（让状态页不再常驻假红）。

## 2. 分支模型

```
upstream/master  ──► base/1.1.92      上游只读镜像，只用来 diff
                 └─► wide              ← 唯一开发线，HEAD 常驻这里
master            ── legacy/1.1.71    1.1.71 历史存档，不再提交
```

- 所有改动只提交到 `wide`。
- `base/*` 永远保持与 `upstream/master` 完全一致，不提交。
- 看"我们改了什么"：`git diff base/1.1.92..wide`
- 不要 rebase `wide` 到上游，用 merge —— rebase 会让每次同步都产生新 commit 历史，无法审计。

远端：

| remote | 地址 | 说明 |
|---|---|---|
| `mine` | `github.com/Ast4raL/dsh-purge-wide`（**private**） | 本 fork 的备份与发布点，默认分支 `wide` |
| `upstream` | `github.com/HunYiSage/dsh-purge` | 上游，只 fetch 不 push |
| `origin` | `github.com/YuJunZhiXue/dsh-purge` | 1.1.71 时代的原作者仓库，**不要 push 到这里** |

提交身份用 GitHub noreply（`194742142+Ast4raL@users.noreply.github.com`），否则 GitHub 会以 GH007 拒绝推送。
仓库里带 `.github/workflows/release.yml`，因此 `gh` 的 token 需要 `workflow` scope：

```bash
gh auth refresh -h github.com -s workflow
```

## 3. 版本号规则

`MAJOR.MINOR.PATCH-wide.N`

- **每次同步上游后**，`MINOR.PATCH` 必须**大于**新上游版本。例：上游发 1.1.93 → 我们 `1.1.94-wide.1`。
- 原因：插件自带 `checkUpdate()` 用 `versionIsNewer(远端, 本地)` 比较。本地版本一旦小于等于远端，面板就会提示"有更新"，手一抖点下去，wide 策略和提示词槽会被上游包覆盖。
- 本 fork 内部改动（改策略、加脚本）只增 `-wide.N`。

## 4. 上游同步流程

```bash
cd D:\11_workspace\node\dsh-purge

# 1. 拉上游
git fetch upstream --tags

# 2. 看差了多少
git log --oneline wide..upstream/master | head -30
git diff --stat wide..upstream/master | tail -5

# 3. 合并（在 wide 上）
git merge upstream/master

# 4. 冲突几乎只在这几个文件：
#    lib/net-scope.js      —— 范围策略（保留 wide 分支的策略块）
#    lib/asset-table.js    —— 提示词槽（保留本地 SLOT/MASK/TAG/IV）
#    lib/core.js           —— #40 marker
#    package.json          —— 版本号 / dshTargets / purgeBranch
#    README*               —— 保留「范围策略可切」那节

# 5. 验证（见第 5 节）
npm test
npm run doctor
node scripts/verify.mjs

# 6. 定版本号 + 更新 CHANGELOG
#    package.json → 1.1.9x-wide.1

# 7. 同步到 profile 并重启宿主
node scripts/sync-profile.mjs
```

## 5. 改动后的验证四件套

| 命令 | 作用 | 什么时候跑 |
|---|---|---|
| `npm test` | 范围策略 10 条用例 | 每次改 `lib/` |
| `npm run doctor` | 86 项补丁体检，drifted/pending 直接给候选锚点行 | 宿主升级后、改 pattern 后 |
| `node scripts/verify.mjs` | 语法检查 + test + doctor 一把过 | 提交前 |
| `node scripts/sync-profile.mjs` | 同步到各 profile 的 `node_modules/dsh-purge` | 每次要让宿主用上新代码 |

宿主机副本验证（不碰真机）：

```powershell
$src='D:\30_apps\agent\deepseekharness\resources\app\dsh\node_modules\@deepseek-ai'
$dst="$env:TEMP\purge-sandbox\@deepseek-ai"
robocopy $src $dst /E /NFL /NDL /NJH /NJS /MT:16 | Out-Null
$env:DSH_SURFACE='web'; $env:DSH_HOME="$env:TEMP\purge-sandbox\home"
$env:DSH_BASE=$dst
node bin/dsh-purge.js --apply
node bin/dsh-purge.js --status
```

## 6. 补丁规则（新增或修改 pattern 时）

1. **旧 pattern 一律保留**，新写法追加。宿主有多个 rc，删旧的就是放弃旧宿主。
2. 新补丁必须带 `marker` 或 `markers`，否则状态页无法判断"已打/未打"，永远 pending 或永远 drifted。
3. `optional: true` 给"宿主可能没有这个文件"的补丁，否则一个缺失文件会把整条拖红。
4. 改完 pattern 立刻 `npm run doctor`，确认从 drifted 变 applied，且没有把别的补丁打回 pending。
5. 只有在宿主确实没有对应结构时才认 `missing_file`；连续两次宿主升级都 missing，说明补丁该删了。

## 7. 已知缺口（按优先级）

1. **没有 golden fixture**：宿主目标文件没有快照，升级后无法快速回答"哪些锚点会失效"。`scripts/snapshot-host.mjs` 是第一步，还没接进 verify。
2. **补丁层零回归**：只有 net-scope 有测试，86 项 pattern 仍然靠 doctor 人工确认。
3. **L1/L3 无运行时自检**：锚点是否真的进了 system prompt、子代理 approval 是否真的放行，只能靠对话验证。
4. **`revert` 没在真机跑过**，只在沙箱验证。
5. **没有 CI**，所有验证都在本地手动跑。
6. 86 项里有一批同构补丁（品牌去名 / 文案中文化）可以表驱动合并，能砍掉约三分之一漂移面，尚未做。

## 8. 回滚

```powershell
# 回到上游行为（不换代码，只切策略）
'{"policy":"strict"}' | Set-Content C:\Users\AstraL\.dsh\dsh-purge\scope-policy.json

# 回到安装前的 1.1.72
robocopy C:\Users\AstraL\.dsh\profiles\desktop\node_modules\dsh-purge.bak-1.1.72 `
         C:\Users\AstraL\.dsh\profiles\desktop\node_modules\dsh-purge /MIR

# 回到某个上游基线
git checkout base/1.1.92 -- lib/ client.js
node scripts/sync-profile.mjs
```
