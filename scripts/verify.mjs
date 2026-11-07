#!/usr/bin/env node
/**
 * 提交前一把过：语法 → 测试 → 宿主补丁体检。
 *
 * 为什么要有它：上游 1.1.87 之后 CI 只做语法检查，等于"能编译就算过"。
 * 这个脚本把本地能做的三层验证串起来，任何一层失败直接非零退出。
 *
 * 用法：
 *   node scripts/verify.mjs                 # 自动找宿主
 *   node scripts/verify.mjs --base D:\...\@deepseek-ai
 *   node scripts/verify.mjs --no-doctor     # 只跑语法 + 测试
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const noDoctor = argv.includes("--no-doctor");
const baseArg = argv.indexOf("--base");
const base = baseArg >= 0 ? argv[baseArg + 1] : process.env.DSH_BASE || "";

const results = [];
function step(name, fn) {
  const started = Date.now();
  const r = fn();
  results.push({ name, ...r, ms: Date.now() - started });
  return r.ok;
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: root, encoding: "utf8", ...opts });
  return { code: r.status ?? 1, out: `${r.stdout || ""}${r.stderr || ""}`.trim(), signal: r.signal };
}

// 1) 语法
step("语法检查", () => {
  const dirs = ["lib", "lib/redteam", "bin", "scripts", "test"];
  const files = [];
  for (const dir of dirs) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) continue;
    for (const name of fs.readdirSync(abs)) {
      if (name.endsWith(".js") || name.endsWith(".mjs")) files.push(path.join(abs, name));
    }
  }
  if (fs.existsSync(path.join(root, "client.js"))) files.push(path.join(root, "client.js"));
  const bad = [];
  for (const file of files) {
    const r = run(process.execPath, ["--check", file]);
    if (r.code !== 0) bad.push(`${path.relative(root, file)}: ${r.out.split("\n")[0]}`);
  }
  return { ok: bad.length === 0, detail: bad.length ? bad.join("\n") : `${files.length} 个文件通过` };
});

// 2) 测试
step("范围策略测试", () => {
  const r = run(process.execPath, ["--test"]);
  const pass = /ℹ pass (\d+)/.exec(r.out)?.[1] || "?";
  const fail = /ℹ fail (\d+)/.exec(r.out)?.[1] || "?";
  return { ok: r.code === 0, detail: `pass ${pass} / fail ${fail}` };
});

// 3) 宿主补丁体检
if (!noDoctor) {
  step("宿主补丁体检", () => {
    const args = ["scripts/host-doctor.mjs"];
    if (base) args.push("--base", base);
    const r = run(process.execPath, args);
    if (r.code === 2) return { ok: true, detail: "未定位宿主，跳过（用 --base 指定）" };
    const summary = /补丁 \/ patch: (.*)/.exec(r.out)?.[1] || "";
    const need = Number(/"#\d+ .* — (?:drifted|pending)"/.test(r.out) ? 1 : 0);
    return { ok: r.code === 0, detail: summary || r.out.split("\n")[0], warn: need > 0 };
  });
}

console.log(`验证 / verify  (root: ${root})`);
for (const r of results) {
  const mark = r.ok ? "✓" : "✗";
  console.log(`${mark} ${r.name.padEnd(12)} ${r.detail || ""}  ${r.ms}ms`);
}
const failed = results.filter((r) => !r.ok);
if (failed.length) {
  console.log(`\n${failed.length} 项失败。`);
  process.exit(1);
}
console.log("\n全部通过。下一步：node scripts/sync-profile.mjs 然后重启宿主。");
