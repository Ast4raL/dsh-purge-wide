#!/usr/bin/env node
/**
 * 宿主升级体检 / host doctor
 *
 * 用途：宿主（@deepseek-ai/*）升级后跑一次，回答三个问题：
 *   1. 86 项补丁现在各是什么状态（applied / pending / drifted / na）
 *   2. 哪些补丁的锚点已经对不上（drifted / pending）
 *   3. 对不上的那些，宿主文件里最像的位置在哪 —— 直接给出候选行号，省掉人肉翻源码
 *
 * 为什么需要它：上游 1.1.87 删掉了 test/ 目录，CI 只做语法检查。补丁 pattern 一旦
 * 因为宿主改版失效，唯一提示就是状态页一个红点，没有任何"新锚点可能在哪"的线索。
 *
 * 用法：
 *   node scripts/host-doctor.mjs                       # 自动解析宿主
 *   node scripts/host-doctor.mjs --base D:\...\@deepseek-ai
 *   node scripts/host-doctor.mjs --json                # 机器可读
 */
import fs from "node:fs";
import path from "node:path";
import * as core from "../lib/core.js";

const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const baseArg = argv.indexOf("--base");
const base = baseArg >= 0 ? argv[baseArg + 1] : "";

function resolveBase() {
  if (base) return base;
  try {
    const state = core.targetFiles ? null : null;
    void state;
  } catch {
    /* 忽略：gatherState 在无宿主环境会抛 */
  }
  try {
    const files = core.targetFiles("", core.findDshHome ? core.findDshHome() : undefined);
    const any = Object.values(files).flat().filter(Boolean)[0];
    if (any) return path.resolve(any, "..", "..");
  } catch {
    /* 落到下面的提示 */
  }
  return "";
}

const aiBase = resolveBase();
if (!aiBase) {
  console.log("没有定位到宿主 @deepseek-ai。用 --base 指一下，例如：");
  console.log("  node scripts/host-doctor.mjs --base D:\\30_apps\\agent\\deepseekharness\\resources\\app\\dsh\\node_modules\\@deepseek-ai");
  process.exit(2);
}

const patches = core.ALL_PATCHES;
const status = await core.patchStatus(aiBase, patches);
const files = core.targetFiles(aiBase, (() => { try { return core.findDshHome(); } catch { return undefined; } })());

function keysOf(p) {
  return Array.isArray(p.file) ? p.file : [p.file];
}
function pathsOfFileMap(map, key) {
  const hit = map[key];
  if (!hit) return [];
  return Array.isArray(hit) ? hit.filter(Boolean) : [hit];
}
/** 把 pattern 拆成几个"能当搜索键"的片段：够长、去正则元字符。 */
function tokensOf(patch) {
  const out = [];
  for (const { pattern } of patch.replacements || []) {
    const text = pattern instanceof RegExp ? pattern.source : String(pattern || "");
    const cleaned = text
      .replace(/\\[nrt]/g, " ")
      .replace(/\(\?<[^>]*>/g, " ")
      .replace(/[\\^$.*+?()[\]{}|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    for (const part of cleaned.split(" ")) {
      if (part.length >= 8 && !out.includes(part)) out.push(part);
    }
  }
  return out.slice(0, 6);
}

/** 在文件里找"命中 token 最多"的行窗口。 */
function findCandidates(file, tokens, limit = 3) {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const lines = text.split(/\r?\n/);
  const wanted = tokens.map((t) => t.toLowerCase());
  const scored = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].toLowerCase();
    if (!line.trim()) continue;
    let score = 0;
    for (const t of wanted) if (line.includes(t)) score += 1;
    if (score > 0) scored.push({ line: i + 1, score, text: lines[i].trim().slice(0, 160) });
  }
  scored.sort((a, b) => b.score - a.score || a.line - b.line);
  return scored.slice(0, limit);
}

const report = [];
for (const p of patches) {
  const st = status[p.id];
  const row = { id: p.id, name: p.name, status: st, candidates: [] };
  if (st === "applied" || st === "na" || st === "skipped") {
    report.push(row);
    continue;
  }
  const tokens = tokensOf(p);
  for (const key of keysOf(p)) {
    for (const fp of pathsOfFileMap(files, key)) {
      // 只在宿主侧找候选；profile 里的重复副本不重复报
      if (!fp || !fs.existsSync(fp)) continue;
      if (fp.toLowerCase().includes("\\profiles\\")) continue;
      const found = findCandidates(fp, tokens);
      if (found.length) row.candidates.push({ file: fp, hits: found });
    }
  }
  report.push(row);
}

const counts = report.reduce((acc, r) => {
  acc[r.status] = (acc[r.status] || 0) + 1;
  return acc;
}, {});

if (asJson) {
  console.log(JSON.stringify({ aiBase, counts, report }, null, 2));
  process.exit(0);
}

console.log(`宿主 / base : ${aiBase}`);
console.log(`补丁 / patch: ${patches.length} 项 → ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
const bad = report.filter((r) => !["applied", "na", "skipped"].includes(r.status));
if (!bad.length) {
  console.log("\n全部命中，没有需要重写锚点的补丁。");
  process.exit(0);
}

console.log(`\n需要处理 ${bad.length} 项：\n`);
for (const r of bad) {
  console.log(`#${r.id} ${r.name} — ${r.status}`);
  if (!r.candidates.length) {
    console.log("   （宿主里没找到任何近似片段：可能是文件布局变了，或这版宿主确实没有该结构）");
    continue;
  }
  for (const c of r.candidates) {
    console.log(`   ${c.file}`);
    for (const h of c.hits) console.log(`     L${h.line} [${h.score} 个片段] ${h.text}`);
  }
  console.log("");
}
console.log("下一步：按候选行确认宿主新写法 → 给对应补丁追加一条 replacements pattern（保留旧 pattern）→ npm test → sync-profile。");
