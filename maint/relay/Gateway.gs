/**
 * NCCU AI 閘道（Google Apps Script 網頁應用程式）— 共用版
 *
 * 多個工具／頁面共用同一個閘道：
 *   1. 驗證呼叫者的 Google 登入憑證（ID token）：真的、給本閘道用的、未過期、email 已驗證、網域在允許名單內。
 *   2. 依「工具代號」套用各自的限額、模型與長度上限，並限制每人每天次數。
 *   3. 帶著金鑰轉給 myai168，再把答案傳回去。金鑰只存在 Script 屬性，不會出現在 HTML 或 GitHub。
 *
 * 新增一個工具：在下面的 TOOLS 加一行（代號、每人每天次數、可用模型、長度上限），重新部署即可。
 * 部署與設定步驟見 references/Google登入與閘道設定說明.md。
 *
 * 需要設定的「指令碼屬性」：
 *   MYAI168_KEY       必填。myai168 的 API 金鑰。
 *   GOOGLE_CLIENT_ID  必填。Google Cloud 的 OAuth 用戶端 ID（公開值，不是祕密）。
 *   ALLOWED_DOMAINS   選填。允許登入的 email 網域，逗號分隔；預設 g.nccu.edu.tw,mail2.nccu.tw。
 *   GLOBAL_DAILY_LIMIT 選填。全部工具加總每天上限，預設 400。
 *
 * 隱私：本程式不記錄、不儲存文件內容與 AI 回覆。只累計次數，而且是「email 加鹽後的雜湊」對應次數，
 * 不存 email 本身；隔天會清掉前一天的計數。請不要在這裡加上 Logger.log / console.log 輸出內容或 email。
 */

var API_BASE = 'https://www.myai168.com/nccu/api/anthropic/v1';
var ANTHROPIC_VERSION = '2023-06-01';

var MODELS = {
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5'
};

// 工具登記表：代號 → 限制。頁面送來的 tool 不在這裡就一律拒絕。
var TOOLS = {
  tour3d: { name: '3D導覽網站小幫手', perUser: 20, models: ['sonnet', 'haiku'], maxChars: 600000, maxOut: 12000 }
};

var DEFAULT_DOMAINS = 'g.nccu.edu.tw,mail2.nccu.tw';
var DEFAULT_GLOBAL_LIMIT = 400;
var TOKENINFO = 'https://oauth2.googleapis.com/tokeninfo?id_token=';

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var props = PropertiesService.getScriptProperties();
    var clientId = props.getProperty('GOOGLE_CLIENT_ID');
    var key = props.getProperty('MYAI168_KEY');
    if (!clientId || !key) return out_(err_('not_configured', '閘道還沒設定完成（GOOGLE_CLIENT_ID 或 MYAI168_KEY）。'));

    var tool = TOOLS[req.tool];
    if (!tool) return out_(err_('bad_tool', '這個工具沒有登記在閘道上。'));

    var auth = verify_(req.id_token, clientId, domains_(props));
    if (!auth.ok) return out_(auth);

    if (req.action === 'ping') return out_({ ok: true, pong: true, tool: req.tool, user: mask_(auth.email), perUser: tool.perUser });

    if (tool.models.indexOf(req.model) < 0 || !MODELS[req.model]) return out_(err_('bad_model', '不支援的模型選項。'));

    var msgs = req.messages;
    if (!Array.isArray(msgs) || !msgs.length || msgs.length > 12) return out_(err_('bad_messages', '訊息格式不正確。'));
    var total = 0, clean = [];
    for (var i = 0; i < msgs.length; i++) {
      var m = msgs[i];
      if (!m || ['system', 'user', 'assistant'].indexOf(m.role) < 0 || typeof m.content !== 'string') return out_(err_('bad_messages', '訊息格式不正確。'));
      total += m.content.length;
      clean.push({ role: m.role, content: m.content });
    }
    if (total > tool.maxChars) return out_(err_('too_long', '文字太長（' + total + ' 字，上限 ' + tool.maxChars + '）。請縮短或分段。'));

    var globalLimit = parseInt(props.getProperty('GLOBAL_DAILY_LIMIT'), 10) || DEFAULT_GLOBAL_LIMIT;
    var q = bump_(props, uid_(auth.email, clientId), req.tool, tool.perUser, globalLimit);
    if (q === 'user') return out_(err_('user_limit', '你今天用 ' + tool.name + ' 的次數已達上限（每人每天 ' + tool.perUser + ' 次），明天再試。'));
    if (q === 'global') return out_(err_('daily_limit', '今天全部使用者的總次數已達上限，明天再試。'));

    var maxTokens = Math.min(parseInt(req.max_tokens, 10) || 8000, tool.maxOut);
    var system = '', chat = [];
    for (var k = 0; k < clean.length; k++) {
      if (clean[k].role === 'system') system += (system ? '\n\n' : '') + clean[k].content; else chat.push(clean[k]);
    }
    if (!chat.length || chat[0].role !== 'user') return out_(err_('bad_messages', '訊息格式不正確。'));
    var payload = { model: MODELS[req.model], max_tokens: maxTokens, messages: chat };
    if (system) payload.system = system;

    // 不要讓模型把輸出額度花在「思考」上（否則會只剩 thinking、沒有文字）。不同模型關閉思考的寫法不同，依序嘗試。
    var thinkModes = [{ type: 'between_tools' }, { type: 'disabled' }, null];
    var res, code, body;
    for (var tm = 0; tm < thinkModes.length; tm++) {
      if (thinkModes[tm]) payload.thinking = thinkModes[tm]; else delete payload.thinking;
      res = UrlFetchApp.fetch(API_BASE + '/messages', {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });
      code = res.getResponseCode(); body = res.getContentText();
      if (!(code === 400 && body.indexOf('thinking') >= 0)) break;
    }
    if (code === 402) return out_(err_('no_credit', 'AI 服務的點數不足。'));
    if (code === 401 || code === 403) return out_(err_('auth', 'AI 服務拒絕了這把金鑰（請檢查 MYAI168_KEY 或該金鑰的額度上限）。'));
    if (code !== 200) return out_({ ok: false, error: 'upstream', message: 'AI 服務回應錯誤（HTTP ' + code + '）：' + String(body).slice(0, 300), status: code });
    var j = JSON.parse(body), text = '';
    var parts = (j && j.content) || [];
    for (var n = 0; n < parts.length; n++) if (parts[n] && parts[n].type === 'text') text += parts[n].text;
    if (!text) {
      var types = []; for (var q2 = 0; q2 < parts.length; q2++) types.push(parts[q2] && parts[q2].type);
      var u = j.usage || {};
      return out_(err_('empty', 'AI 沒有回傳文字內容（結束原因：' + (j.stop_reason || '無') + '；輸入 ' + (u.input_tokens || '?') + '、輸出 ' + (u.output_tokens || '?') + ' tokens；內容類型：' + (types.join(',') || '空') + '）。可以再按一次重試，或換一個模型。'));
    }
    return out_({ ok: true, text: text, usage: j.usage || null, finish: j.stop_reason === 'max_tokens' ? 'length' : (j.stop_reason || '') });
  } catch (err) {
    // 只回報錯誤類型，不回傳或記錄任何文件內容
    return out_(err_('exception', '閘道發生錯誤：' + String(err && err.message || err).slice(0, 120)));
  }
}

function doGet() {
  return out_({ ok: true, service: 'nccu-ai-gateway' });
}

/* ───── 驗證 Google 登入憑證 ───── */
function domains_(props) {
  var raw = props.getProperty('ALLOWED_DOMAINS') || DEFAULT_DOMAINS;
  return raw.split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(function (s) { return s; });
}

function verify_(token, clientId, allowed) {
  if (!token || typeof token !== 'string' || token.length < 100 || token.length > 4096) return err_('auth_required', '請先用政大的 Google 帳號登入。');
  var cache = CacheService.getScriptCache();
  var ck = 'tok_' + hash_(token).slice(0, 40);
  var hit = cache.get(ck);
  var info = null;
  if (hit) { info = JSON.parse(hit); }
  else {
    var r = UrlFetchApp.fetch(TOKENINFO + encodeURIComponent(token), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return err_('auth_invalid', '登入已過期或無效，請重新登入。');
    info = JSON.parse(r.getContentText());
    var exp = parseInt(info.exp, 10) || 0;
    var ttl = Math.min(300, exp - Math.floor(Date.now() / 1000));
    if (ttl > 5) cache.put(ck, JSON.stringify({ aud: info.aud, iss: info.iss, exp: info.exp, email: info.email, email_verified: info.email_verified }), ttl);
  }
  if (info.aud !== clientId) return err_('auth_invalid', '這張登入憑證不是給本服務用的。');
  if (['accounts.google.com', 'https://accounts.google.com'].indexOf(info.iss) < 0) return err_('auth_invalid', '登入憑證的簽發者不正確。');
  if ((parseInt(info.exp, 10) || 0) <= Math.floor(Date.now() / 1000)) return err_('auth_invalid', '登入已過期，請重新登入。');
  if (String(info.email_verified) !== 'true' || !info.email) return err_('auth_invalid', '這個帳號的 email 尚未驗證。');
  var email = String(info.email).toLowerCase();
  var at = email.lastIndexOf('@');
  if (at < 1 || allowed.indexOf(email.slice(at + 1)) < 0) return err_('domain_not_allowed', '只有政大的 Google 帳號（' + allowed.join('、') + '）可以使用。');
  return { ok: true, email: email };
}

/* ───── 每人每天次數：只存「加鹽雜湊 → 次數」，隔天清掉 ───── */
function bump_(props, uid, tool, perUser, globalLimit) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var day = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMdd');
    if (props.getProperty('day') !== day) {
      var all = props.getProperties(), del = [];
      for (var k in all) if (k.indexOf('u_') === 0 || k.indexOf('g_') === 0) del.push(k);
      del.forEach(function (k) { props.deleteProperty(k); });
      props.setProperty('day', day);
    }
    var gk = 'g_' + day, uk = 'u_' + tool + '_' + uid;
    var g = parseInt(props.getProperty(gk), 10) || 0;
    var n = parseInt(props.getProperty(uk), 10) || 0;
    if (n >= perUser) return 'user';
    if (g >= globalLimit) return 'global';
    props.setProperty(uk, String(n + 1));
    props.setProperty(gk, String(g + 1));
    return 'ok';
  } finally { lock.releaseLock(); }
}

function uid_(email, salt) { return hash_(email + '|' + salt).slice(0, 16); }

function hash_(s) {
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return d.map(function (b) { return ('0' + ((b < 0 ? b + 256 : b)).toString(16)).slice(-2); }).join('');
}

function mask_(email) {
  var at = email.indexOf('@');
  return email.slice(0, Math.min(2, at)) + '***' + email.slice(at);
}

function err_(code, message) { return { ok: false, error: code, message: message }; }

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
