/** 按补丁层统计 0.2.0-rc.2 → 0.2.1-rc.5 的锚点稳定性。 */
import fs from "node:fs";
import path from "node:path";
import * as core from "../lib/core.js";

const A = "D:\\30_apps\\agent\\deepseekharness\\resources\\app\\dsh\\node_modules\\@deepseek-ai";
const B = "C:\\Users\\AstraL\\AppData\\Local\\Temp\\dsh-rc5\\node_modules\\@deepseek-ai";

function outcome(patch, base) {
  const map = core.targetFiles(base);
  const keys = Array.isArray(patch.file) ? patch.file : [patch.file];
  const rows = [];
  for (const key of keys) {
    const raw = map[key];
    const paths = (Array.isArray(raw) ? raw : [raw]).filter(Boolean);
    if (!paths.length) {
      rows.push("no-key");
      continue;
    }
    for (const fp of paths) {
      if (!fp || !fs.existsSync(fp)) {
        rows.push("no-file");
        continue;
      }
      let text = "";
      try {
        text = fs.readFileSync(fp, "utf8");
      } catch {
        rows.push("unreadable");
        continue;
      }
      rows.push(core.filePatchOutcome(text, patch, fp));
    }
  }
  if (rows.includes("applied")) return "applied";
  if (rows.includes("pending")) return "pending";
  if (rows.includes("drifted")) return "drifted";
  if (rows.some((r) => r.startsWith("no-"))) return "no-file";
  return rows[0] || "unknown";
}

const byLayer = {};
for (const p of core.ALL_PATCHES) {
  const a = outcome(p, A);
  const b = outcome(p, B);
  const layer = p.layer || "?";
  byLayer[layer] ||= { total: 0, both: 0, lost: [], newOnly: [] };
  const rec = byLayer[layer];
  rec.total += 1;
  const okA = a === "applied" || a === "pending";
  const okB = b === "applied" || b === "pending";
  if (okA && okB) rec.both += 1;
  else if (okA && !okB) rec.lost.push(`#${p.id} ${p.name} (B=${b})`);
  else if (!okA && okB) rec.newOnly.push(`#${p.id} ${p.name} (A=${a})`);
}

console.log("层 / layer           总数  两侧命中  升级会断  说明");
for (const [layer, r] of Object.entries(byLayer)) {
  console.log(
    `${layer.padEnd(18)} ${String(r.total).padStart(4)} ${String(r.both).padStart(8)} ${String(r.lost.length).padStart(9)}  ${r.lost.length ? r.lost.join(" | ") : ""}`,
  );
}
const totalLost = Object.values(byLayer).reduce((n, r) => n + r.lost.length, 0);
console.log(`\n合计升级会断 ${totalLost} 项`);
