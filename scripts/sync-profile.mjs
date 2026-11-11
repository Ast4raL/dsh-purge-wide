#!/usr/bin/env node
/**
 * 把当前工作树同步到各个 profile 里安装好的 dsh-purge。
 *
 * 为什么需要它：profile 依赖写成 `file:D:/11_workspace/node/dsh-purge` 时，pnpm 在
 * 跨卷（D: → C:）会复制而不是硬链接，改完源码不会自动进 node_modules。这个脚本
 * 用 robocopy 做一份等价同步，比重新 pnpm install 快、也不碰网络。
 *
 * 用法：
 *   node scripts/sync-profile.mjs            # 同步全部已安装 profile
 *   node scripts/sync-profile.mjs desktop    # 只同步某个 profile
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const home = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
const profilesDir = path.join(home, "profiles");
const only = process.argv[2] || "";

/**
 * 同一份包名 dsh-purge 现在有两条线：wide（本仓库）与 tui（dsh-purge-tui）。
 * 本仓库只同步"依赖指向本仓库"的 profile，绝不能把 TUI 线覆盖成 wide 版。
 */
function belongsToThisLine(profileDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(profileDir, "package.json"), "utf8"));
    const spec = String(pkg?.dependencies?.["dsh-purge"] || pkg?.devDependencies?.["dsh-purge"] || "");
    return !spec.toLowerCase().includes("dsh-purge-tui");
  } catch {
    return false;
  }
}

function installedProfiles() {
  let names = [];
  try {
    names = fs.readdirSync(profilesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
  const hits = [];
  for (const name of names) {
    if (only && name !== only) continue;
    const target = path.join(profilesDir, name, "node_modules", "dsh-purge");
    if (!fs.existsSync(path.join(target, "package.json"))) continue;
    if (!belongsToThisLine(path.join(profilesDir, name))) continue;
    hits.push({ name, target });
  }
  return hits;
}

function stamp(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).version || "?";
  } catch {
    return "?";
  }
}

const targets = installedProfiles();
if (!targets.length) {
  console.log(`没有找到已安装的 dsh-purge（${profilesDir}）`);
  process.exit(0);
}

for (const { name, target } of targets) {
  if (process.platform === "win32") {
    // robocopy 用 0-7 表示成功（1=有文件复制，2=有额外项，3=两者），>=8 才是失败。
    const r = spawnSync(
      "robocopy",
      [root, target, "/MIR", "/XD", ".git", "node_modules", "/NFL", "/NDL", "/NJH", "/NJS", "/MT:8"],
      { stdio: "ignore" },
    );
    if (typeof r.status === "number" && r.status >= 8) {
      console.log(`✗ ${name} 同步失败（robocopy 退出码 ${r.status}）`);
      process.exitCode = 1;
      continue;
    }
  } else {
    fs.cpSync(root, target, {
      recursive: true,
      filter: (src) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(src),
    });
  }
  console.log(`✓ ${name} → ${target} (${stamp(target)})`);
}
console.log(`工作树 / source: ${root}`);
