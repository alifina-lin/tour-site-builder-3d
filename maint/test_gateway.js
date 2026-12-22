// 閘道（Gateway.gs）的單元測試：用假的 Google／myai168／Apps Script 服務，不連網路。
// 用法：node maint/test_gateway.js
const fs = require("fs"), vm = require("vm"), crypto = require("crypto"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "relay/Gateway.gs"), "utf8");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const CID = "client-123.apps.googleusercontent.com";

function make(opts = {}) {
  const store = Object.assign({ GOOGLE_CLIENT_ID: CID, MYAI168_KEY: "k" }, opts.props || {});
  const cacheStore = {}; const calls = { tokeninfo: 0, ai: [] };
  let now = opts.now || new Date("2026-12-22T03:00:00Z");
  const tokens = opts.tokens || {};
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in store ? store[k] : null), setProperty: (k, v) => { store[k] = v }, deleteProperty: k => { delete store[k] }, getProperties: () => Object.assign({}, store) }) },
    CacheService: { getScriptCache: () => ({ get: k => cacheStore[k] || null, put: (k, v) => { cacheStore[k] = v } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ s, setMimeType() { return this } }) },
    Utilities: { DigestAlgorithm: { SHA_256: "sha256" }, Charset: { UTF_8: 1 },
      computeDigest: (a, s) => [...crypto.createHash("sha256").update(s).digest()].map(b => b > 127 ? b - 256 : b),
      formatDate: (d) => d.toISOString().slice(0, 10).replace(/-/g, "") },
    UrlFetchApp: { fetch: (url, o) => {
      if (url.startsWith("https://oauth2.googleapis.com/tokeninfo")) {
        calls.tokeninfo++; const t = decodeURIComponent(url.split("id_token=")[1]); const info = tokens[t];
        return info ? { getResponseCode: () => 200, getContentText: () => JSON.stringify(info) } : { getResponseCode: () => 400, getContentText: () => "{}" };
      }
      const body = JSON.parse(o.payload); calls.ai.push(body);
      if (opts.aiHandler) return opts.aiHandler(body);
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ content: [{ type: "text", text: "回覆" }], usage: { input_tokens: 5, output_tokens: 2 }, stop_reason: "end_turn" }) };
    } },
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [now])) } static now() { return now.getTime() } },
    JSON, Math, parseInt, String, Array, encodeURIComponent, decodeURIComponent, Object,
  };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  const call = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).s);
  return { call, store, calls, setNow: d => { now = d } };
}
const tok = (n) => "T".repeat(110) + n; // 夠長的假憑證
const exp = (m, base) => String(Math.floor((base || new Date("2026-12-22T03:00:00Z")).getTime() / 1000) + m * 60);
const good = (email, extra) => Object.assign({ aud: CID, iss: "https://accounts.google.com", exp: exp(30), email, email_verified: "true" }, extra || {});
const msg = [{ role: "system", content: "s" }, { role: "user", content: "hi" }];

(function () {
  let g = make({ props: { GOOGLE_CLIENT_ID: "" } });
  ok(g.call({ tool: "tour3d", id_token: tok(1) }).error === "not_configured", "沒設定 GOOGLE_CLIENT_ID：一律拒絕（fail closed）");
  g = make();
  ok(g.call({ tool: "nope", id_token: tok(1), model: "haiku", messages: msg }).error === "bad_tool", "未登記的工具代號：拒絕");
  ok(g.call({ tool: "tour3d", model: "haiku", messages: msg }).error === "auth_required", "沒有憑證：要求登入");
  ok(g.call({ tool: "tour3d", id_token: "short", model: "haiku", messages: msg }).error === "auth_required", "憑證格式不對：要求登入");
  ok(g.call({ tool: "tour3d", id_token: tok(9), model: "haiku", messages: msg }).error === "auth_invalid" && g.calls.ai.length === 0, "Google 說憑證無效：拒絕，沒有呼叫 AI");
})();

(function () {
  const tokens = {
    [tok(1)]: good("amy@g.nccu.edu.tw"), [tok(2)]: good("bob@mail2.nccu.tw"), [tok(3)]: good("eve@gmail.com"),
    [tok(4)]: good("amy@g.nccu.edu.tw", { aud: "other-client" }), [tok(5)]: good("amy@g.nccu.edu.tw", { email_verified: "false" }),
    [tok(6)]: good("amy@g.nccu.edu.tw", { exp: exp(-5) }), [tok(7)]: good("amy@g.nccu.edu.tw", { iss: "https://evil.example" }),
    [tok(8)]: good("amy@evil-g.nccu.edu.tw.attacker.com"), [tok(10)]: good("AMY@G.NCCU.EDU.TW")
  };
  const g = make({ tokens });
  const run = (n, model) => g.call({ tool: "tour3d", id_token: tok(n), model: model || "haiku", messages: msg });
  ok(run(1).ok === true && run(1).text === "回覆", "g.nccu.edu.tw 帳號：放行並得到 AI 回覆");
  ok(run(2).ok === true, "mail2.nccu.tw 帳號：放行");
  ok(run(10).ok === true, "大小寫不同的 email 也放行（轉小寫比對）");
  ok(run(3).error === "domain_not_allowed", "gmail.com 帳號：拒絕");
  ok(run(4).error === "auth_invalid", "給別的服務用的憑證（aud 不符）：拒絕");
  ok(run(5).error === "auth_invalid", "email 未驗證：拒絕");
  ok(run(6).error === "auth_invalid", "已過期：拒絕");
  ok(run(7).error === "auth_invalid", "簽發者不是 Google：拒絕");
  ok(run(8).error === "domain_not_allowed", "網域只是長得像（後面接別的網域）：拒絕");
  ok(run(1, "opus").error === "bad_model", "不在該工具允許名單的模型（opus）：拒絕");
  const before = g.calls.tokeninfo; run(1); run(1);
  ok(g.calls.tokeninfo === before, "同一張憑證短時間內重複使用：不再向 Google 查詢（快取）");
  const p = g.call({ tool: "tour3d", id_token: tok(1), action: "ping" });
  ok(p.ok && p.pong && p.user === "am***@g.nccu.edu.tw" && !JSON.stringify(p).includes("amy@"), "ping：回傳遮罩後的使用者，不洩漏完整 email");
})();

(function () {
  const tokens = { [tok(1)]: good("amy@g.nccu.edu.tw"), [tok(2)]: good("bob@g.nccu.edu.tw") };
  const g = make({ tokens });
  const run = n => g.call({ tool: "tour3d", id_token: tok(n), model: "sonnet", messages: msg });
  for (let i = 0; i < 20; i++) run(1);
  const r = run(1);
  ok(r.error === "user_limit" && r.message.includes("20"), "每人每天 20 次：第 21 次被擋並說明上限");
  ok(run(2).ok === true, "另一個人不受影響");
  const keys = Object.keys(g.store).join(",");
  ok(!keys.includes("amy") && !keys.includes("nccu") && Object.keys(g.store).filter(k => k.startsWith("u_")).every(k => /^u_tour3d_[0-9a-f]{16}$/.test(k)), "只存加鹽雜湊的計數，不存 email");
  g.setNow(new Date("2026-12-23T03:00:00Z"));
  tokens[tok(3)] = good("amy@g.nccu.edu.tw", { exp: exp(30, new Date("2026-12-23T03:00:00Z")) });  // 新的一天用新的憑證（快取本來就只有幾分鐘）
  ok(run(3).ok === true && Object.keys(g.store).filter(k => k.startsWith("u_")).length === 1, "隔天：計數歸零，前一天的紀錄被清掉");
})();

(function () {
  const tokens = { [tok(1)]: good("amy@g.nccu.edu.tw"), [tok(2)]: good("bob@g.nccu.edu.tw") };
  const g = make({ tokens, props: { GLOBAL_DAILY_LIMIT: "3" } });
  const run = n => g.call({ tool: "tour3d", id_token: tok(n), model: "haiku", messages: msg });
  run(1); run(1); run(2);
  ok(run(2).error === "daily_limit", "全部使用者加總上限：到了就擋");
})();

(function () {
  const tokens = { [tok(1)]: good("amy@g.nccu.edu.tw") };
  const seq = []; const g = make({ tokens, aiHandler: b => { seq.push(b.thinking ? b.thinking.type : "none");
    return b.thinking && b.thinking.type === "between_tools" ? { getResponseCode: () => 400, getContentText: () => '{"error":{"message":"thinking not supported"}}' }
      : { getResponseCode: () => 200, getContentText: () => JSON.stringify({ content: [{ type: "text", text: "好" }], stop_reason: "end_turn" }) } } });
  const r = g.call({ tool: "tour3d", id_token: tok(1), model: "haiku", messages: msg });
  ok(r.ok && seq.join(">") === "between_tools>disabled", "思考設定被拒時自動換寫法重試");
  const sys = g.calls.ai[g.calls.ai.length - 1];
  ok(sys.system === "s" && sys.messages.length === 1 && sys.model === "claude-haiku-5-5", "system 訊息轉成 Anthropic 格式、模型代號對照正確");
  const g2 = make({ tokens, aiHandler: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ content: [{ type: "thinking" }], usage: { input_tokens: 9, output_tokens: 12000 }, stop_reason: "max_tokens" }) }) });
  const e = g2.call({ tool: "tour3d", id_token: tok(1), model: "haiku", messages: msg });
  ok(e.error === "empty" && e.message.includes("max_tokens") && e.message.includes("thinking"), "只有 thinking：回報診斷資訊");
  const big = g.call({ tool: "tour3d", id_token: tok(1), model: "haiku", messages: [{ role: "user", content: "字".repeat(600001) }] });
  ok(big.error === "too_long", "超過該工具的長度上限：拒絕");
})();
console.log(fails ? "\n失敗 " + fails + " 項" : "\n失敗： 無"); process.exit(fails ? 1 : 0);
