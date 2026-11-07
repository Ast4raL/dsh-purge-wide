#!/usr/bin/env node
/**
 * 宿主快照 / host snapshot
 *
 * 把当前宿主的补丁目标文件记成一份基线（fixtures/host-<version>.json）：
 * 每个文件的大小、sha256、每项补丁的 pattern 是否命中、命中在第几行。
 *
 * 用途：宿主升级后跑一次，和旧基线对比 —— 谁变了、哪条锚点会失效，一眼可见。
 * 不存全文，只存指纹和锚点行，避免把官方代码整份搬进仓库。
 *
 * 用法：
 *   node scripts/snapshot-host.mjs --base D:\...\@deepseek-ai
 *   node scripts/snapshot-host.mjs --base ... --compare fixtures/host-0.2.0-rc.2.json
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../lib/core.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const baseArg = argv.indexOf("--base");
const cmpArg = argv.indexOf("--compare");
const base = baseArg >= 0 ? argv[baseArg + 1] : process.env.DSH_BASE || "";
const compareTo = cmpArg >= 0 ? argv[cmpArg + 1] : "";

if (!base) {
  console.log("缺少 --base（指向宿主 @deepseek-ai 目录）");
  process.exit(2);
}

function hostVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(base, "dsh", "package.json"), "utf8")).version || "unknown";
  } catch {
    return "unknown";
  }
}

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

function patternText(pattern) {
  return pattern instanceof RegExp ? pattern.source : String(pattern || "");
}

function lineOfHit(text, pattern) {
  const src = patternText(pattern);
  if (!src) return -1;
  try {
    const re = pattern instanceof RegExp ? new RegExp(pattern.source, pattern.flags.replace("g", "")) : null;
    if (re) {
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const probe = new RegExp(re.source, re.flags.replace("g", ""));
        if (probe.test(lines[i]) && lines[i].includes(src.slice(0, Math.min(24, src.length)).replace(/[\\^$.*+?()[\]{}|]/g, ""))) {
          return i + 1;
        }
      }
      const m = new RegExp(re.source, re.flags.replace("g", "m")).exec(text);
      return m ? text.slice(0, m.index).split(/\r?\n/).length : -1;
    }
    const idx = text.indexOf(src);
    return idx < 0 ? -1 : text.slice(0, idx).split(/\r?\n/).length;
  } catch {
    return -1;
  }
}

const filesMap = core.targetFiles(base);
const version = hostVersion();
const patchRows = [];
const fileRows = {};
const seen = new Set();

for (const p of core.ALL_PATCHES) {
  const keys = Array.isArray(p.file) ? p.file : [p.file];
  const hits = [];
  for (const key of keys) {
    const raw = filesMap[key];
    const paths = (Array.isArray(raw) ? raw : [raw]).filter(Boolean);
    for (const fp of paths) {
      if (!fp || !fs.existsSync(fp)) {
        hits.push({ key, path: fp || "", exists: false });
        continue;
      }
      let text = "";
      try {
        text = fs.readFileSync(fp, "utf8");
      } catch {
        hits.push({ key, path: fp, exists: true, readable: false });
        continue;
      }
      const id = fp.toLowerCase();
      if (!seen.has(id)) {
        seen.add(id);
        fileRows[path.relative(base, fp)] = { size: text.length, sha: sha256(text) };
      }
      const marks = (p.replacements || []).map(({ pattern }) => ({
        line: lineOfHit(text, pattern),
      }));
      hits.push({
        key,
        path: path.relative(base, fp),
        exists: true,
        marker: core.filePatchOutcome ? core.filePatchOutcome(text, p, fp) : "",
        hits: marks,
      });
    }
  }
  patchRows.push({ id: p.id, name: p.name, optional: Boolean(p.optional), surface: p.surfaces || [], hits });
}

const snapshot = {
  host: version,
  base,
  takenAt: new Date().toISOString(),
  files: fileRows,
  patches: patchRows,
};

const outDir = path.join(root, "fixtures");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `host-${version}.json`);
fs.writeFileSync(outFile, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
console.log(`✓ 快照 ${outFile}`);
console.log(`  宿主 ${version} · 文件 ${Object.keys(fileRows).length} 个 · 补丁 ${patchRows.length} 项`);

if (compareTo) {
  const old = JSON.parse(fs.readFileSync(path.resolve(root, compareTo), "utf8"));
  console.log(`\n对比基线 ${old.host}:`);
  const changed = [];
  for (const [rel, info] of Object.entries(fileRows)) {
    const prev = old.files?.[rel];
    if (!prev) changed.push({ rel, kind: "新增文件" });
    else if (prev.sha !== info.sha) changed.push({ rel, kind: "内容变化" });
  }
  for (const rel of Object.keys(old.files || {})) {
    if (!fileRows[rel]) changed.push({ rel, kind: "文件消失" });
  }
  if (!changed.length) console.log("  指纹完全一致。");
  for (const c of changed) console.log(`  [${c.kind}] ${c.rel}`);

  const lost = [];
  for (const p of patchRows) {
    const prev = (old.patches || []).find((x) => x.id === p.id);
    if (!prev) continue;
    // 主判据：升级前是 applied，升级后不是 —— 锚点被宿主改掉了。
    for (let i = 0; i < p.hits.length; i += 1) {
      const before = (prev.hits || [])[i];
      const now = p.hits[i];
      if (!before || !now) continue;
      if (before.marker === "applied" && now.marker !== "applied") {
        lost.push(`#${p.id} ${p.name} → ${now.key} ${now.path || ""} (${before.marker} → ${now.marker || "?"})`);
      }
    }
  }
  if (lost.length) {
    console.log(`\n  ⚠ 这些补丁在升级后掉出 applied：`);
    for (const l of lost) console.log(`    ${l}`);
    console.log(`  下一步：npm run doctor 看候选行，再补 pattern。`);
  }
}
