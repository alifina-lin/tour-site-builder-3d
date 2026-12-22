# Google 登入與 AI 閘道設定說明

給管理者（Ali）用。目的：讓「用 AI 整理文件」只有政大 Google 帳號（`@g.nccu.edu.tw`、`@mail2.nccu.tw`）能用，而且之後其他工具／頁面可以共用同一套。

## 架構（一句話）

頁面用 Google 登入拿到「登入憑證」→ 連同工具代號一起送到「閘道」（Apps Script）→ 閘道向 Google 驗證憑證、檢查網域與每人每天次數 → 通過才帶著金鑰呼叫 AI。金鑰只存在閘道的指令碼屬性，不在網頁、不在 GitHub。

共用的三樣東西：
- `maint/shared/nccu-login.js`：前端登入模組，任何頁面都能用。
- `maint/relay/Gateway.gs`：共用閘道。
- 同一個 Google 用戶端 ID：同一個網站網域（例如 `alifina-lin.github.io`）下的所有頁面共用一個。

## 一、放到有網址的地方（必要）

Google 登入不能在直接開啟的本機檔案（file://）使用。把整個資料夾推到 GitHub Pages（例如 `https://alifina-lin.github.io/tour-site-builder-3d/`）。

## 二、建立 Google 用戶端 ID（約 10 分鐘，由你操作）

1. 開 Google Cloud 主控台（用政大帳號），建立專案（例如「NCCU 工具登入」）。
2. 「API 和服務」→「OAuth 同意畫面」：
   - 使用者類型優先選「內部」（只有你們組織的帳號能登入）。若 `mail2.nccu.tw` 帳號被擋，或選不到內部，改選「外部」＋發布狀態「正式版」；外部也沒關係，因為真正擋人的是閘道的網域檢查。
   - 範圍只需要預設的 email、profile、openid，不要加別的。
3. 「憑證」→「建立憑證」→「OAuth 用戶端 ID」→ 類型「網頁應用程式」：
   - 已授權的 JavaScript 來源：填網站「來源」，例如 `https://alifina-lin.github.io`（只到網域，不含路徑，結尾沒有斜線）。
   - 不用填重新導向 URI。
4. 複製「用戶端 ID」（`xxxx.apps.googleusercontent.com`）。這是公開值，不是祕密。

## 三、設定閘道（Apps Script）

1. 在 Apps Script 專案貼上 `Gateway.gs` 內容（取代 `Code.gs`，或另開新專案）。
2. 「專案設定」→「指令碼屬性」：
   - `MYAI168_KEY`：金鑰（沿用，自己貼，不要貼在聊天室）。
   - `GOOGLE_CLIENT_ID`：上一步的用戶端 ID。
   - `ALLOWED_DOMAINS`（選填）：預設 `g.nccu.edu.tw,mail2.nccu.tw`。
   - `GLOBAL_DAILY_LIMIT`（選填）：所有工具加總每天上限，預設 400。
3. 刪掉舊的 `ACCESS_CODE`、`DAILY_LIMIT`（如果還在）。
4. 部署新版本（網頁應用程式、以我的身分執行、誰可以存取：所有人）。沒設定 `GOOGLE_CLIENT_ID` 或金鑰時，閘道一律拒絕（fail closed）。

## 四、把用戶端 ID 放進頁面並重新打包

1. 把用戶端 ID 貼到 `maint/relay/GOOGLE_CLIENT_ID.txt`（取代那行 `#` 註解）。
2. 在專案資料夾執行 `python3 maint/make_builder.py .`，會同步產生 `index.html` 與 `assets/builder3d.html`。
3. 推到 GitHub Pages 後，用校內外各一個政大帳號、一個非政大帳號試試。

## 五、限額與隱私

- 每人每天次數與模型、長度上限在 `Gateway.gs` 最上面的 `TOOLS` 設定（目前 `tour3d`：每人每天 20 次）。教職員與學生網域相同、分不出來，所以用「每人每天」限額控管。
- 閘道只存「email 加鹽雜湊 → 今天用了幾次」，不存 email、文件內容或 AI 回覆；隔天自動清掉。請不要在閘道加 `Logger.log`／`console.log` 輸出內容或 email。
- 前端的網域檢查只是為了好用；真正驗證在閘道（簽發者、用戶端 ID、效期、email 已驗證、網域後綴）。

## 六、新增另一個工具／頁面

1. 前端：載入 `nccu-login.js`；`NCCULogin.init({clientId, tool:"新工具代號"})`；放登入按鈕 `NCCULogin.render(元素)`；呼叫用 `NCCULogin.call(閘道網址, {model, messages, max_tokens})`。
2. 閘道：在 `TOOLS` 加一行（代號、每人每天次數、可用模型、長度上限），重新部署新版本。
3. Google 後台：如果新頁面在不同網站網域，把它的來源加到同一個用戶端 ID 的「已授權的 JavaScript 來源」。

## 七、疑難排解

- 登入按鈕沒出現：多半是「已授權的 JavaScript 來源」和網址不符（協定、網域、連接埠都要一致），或用 file:// 開頁面。
- 「這張登入憑證不是給本服務用的」：頁面的用戶端 ID 和閘道的 `GOOGLE_CLIENT_ID` 不一致。
- 「閘道還沒設定完成」：缺 `GOOGLE_CLIENT_ID` 或 `MYAI168_KEY`。
- 只有部分政大帳號被擋：檢查 `ALLOWED_DOMAINS` 的拼字；閘道看的是 email 的後綴。
