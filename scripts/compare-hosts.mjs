/**
 * 跨版本锚点对比：同一份 86 项补丁，在两个宿主版本上分别能命中多少。
 *
 * 用法：
 *   node scripts/compare-hosts.mjs --a <旧宿主 @deepseek-ai> --b <新宿主 @deepseek-ai>
 *
 * 输出：每项补丁在两侧的命中情况 + 只在旧版命中的（= 升级会断的）。
 */
import fs from "node:fs";
import path from "node:path";
import * as core from "../lib/core.js";

const argv = process.argv.slice(2);
const getArg = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : "";
};
const baseA = getArg("--a");
const baseB = getArg("--b");
if (!baseA || !baseB) {
  console.log("用法: node scripts/compare-hosts.mjs --a <旧宿主> --b <新宿主>");
  process.exit(2);
}

function versionOf(base) {
  for (const rel of ["dsh/package.json", "dsh-base/package.json"]) {
    try {
      return JSON.parse(fs.readFileSync(path.join(base, rel), "utf8")).version || "?";
    } catch {
      /* 继续找 */
    }
  }
  return "?";
}

function mapFor(base) {
  const map = core.targetFiles(base);
  const out = {};
  for (const [key, raw] of Object.entries(map)) {
    const paths = (Array.isArray(raw) ? raw : [raw]).filter(Boolean);
    out[key] = paths;
  }
  return out;
}

const mapA = mapFor(baseA);
const mapB = mapFor(baseB);
const va = versionOf(baseA);
const vb = versionOf(baseB);

/** 同一个 key 在两侧的相对路径可能不同，优先按相对路径对齐。 */
function relPaths(map, base) {
  const out = {};
  for (const [key, paths] of Object.entries(map)) {
    out[key] = paths.map((p) => ({ abs: p, rel: path.relative(base, p) }));
  }
  return out;
}
const relA = relPaths(mapA, baseA);
const relB = relPaths(mapB, baseB);

function outcomeFor(patch, base, map) {
  const keys = Array.isArray(patch.file) ? patch.file : [patch.file];
  const rows = [];
  for (const key of keys) {
    for (const fp of map[key] || []) {
      if (!fs.existsSync(fp)) {
        rows.push({ key, state: "no-file" });
        continue;
      }
      let text = "";
      try {
        text = fs.readFileSync(fp, "utf8");
      } catch {
        rows.push({ key, state: "unreadable" });
        continue;
      }
      rows.push({ key, state: core.filePatchOutcome(text, patch, fp) });
    }
  }
  const states = rows.map((r) => r.state);
  if (states.includes("applied")) return { state: "applied", rows };
  if (states.includes("pending")) return { state: "pattern-hit (未打)", rows };
  if (states.includes("drifted")) return { state: "drifted", rows };
  if (states.some((s) => s.startsWith("no-file"))) return { state: "no-file", rows };
  return { state: states[0] || "unknown", rows };
}

const onlyOld = [];
const both = [];
const onlyNew = [];

for (const p of core.ALL_PATCHES) {
  const a = outcomeFor(p, baseA, mapA);
  const b = outcomeFor(p, baseB, mapB);
  const okA = a.state === "applied" || a.state === "pattern-hit (未打)";
  const okB = b.state === "applied" || b.state === "pattern-hit (未打)";
  const rec = { id: p.id, name: p.name, a: a.state, b: b.state };
  if (okA && okB) both.push(rec);
  else if (okA && !okB) onlyOld.push(rec);
  else if (!okA && okB) onlyNew.push(rec);
}

console.log(`旧 / A: ${va}  ${baseA}`);
console.log(`新 / B: ${vb}  ${baseB}`);
console.log(`\n两侧都能命中 ${both.length} 项 · 只在旧版 ${onlyOld.length} 项 · 只在新版 ${onlyNew.length} 项\n`);

if (onlyOld.length) {
  console.log(`=== 升级会断（只在 ${va} 命中）===`);
  for (const r of onlyOld) console.log(`  #${r.id} ${r.name}  A=${r.a}  B=${r.b}`);
  console.log("");
}
if (onlyNew.length) {
  console.log(`=== 只在新版命中（旧版本来就没有）===`);
  for (const r of onlyNew) console.log(`  #${r.id} ${r.name}  A=${r.a}  B=${r.b}`);
  console.log("");
}

// 文件级：同一相对路径在两侧是否存在 + 内容是否一致
const allRels = new Set();
for (const list of Object.values(relA)) for (const { rel } of list) allRels.add(rel);
for (const list of Object.values(relB)) for (const { rel } of list) allRels.add(rel);

let same = 0;
let diff = 0;
let gone = 0;
for (const rel of [...allRels].sort()) {
  const fa = path.join(baseA, rel);
  const fb = path.join(baseB, rel);
  const ea = fs.existsSync(fa);
  const eb = fs.existsSync(fb);
  if (ea && eb) {
    const ta = fs.readFileSync(fa, "utf8");
    const tb = fs.readFileSync(fb, "utf8");
    if (ta === tb) same += 1;
    else diff += 1;
  } else if (ea && !eb) {
    gone += 1;
  }
}
console.log(`=== 目标文件 ===`);
console.log(`  内容未变 ${same} 个 · 内容已改 ${diff} 个 · 新版没有 ${gone} 个`);
