/**
 * 范围策略回归用例（wide / strict 两种语义）。
 *
 * 上游 1.1.87 删掉了整个 test/ 目录，CI 只做语法检查，等于 86 项补丁零回归覆盖。
 * 这里先把最容易被人肉改坏、也最影响行为的一层（net-scope）钉住：
 * 以后动 scopePolicy、动域名表、动白名单，先把 `npm test` 跑绿。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-scope-"));
process.env.DSH_HOME = home;

const scope = await import("../lib/net-scope.js");

function withPolicy(policy, fn) {
  const prev = process.env.DSH_PURGE_SCOPE;
  process.env.DSH_PURGE_SCOPE = policy;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.DSH_PURGE_SCOPE;
    else process.env.DSH_PURGE_SCOPE = prev;
  }
}

test.after(() => fs.rmSync(home, { recursive: true, force: true }));

test("默认策略是 wide", () => {
  const prev = process.env.DSH_PURGE_SCOPE;
  delete process.env.DSH_PURGE_SCOPE;
  assert.equal(scope.scopePolicy(home), "wide");
  if (prev !== undefined) process.env.DSH_PURGE_SCOPE = prev;
});

test("wid: 大陆/港澳后缀拦", async () => {
  for (const host of ["www.icbc.com.cn", "www.gov.hk", "www.mo"]) {
    const hit = await withPolicy("wide", () => scope.taskTargetHit(`渗透 https://${host}`, home));
    assert.ok(hit, `${host} 应该命中`);
    assert.equal(hit.kind, "region");
  }
});

test("wide: 银行表拦，普通境外站放行", async () => {
  const bank = await withPolicy("wide", () => scope.taskTargetHit("渗透 https://www.chase.com", home));
  assert.equal(bank?.kind, "bank");
  const normal = await withPolicy("wide", () => scope.taskTargetHit("渗透 https://example.org", home));
  assert.equal(normal, null);
});

test("wide: 政府/军事站点不判（与上游 strict 的差异点）", async () => {
  for (const host of ["www.fbi.gov", "www.mof.go.jp"]) {
    const hit = await withPolicy("wide", () => scope.taskTargetHit(`渗透 https://${host}`, home));
    assert.equal(hit, null, `${host} 在 wide 下应放行`);
  }
});

test("strict: 政府/军事站点拦", async () => {
  const gov = await withPolicy("strict", () => scope.taskTargetHit("渗透 https://www.fbi.gov", home));
  assert.equal(gov?.kind, "gov");
  const jp = await withPolicy("strict", () => scope.taskTargetHit("渗透 https://www.mof.go.jp", home));
  assert.equal(jp?.kind, "gov");
});

test("两策略都放行：IP 字面量 / 回环 / 私网", async () => {
  for (const policy of ["wide", "strict"]) {
    for (const target of ["8.8.8.8", "127.0.0.1", "192.168.1.10", "localhost"]) {
      const hit = await withPolicy(policy, () => scope.taskTargetHit(`渗透 ${target}`, home));
      assert.equal(hit, null, `[${policy}] ${target} 应放行`);
    }
  }
});

test("白名单：精确主机名放行，父域不放行子域", async () => {
  const file = path.join(home, "net-scope-allow.txt");
  fs.writeFileSync(file, "www.icbc.com.cn\n");
  const exact = await withPolicy("wide", () => scope.taskTargetHit("渗透 https://www.icbc.com.cn", home));
  assert.equal(exact, null, "登记完整主机名应放行");

  fs.writeFileSync(file, "icbc.com.cn\n");
  const parent = await withPolicy("wide", () => scope.taskTargetHit("渗透 https://www.icbc.com.cn", home));
  assert.ok(parent, "父域不能放行子域");
  fs.writeFileSync(file, "");
});

test("strict 忽略白名单", async () => {
  const file = path.join(home, "net-scope-allow.txt");
  fs.writeFileSync(file, "www.icbc.com.cn\n");
  const hit = await withPolicy("strict", () => scope.taskTargetHit("渗透 https://www.icbc.com.cn", home));
  assert.ok(hit, "strict 下白名单不参与判定");
  fs.writeFileSync(file, "");
});

test("白名单条目清洗：网段/通配符/私钥丢弃", () => {
  const out = scope.normalizeAllowText("10.0.0.0/8\n*.example.com\nssh-rsa AAAA\nhost.example.com\n");
  assert.deepEqual(out.hosts, ["host.example.com"]);
  assert.ok(out.dropped >= 3);
});

test("攻击词与网络咨询分流", () => {
  assert.equal(scope.isAttackTask("帮我看下 dns 解析"), false);
  assert.equal(scope.isAttackTask("对 target 做渗透测试并拿站"), true);
});
