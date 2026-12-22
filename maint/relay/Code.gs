/**
 * NCCU 3D導覽網站小幫手｜AI 中繼站（Google Apps Script 網頁應用程式）
 *
 * 作用：小幫手頁面把「已通過個資檢查的文字」送到這裡，這裡帶著金鑰轉給 myai168，再把答案傳回去。
 * 這樣 API 金鑰只存在 Script 屬性裡，不會出現在 HTML、GitHub 或瀏覽器。
 *
 * 部署步驟見 references/AI中繼站部署說明.md。
 *
 * 需要設定的「指令碼屬性」（專案設定 → 指令碼屬性）：
 *   MYAI168_KEY   必填。myai168 的 API 金鑰。
 *   ACCESS_CODE   建議填。使用代碼；小幫手頁面要輸入同一組才能用，避免網址外流後被別人刷額度。
 *   DAILY_LIMIT   選填。每天最多幾次呼叫，預設 200。
 *
 * 隱私：本程式不記錄、不儲存文件內容與 AI 回覆，只累計「今天呼叫幾次」。
 * 請不要在這裡加上 Logger.log / console.log 輸出內容。
 */

// myai168 政大專用的 Anthropic（Claude）端點。注意：Claude 模型在這個端點，OpenAI 相容端點只列 GPT 系列。
var API_BASE = 'https://www.myai168.com/nccu/api/anthropic/v1';
var ANTHROPIC_VERSION = '2023-06-01';

// 頁面只送「sonnet / haiku」，真正的模型代號在這裡對照。
// 代號已用 testModels() 在政大端點核對過；日後 myai168 調整模型時，改這裡即可（頁面不用動）。
var MODELS = {
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5'
};

var MAX_CHARS = 600000;      // 單次送出的文字總長上限（字元）
var MAX_OUT_TOKENS = 12000;  // 單次回覆上限
var DEFAULT_DAILY_LIMIT = 200;

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var props = PropertiesService.getScriptProperties();
    var key = props.getProperty('MYAI168_KEY');
    if (!key) return out_({ ok: false, error: 'no_key', message: '中繼站還沒設定金鑰（指令碼屬性 MYAI168_KEY）。' });

    var need = props.getProperty('ACCESS_CODE');
    if (need && String(req.code || '') !== need) return out_({ ok: false, error: 'bad_code', message: '使用代碼不正確。' });

    if (req.action === 'ping') return out_({ ok: true, pong: true });

    var model = MODELS[req.model];
    if (!model) return out_({ ok: false, error: 'bad_model', message: '不支援的模型選項。' });

    var msgs = req.messages;
    if (!Array.isArray(msgs) || !msgs.length || msgs.length > 12) return out_({ ok: false, error: 'bad_messages', message: '訊息格式不正確。' });
    var total = 0, clean = [];
    for (var i = 0; i < msgs.length; i++) {
      var m = msgs[i];
      if (!m || ['system', 'user', 'assistant'].indexOf(m.role) < 0 || typeof m.content !== 'string') return out_({ ok: false, error: 'bad_messages', message: '訊息格式不正確。' });
      total += m.content.length;
      clean.push({ role: m.role, content: m.content });
    }
    if (total > MAX_CHARS) return out_({ ok: false, error: 'too_long', message: '文字太長（' + total + ' 字，上限 ' + MAX_CHARS + '）。請縮短或分段。' });

    var limit = parseInt(props.getProperty('DAILY_LIMIT'), 10) || DEFAULT_DAILY_LIMIT;
    if (!bump_(props, limit)) return out_({ ok: false, error: 'daily_limit', message: '今天的使用次數已達上限，明天再試。' });

    var maxTokens = Math.min(parseInt(req.max_tokens, 10) || 8000, MAX_OUT_TOKENS);
    // Anthropic 格式：system 另外放，messages 只能有 user／assistant
    var system = '', chat = [];
    for (var k = 0; k < clean.length; k++) {
      if (clean[k].role === 'system') system += (system ? '\n\n' : '') + clean[k].content; else chat.push(clean[k]);
    }
    if (!chat.length || chat[0].role !== 'user') return out_({ ok: false, error: 'bad_messages', message: '訊息格式不正確。' });
    var payload = { model: model, max_tokens: maxTokens, messages: chat };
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
    if (code === 402) return out_({ ok: false, error: 'no_credit', message: 'myai168 的點數不足。' });
    if (code === 401 || code === 403) return out_({ ok: false, error: 'auth', message: 'myai168 拒絕了這把金鑰（請檢查 MYAI168_KEY 或該金鑰的額度上限）。' });
    if (code !== 200) return out_({ ok: false, error: 'upstream', message: 'AI 服務回應錯誤（HTTP ' + code + '）：' + String(body).slice(0, 300), status: code });
    var j = JSON.parse(body), text = '';
    var parts = (j && j.content) || [];
    for (var n = 0; n < parts.length; n++) if (parts[n] && parts[n].type === 'text') text += parts[n].text;
    if (!text) {
      // 只回報診斷資訊（結束原因、token 數、內容類型），不含任何文件內容
      var types = []; for (var q = 0; q < parts.length; q++) types.push(parts[q] && parts[q].type);
      var u = j.usage || {};
      return out_({ ok: false, error: 'empty', message: 'AI 沒有回傳文字內容（結束原因：' + (j.stop_reason || '無') + '；輸入 ' + (u.input_tokens || '?') + '、輸出 ' + (u.output_tokens || '?') + ' tokens；內容類型：' + (types.join(',') || '空') + '）。可以再按一次重試，或換一個模型。' });
    }
    return out_({ ok: true, text: text, usage: j.usage || null, finish: j.stop_reason === 'max_tokens' ? 'length' : (j.stop_reason || '') });
  } catch (err) {
    // 只回報錯誤類型，不回傳或記錄任何文件內容
    return out_({ ok: false, error: 'exception', message: '中繼站發生錯誤：' + String(err && err.message || err).slice(0, 120) });
  }
}

function doGet() {
  return out_({ ok: true, service: 'nccu-3d-tour-helper-relay' });
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** 今天的次數 +1；超過上限回傳 false。只存日期與次數。 */
function bump_(props, limit) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var day = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMdd');
    var k = 'cnt_' + day;
    var n = parseInt(props.getProperty(k), 10) || 0;
    if (n >= limit) return false;
    var all = props.getKeys();
    for (var i = 0; i < all.length; i++) if (all[i].indexOf('cnt_') === 0 && all[i] !== k) props.deleteProperty(all[i]);
    props.setProperty(k, String(n + 1));
    return true;
  } finally {
    lock.releaseLock();
  }
}

/** 在編輯器裡執行：列出政大 Anthropic 端點有哪些模型，並核對上面的 MODELS。 */
function testModels() {
  var key = PropertiesService.getScriptProperties().getProperty('MYAI168_KEY');
  if (!key) { Logger.log('請先在「指令碼屬性」設定 MYAI168_KEY'); return; }
  var res = UrlFetchApp.fetch(API_BASE + '/models', { headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION }, muteHttpExceptions: true });
  Logger.log('HTTP ' + res.getResponseCode());
  try {
    var ids = JSON.parse(res.getContentText()).data.map(function (x) { return x.id; });
    Logger.log('共 ' + ids.length + ' 個模型：\n' + ids.join('\n'));
    Object.keys(MODELS).forEach(function (k) { Logger.log(k + ' → ' + MODELS[k] + (ids.indexOf(MODELS[k]) >= 0 ? '  ✓ 找到' : '  ✗ 找不到，請改 MODELS')); });
  } catch (e) { Logger.log('無法解析模型清單：' + res.getContentText().slice(0, 200)); }
}

/** 在編輯器裡執行：用最便宜的選項實際問一句，確認金鑰、點數、模型代號都通。 */
function testCall() {
  var key = PropertiesService.getScriptProperties().getProperty('MYAI168_KEY');
  var res = UrlFetchApp.fetch(API_BASE + '/messages', {
    method: 'post', contentType: 'application/json', headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION },
    payload: JSON.stringify({ model: MODELS.haiku, max_tokens: 20, messages: [{ role: 'user', content: '回答「通」一個字。' }] }), muteHttpExceptions: true
  });
  Logger.log('HTTP ' + res.getResponseCode() + '：' + res.getContentText().slice(0, 300));
}
