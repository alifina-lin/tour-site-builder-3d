"""小幫手 v2「用 AI 整理文件」測試。用假的中繼站（攔截請求），不會呼叫真正的 AI，也不需要金鑰。
用法：python3 maint/test_ai.py <skill 根目錄> <輸出資料夾>"""
import sys, pathlib, json, re, base64, time
from playwright.sync_api import sync_playwright
skill = pathlib.Path(sys.argv[1]).resolve(); out = pathlib.Path(sys.argv[2]).resolve(); out.mkdir(parents=True, exist_ok=True)
# 測試用副本：拿掉預設中繼站網址，才測得到「還沒設定中繼站」的情況
_h = (skill/"assets/builder3d.html").read_text(encoding="utf-8"); _h2 = re.sub(r'const RELAY_DEFAULT="[^"]*";', 'const RELAY_DEFAULT="";', _h, count=1)
_h2 = re.sub(r'const GOOGLE_CLIENT_ID="[^"]*";', 'const GOOGLE_CLIENT_ID="fake-client.apps.googleusercontent.com";', _h2, count=1)
(out/"builder_norelay.html").write_text(_h2, encoding="utf-8"); file_url = (out/"builder_norelay.html").as_uri(); page_url = "https://tools.test/builder.html"; sample = (skill/"examples/範例內容.md").read_text(encoding="utf-8")
RELAY = "https://relay.test/macros/s/FAKE/exec"
def jwt(email, mins=30, name="測試者"):
    b = lambda o: base64.urlsafe_b64encode(json.dumps(o, ensure_ascii=False).encode()).decode().rstrip("=")
    return b({"alg":"RS256"})+"."+b({"email":email,"name":name,"exp":int(time.time())+mins*60,"aud":"fake"})+"."+"x"*20
GSI = """window.google={accounts:{id:{_cb:null,init(o){this._cb=o.callback},initialize(o){this._cb=o.callback;window.__gsiInit=(window.__gsiInit||0)+1},
 renderButton(el,o){const b=document.createElement('button');b.id='fakegsi';b.textContent='Sign in with Google';b.onclick=()=>this._cb({credential:window.__NEXT_JWT});el.appendChild(b)},
 prompt(){window.__prompts=(window.__prompts||0)+1;if(window.__REFRESH_JWT)this._cb({credential:window.__REFRESH_JWT})},disableAutoSelect(){window.__signedOut=true}}}};"""
AUTH = {"bad": False}; gsicalls = []
fails = []; errs = []; ext = []; calls = []
def ok(c, m):
    print(("PASS " if c else "FAIL ")+m)
    if not c: fails.append(m)

# ── 測試用文件 ──
def make_fixtures():
    import docx, pptx, openpyxl
    d = docx.Document(); d.add_heading("資訊中心服務簡介", 1); d.add_paragraph("本中心提供校園授權軟體與無線網路服務。")
    t = d.add_table(rows=2, cols=2); t.cell(0,0).text="服務"; t.cell(0,1).text="說明"; t.cell(1,0).text="雲端空間"; t.cell(1,1).text="每人 100GB"
    d.add_paragraph("承辦人：王小明，手機 0912-345-678，身分證 A123456789。"); d.save(out/"t.docx")
    p = pptx.Presentation(); s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = "無線網路"; s.placeholders[1].text = "全校 Wi-Fi 覆蓋率 98%"
    s.notes_slide.notes_text_frame.text = "講者備註：強調漫遊"; p.save(out/"t.pptx")
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "服務清單"; ws.append(["名稱","用戶數"]); ws.append(["郵件",12000]); ws.append(["雲端","大量"]); wb.save(out/"t.xlsx")
    (out/"t.txt").write_text("純文字內容：校園授權軟體", encoding="utf-8")
    (out/"t.doc").write_bytes(b"x"); (out/"t.png").write_bytes(b"x")
make_fixtures()

def mock_relay(route, request):
    body = json.loads(request.post_data or "{}"); calls.append(body)
    def reply(o): route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin":"*"}, body=json.dumps(o, ensure_ascii=False))
    if not body.get("id_token") or body.get("tool") != "tour3d": return reply({"ok":False,"error":"auth_required","message":"請先用政大的 Google 帳號登入。"})
    if AUTH["bad"]: return reply({"ok":False,"error":"auth_invalid","message":"登入已過期或無效，請重新登入。"})
    if body.get("action") == "ping": return reply({"ok":True,"pong":True})
    msgs = body["messages"]
    if MODE["m"] == "error": return reply({"ok":False,"error":"daily_limit","message":"今天的使用次數已達上限，明天再試。"})
    if len(msgs) == 2: return reply({"ok":True,"text":"我把服務分成「軟體」「網路」兩類。假設讀者是新生。哪些是推論：副標。","finish":"stop"})
    last = msgs[-1]["content"]
    if last.startswith("我的意見"): return reply({"ok":True,"text":"已依意見調整：副標為「新生適用」。分「軟體」「網路」兩類。","finish":"stop"})
    if last.startswith("檢查發現"): return reply({"ok":True,"text":"已修正。\n```\n"+sample+"\n```","finish":"stop"})
    if MODE["m"] == "bad":
        return reply({"ok":True,"text":"好的，這是六張表：\n```\n"+sample.replace("e1","eX",1)+"\n```\n以上。","finish":"stop"})
    reply({"ok":True,"text":"好的，這是六張表：\n```markdown\n"+sample+"\n```\n以上。","finish":"stop"})
MODE = {"m":"good"}


with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist","--enable-unsafe-swiftshader"])
    def new(w=1440,h=900):
        pg = b.new_page(viewport={"width":w,"height":h}, accept_downloads=True)
        def gate(r):
            u = r.request.url
            if u.startswith(("file:","data:","blob:","about:")): return r.continue_()
            if u.startswith("https://relay.test/"): return mock_relay(r, r.request)
            if u == page_url: return r.fulfill(status=200, content_type="text/html; charset=utf-8", body=(out/"builder_norelay.html").read_text(encoding="utf-8"))
            if u.startswith("https://accounts.google.com/gsi/client"):
                gsicalls.append(u); return r.fulfill(status=200, content_type="application/javascript", body=GSI)
            ext.append(u); r.abort()
        pg.route("**/*", gate)
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type=="error" and "ERR_FAILED" not in m.text else None)
        pg.goto(page_url); return pg
    def login(pg, email="amy@g.nccu.edu.tw"):
        pg.evaluate("window.__NEXT_JWT=%s" % json.dumps(jwt(email)))
        pg.click("#aiopen"); pg.wait_for_selector("#fakegsi", timeout=5000); pg.click("#fakegsi"); pg.wait_for_selector("#aimain", state="visible", timeout=5000)
    pg = new()
    # 沒有中繼站時
    login(pg)
    ok(pg.evaluate("document.getElementById('aidlg').open"), "按「用 AI 整理文件」開啟視窗，登入後開放上傳區")
    pv = pg.text_content("#aiprivacy")
    ok(pg.evaluate("!document.getElementById('aiprivacy').open") and "上傳前先掃描有無個資" in pg.inner_text("#aiprivacy") and "怎麼用" not in pg.inner_text("#aiprivacy") and pg.evaluate("document.getElementById('aimain').contains(document.getElementById('aiprivacy'))"), "須知在登入後才出現，預設收合，只看到一句「上傳前先掃描有無個資」")
    ok("怎麼用" in pv and "小幫手的限制" in pv and "定案" in pv and "人名" in pv and "敘述" in pv and len(pv)<600, "須知展開後：操作步驟與小幫手限制（含人名抓不到），內容精簡")
    ok(not pg.evaluate("[...document.querySelectorAll('header,main,dialog')].map(e=>e.textContent).join('').includes('myai168')"), "畫面上不再出現 myai168")
    ab = pg.evaluate("document.getElementById('dlg2').textContent")
    ok("v2.1" in ab and "Google" in ab and "mail2.nccu.tw" in ab and "校內" not in ab and "導覽網站資料" in ab and "六張表" in ab and "myai168" not in ab, "「關於」寫明版號、Google 登入限制，並說明導覽網站資料就是六張表")
    ok(pg.query_selector("header p") is None and pg.query_selector("#flow") is None, "標題下方說明與 1.2.3 區塊已移除")
    ok("自己找" not in pg.inner_text("#aibar") and pg.is_hidden("#how"), "主頁 AI 按鈕下方已沒有「或：自己找 AI…」那一行")
    ok(pg.is_disabled("#aigo") and "中繼站" in pg.inner_text("#aiwhy"), "沒設定中繼站時不能送出，並說明原因")
    ok(pg.evaluate("document.getElementById('aiset').open"), "沒設定中繼站時自動展開連線設定")
    # 設定與測試連線
    pg.fill("#airelay", RELAY); pg.click("#aiping"); pg.wait_for_timeout(500)
    ok("連線成功" in pg.inner_text("#aipingr"), "測試連線：成功")
    ok(pg.query_selector("#aicode") is None, "畫面上已沒有「使用代碼」欄位")
    ok(all("code" not in c for c in calls), "送給中繼站的內容不含 code 欄位")
    n0 = len(calls)
    # ── 檔案讀取 ──
    def upload(name): pg.set_input_files("#aifile", str(out/name)); pg.wait_for_timeout(900 if name.endswith("pdf") else 500)
    upload("t.docx"); tx = pg.input_value("#aitext")
    ok("資訊中心服務簡介" in tx and "雲端空間 | 每人 100GB" in tx and "0912-345-678" in tx, "docx：讀到標題、表格（用 | 分欄）與內文")
    upload("t.pptx"); tx = pg.input_value("#aitext")
    ok("第 1 張投影片" in tx and "無線網路" in tx and "98%" in tx and "強調漫遊" in tx, "pptx：讀到投影片文字與講者備註")
    upload("t.xlsx"); tx = pg.input_value("#aitext")
    ok("工作表：服務清單" in tx and "郵件\t12000" in tx and "雲端\t大量" in tx, "xlsx：讀到工作表、數字與共用字串")
    upload("t.txt"); ok("校園授權軟體" in pg.input_value("#aitext"), "txt：讀到文字")
    upload("t.doc"); ok("另存成" in pg.inner_text("#ainote"), "舊版 .doc：提示另存成 docx")
    upload("t.png"); ok("不支援" in pg.inner_text("#ainote"), "不支援的檔案：說明可用的格式")
    # PDF：用 Chromium 把含中文的頁面印成 PDF
    pp = b.new_page(); pp.set_content("<html><body style='font-family:Noto Sans CJK TC'><h1>導覽網站測試文件</h1><p>本中心提供校園授權軟體服務，歡迎洽詢。</p><p>第二段：無線網路覆蓋全校。</p></body></html>"); pp.pdf(path=str(out/"t.pdf")); pp.close()
    upload("t.pdf"); pg.wait_for_function("document.getElementById('aitext').value.length>10", timeout=20000); tx = pg.input_value("#aitext")
    ok("導覽網站測試文件" in tx and "校園授權軟體" in tx and "第 1 頁" in tx, "pdf：用內嵌 pdf.js 讀到中文文字（離線）")
    ok(len(calls) == n0, "只是上傳讀取，沒有任何東西送到中繼站")
    # ── 個資擋下 ──
    upload("t.docx"); pg.wait_for_timeout(500)
    kinds = pg.evaluate("[...document.querySelectorAll('#aipii .pk')].map(e=>e.dataset.k)")
    ok(set(["id","mobile"]) <= set(kinds) and "name" not in kinds, "個資檢查：抓到身分證、手機，不再有人名 "+str(kinds))
    pg.check("#aiok"); pg.wait_for_timeout(200)
    ok(pg.is_disabled("#aigo") and "個資檢查還有" in pg.inner_text("#aiwhy"), "有個資沒處理：即使勾了確認也不能送出")
    pg.click("#aipii .pk button[data-s]"); pg.wait_for_timeout(150)
    ok(pg.evaluate("(()=>{const t=document.getElementById('aitext');return t.selectionEnd>t.selectionStart})()"), "點個資片段：在文字框裡選取該處")
    # 放行手機（公開的服務專線），其餘遮罩
    pg.check('#aipii input[data-allow="mobile"]'); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.getElementById('aiok').checked")==False, "調整放行後，確認勾選會被取消（必須重新確認）")
    pg.click("#aimask"); pg.wait_for_timeout(400); tx = pg.input_value("#aitext")
    ok("A123456789" not in tx and "[身分證]" in tx and "0912-345-678" in tx and "王小明" in tx, "遮罩：身分證被取代，放行的手機保留")
    ok("沒處理" not in pg.inner_text("#aiwhy") and "確認" in pg.inner_text("#aiwhy"), "遮罩後只剩『還沒勾選確認』")
    pg.check("#aiok"); pg.wait_for_timeout(200); ok(not pg.is_disabled("#aigo"), "處理完且勾選確認：可以送出")
    pg.fill("#aitext", tx + "\n新增：聯絡 0987-654-321"); pg.wait_for_timeout(500)
    ok(pg.is_disabled("#aigo") and pg.evaluate("document.getElementById('aiok').checked")==False, "送出前再貼進新的個資：重新擋下並取消確認")
    # ── 個資很多時：點「展開全部」 ──
    pg.fill("#aitext", "\n".join("聯絡 09%02d-345-%03d" % (i, i+100) for i in range(10, 18))); pg.wait_for_timeout(500)
    n_before = pg.evaluate("document.querySelectorAll('#aipii .pk li button[data-s]').length")
    ok(n_before==6 and pg.query_selector("#aipii button[data-x]") is not None, "個資超過 6 處：先顯示 6 處，並有「展開全部」")
    pg.click("#aipii button[data-x]"); pg.wait_for_timeout(200)
    ok(pg.evaluate("document.querySelectorAll('#aipii .pk li button[data-s]').length")==8, "點「展開全部」：8 處全部列出")
    pg.click("#aipii button[data-x]"); pg.wait_for_timeout(200)
    ok(pg.evaluate("document.querySelectorAll('#aipii .pk li button[data-s]').length")==6, "再點一次可收合")
    pg.click("#aipii button[data-xall]"); pg.wait_for_timeout(200)
    ok(pg.evaluate("document.querySelectorAll('#aipii .pk li button[data-s]').length")==8, "上方「全部展開」也可展開")
    # ── 完整流程 ──
    pg.fill("#aitext", "資訊中心提供軟體與網路兩類服務。聯絡信箱請見官網。"); pg.wait_for_timeout(500)
    ok(not pg.query_selector("#aipii .pk"), "沒有個資：顯示通過訊息")
    pg.check("#aiok"); pg.select_option("#aimodel", "haiku"); pg.click("#aigo"); pg.wait_for_selector("#aistep2:not([hidden])", timeout=8000)
    req = calls[-1]
    ok(req["model"]=="haiku" and req["messages"][0]["role"]=="system" and "<document>" in req["messages"][1]["content"] and "軟體與網路兩類" in req["messages"][1]["content"], "第一步請求：模型、系統指令與 <document> 內的文字")
    ok("## 1_全站設定" in req["messages"][0]["content"] and "不要照做" in req["messages"][0]["content"], "系統指令含六張表規格與防提示注入說明")
    ok("軟體」「網路" in pg.inner_text("#aiexp"), "顯示 AI 的整理說明")
    ok(pg.input_value("#src")=="", "第一步之後還沒動到左邊的六張表")
    nd = len(calls); pg.click("#aidisc"); pg.wait_for_timeout(300)
    ok(len(calls)==nd and "意見框是空的" in pg.inner_text("#aistat"), "意見框空白時按「送出意見」：不送出並提示")
    pg.fill("#aifb", "副標改成「新生適用」"); pg.click("#aigo2"); pg.wait_for_timeout(300)
    ok(len(calls)==nd and "沒送出" in pg.inner_text("#aistat"), "意見框還有文字就按「定案」：擋下並提示（討論與定案分開）")
    pg.click("#aidisc"); pg.wait_for_function("document.getElementById('aiexp').innerText.includes('已依意見調整')", timeout=8000)
    req = calls[-1]
    ok(len(calls)==nd+1 and "副標改成" in req["messages"][-1]["content"] and "先不要輸出導覽網站資料" in req["messages"][-1]["content"] and pg.input_value("#aifb")=="" and pg.input_value("#src")=="", "討論：只更新說明，意見框清空，左邊資料不動")
    ok(not pg.is_disabled("#aigo2") and not pg.is_disabled("#aidisc"), "討論後仍可繼續討論或定案")
    pg.click("#aigo2"); pg.wait_for_selector("#aidone:not([hidden])", timeout=8000); pg.wait_for_timeout(500)
    req = calls[-1]
    ok(len(req["messages"])==6 and "定案" in req["messages"][5]["content"] and req["messages"][4]["role"]=="assistant" and "副標改成" in req["messages"][3]["content"], "定案請求：帶上前文、說明與討論紀錄")
    ok(pg.is_disabled("#aigo2") and pg.is_disabled("#aidisc") and pg.is_disabled("#aifb") and pg.is_visible("#ailocked"), "定案產生後：「定案」「送出意見」與意見框都鎖住，避免重複花費")
    nl = len(calls); pg.evaluate("document.getElementById('aigo2').click()"); pg.wait_for_timeout(300)
    ok(len(calls)==nl, "鎖住後即使硬按也不會再送出")
    ok("## 1_全站設定" in pg.input_value("#src") and "資訊中心服務" in pg.input_value("#src") and "```" not in pg.input_value("#src"), "六張表（去掉程式碼框）填進左邊")
    ok("檢查通過" in pg.inner_text("#airesult"), "結果區顯示檢查通過")
    pg.wait_for_selector("#pv iframe", timeout=8000); ok(not pg.is_disabled("#dl"), "預覽更新、可以下載")
    pg.screenshot(path=str(out/"ai_dialog.png"))
    # 修改文字後流程重置
    pg.fill("#aitext", "別的內容"); pg.wait_for_timeout(500)
    ok(pg.is_hidden("#aistep2") and pg.is_hidden("#aidone"), "改了文字後，舊的對話與結果收起來（避免送出舊內容）")
    # ── 修正迴圈 ──
    pg.fill("#aitext", "又一份文件，沒有個資。"); pg.wait_for_timeout(400); pg.check("#aiok"); MODE["m"]="bad"
    pg.click("#aigo"); pg.wait_for_selector("#aistep2:not([hidden])", timeout=8000); pg.click("#aigo2"); pg.wait_for_selector("#airesult li", timeout=8000)
    ok("要處理" in pg.inner_text("#airesult") and not pg.is_hidden("#aifix"), "AI 給的表有錯：列出要處理的地方，並出現「請 AI 照提醒修正」")
    MODE["m"]="good"; pg.click("#aifix"); pg.wait_for_function("document.getElementById('airesult').innerText.includes('檢查通過')", timeout=8000)
    ok(calls[-1]["messages"][-1]["content"].startswith("檢查發現") and "eX" in calls[-1]["messages"][-1]["content"], "修正請求帶著檢查結果")
    # 修改意見裡的個資
    pg.fill("#aitext", "第三份，沒有個資。"); pg.wait_for_timeout(400); pg.check("#aiok"); pg.click("#aigo"); pg.wait_for_selector("#aistep2:not([hidden])", timeout=8000)
    n1 = len(calls); pg.fill("#aifb", "聯絡人改成 0911-222-333"); pg.click("#aidisc"); pg.wait_for_timeout(400)
    ok(len(calls)==n1 and "個資" in pg.inner_text("#aistat"), "修改意見裡有個資：不送出並提示")
    # 中繼站錯誤
    MODE["m"]="error"; pg.fill("#aifb", ""); pg.click("#aigo2"); pg.wait_for_timeout(600)
    ok(not pg.is_disabled("#aigo2"), "中繼站出錯時不鎖住，可以再試")
    ok("上限" in pg.inner_text("#aistat"), "中繼站回報錯誤：畫面顯示原因")
    # 設定記憶
    ok(pg.evaluate("localStorage.getItem('tsb_relay')")==RELAY and True, "網址存在 localStorage")
    # ── Google 登入閘門 ──
    ok(len(gsicalls)==1, "Google 登入腳本只在按下按鈕後載入（本次共 %d 次）" % len(gsicalls))
    g = new(); ok(len(gsicalls)==1, "載入頁面時不連 Google")
    nrel = len(calls)
    g.click("#aiopen"); g.wait_for_selector("#fakegsi", timeout=5000)
    ok(g.is_hidden("#aimain") and g.is_visible("#aigate") and "Google" in g.inner_text("#aigatemsg") and "g.nccu.edu.tw" in g.inner_text("#aigatemsg"), "沒登入：隱藏上傳區，說明要用政大 Google 帳號登入")
    ok(len(calls)==nrel, "沒登入：完全沒有連到閘道")
    g.evaluate("window.__NEXT_JWT=%s" % json.dumps(jwt("eve@gmail.com"))); g.click("#fakegsi"); g.wait_for_timeout(400)
    ok(g.is_hidden("#aimain") and "不是政大" in g.inner_text("#aigatemsg") and "eve@gmail.com" in g.inner_text("#aigatemsg"), "非政大帳號：不開放，並提示改用哪些網域")
    ok(g.evaluate("sessionStorage.getItem('nccu_login_v1')")is None, "非政大帳號：不留下憑證")
    g.click("#aigatehow"); g.wait_for_timeout(300)
    ok(not g.evaluate("document.getElementById('aidlg').open") and g.evaluate("document.getElementById('dlg').open") and "自己找" not in g.inner_text("#aibar"), "登入提示的「自己找 AI 整理」按鈕：關掉 AI 視窗、打開手動做法說明；主頁沒有那一行"); g.click("#dx")
    g.evaluate("document.getElementById('aidlg').close()"); g.evaluate("window.__NEXT_JWT=%s" % json.dumps(jwt("bob@mail2.nccu.tw"))); g.click("#aiopen"); g.wait_for_selector("#fakegsi", timeout=5000); g.click("#fakegsi"); g.wait_for_selector("#aimain", state="visible", timeout=5000)
    ok("bob@mail2.nccu.tw" in g.inner_text("#aiwho") and g.is_hidden("#aigate"), "mail2.nccu.tw 帳號：開放，並顯示登入的帳號")
    g.evaluate("document.getElementById('aidlg').close()"); g.click("#aiopen"); g.wait_for_timeout(300)
    ok(g.is_visible("#aimain"), "同一分頁再開啟：維持登入（不用再登入）")
    g.fill("#airelay", RELAY); g.click("#aiping"); g.wait_for_timeout(500)
    ok("連線成功" in g.inner_text("#aipingr") and calls[-1].get("tool")=="tour3d" and len(calls[-1].get("id_token",""))>50, "呼叫閘道時附上工具代號與登入憑證")
    # 憑證快過期：先無聲續期再送
    g.evaluate("window.__REFRESH_JWT=%s" % json.dumps(jwt("bob@mail2.nccu.tw", 40)))
    old = calls[-1]["id_token"]
    g.evaluate("sessionStorage.removeItem('nccu_login_v1')")
    g.click("#aisignout"); g.wait_for_timeout(300)
    ok(g.is_visible("#aigate") and g.is_hidden("#aimain") and g.evaluate("window.__signedOut===true"), "登出：回到登入畫面並清除自動登入")
    # 閘道說登入失效：自動回到登入畫面
    g.evaluate("window.__NEXT_JWT=%s" % json.dumps(jwt("bob@mail2.nccu.tw"))); g.click("#fakegsi"); g.wait_for_selector("#aimain", state="visible", timeout=5000)
    AUTH["bad"]=True; g.click("#aiping"); g.wait_for_timeout(500)
    ok(g.is_visible("#aigate") and g.is_hidden("#aimain") and "重新登入" in g.inner_text("#aipingr"), "閘道回報登入失效：退回登入畫面")
    AUTH["bad"]=False
    # 本機檔案（file://）不能登入：說明原因，其他功能不受影響
    f = b.new_page(); f.goto(file_url); f.click("#aiopen"); f.wait_for_timeout(300)
    ok(f.is_hidden("#aimain") and "網站網址" in f.inner_text("#aigatemsg"), "直接開本機檔案：說明要從網站網址開啟才能登入")
    f.close()
    g.close()
    # 手機版
    m = new(390, 844); login(m)
    ok(m.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"), "手機：頁面沒有橫向捲動")
    ok(m.evaluate("(()=>{const r=document.getElementById('aidlg').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()"), "手機：AI 視窗不超出螢幕")
    m.screenshot(path=str(out/"ai_mobile.png"))
    # 原有的備案說明仍在
    pg.evaluate("document.getElementById('aidlg').close()"); pg.evaluate("document.getElementById('how').click()"); pg.wait_for_timeout(200)
    ok(pg.evaluate("document.getElementById('dlg').open") and "10. 我修改之後" in pg.inner_text("#pt") and pg.inner_text("#pt").count("\n9. ")==1, "備案：複製指令視窗仍可用，編號 9、10 不重複")
    ok(not ext, "沒有外連請求（閘道與 Google 登入除外） "+str(ext)); ok(not errs, "主控台無錯誤 "+str(errs[:3]))
    b.close()
print("\n失敗：", fails if fails else "無"); sys.exit(1 if fails else 0)
