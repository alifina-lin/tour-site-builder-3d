#!/usr/bin/env python3
"""維護者工具：把 builder.src.html + assets/engine.html + 範例表格 + maint/ai/* 組成單檔 assets/builder3d.html（小幫手頁面）
用法：python3 maint/make_builder.py <skill 根目錄>
可選：maint/relay/RELAY_URL.txt（一行，AI 中繼站網址）；有的話會成為頁面預設的中繼站網址。網址不是祕密，用量限制靠中繼站每日上限與金鑰額度。
可選：maint/relay/GOOGLE_CLIENT_ID.txt（Google OAuth 用戶端 ID，公開值）、maint/relay/ALLOWED_DOMAINS.txt（一行一個允許的 email 網域）；沒有就用預設／空白。"""
import json, sys, pathlib, gzip, base64
here = pathlib.Path(__file__).resolve().parent
skill = pathlib.Path(sys.argv[1])
def js(v): return json.dumps(v, ensure_ascii=False).replace("</", "<\\/").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
def rd(p): return (here / p).read_text(encoding="utf-8")
def gz64(p):
    f = here / p
    return base64.b64encode(gzip.compress(f.read_bytes(), 9, mtime=0)).decode() if f.exists() else ""
src = rd("builder.src.html")
engine = (skill / "assets/engine.html").read_text(encoding="utf-8")
sample = (skill / "examples/範例內容.md").read_text(encoding="utf-8")
relay = (here / "relay/RELAY_URL.txt").read_text(encoding="utf-8").strip() if (here / "relay/RELAY_URL.txt").exists() else ""
for k in ("__ENGINE__", "__SAMPLE__", "/*__AI_CSS__*/", "<!--__AI_HTML__-->", "/*__AI_JS__*/", "/*__DIRECT_CSS__*/", "<!--__DIRECT_HTML__-->", "/*__DIRECT_JS__*/", "__PDFJS_LIB__", "__PDFJS_WORKER__"):
    assert src.count(k) == 1, k
cid = (here / "relay/GOOGLE_CLIENT_ID.txt").read_text(encoding="utf-8").strip() if (here / "relay/GOOGLE_CLIENT_ID.txt").exists() else ""
cid = next((l.strip() for l in cid.splitlines() if l.strip() and not l.strip().startswith("#")), "")
doms = [l.strip() for l in (here / "relay/ALLOWED_DOMAINS.txt").read_text(encoding="utf-8").splitlines() if l.strip() and not l.startswith("#")] if (here / "relay/ALLOWED_DOMAINS.txt").exists() else ["g.nccu.edu.tw", "mail2.nccu.tw"]
aijs = rd("shared/nccu-login.js") + "\n" + rd("ai/pii.js") + "\n" + rd("ai/docread.js") + "\n" + rd("ai/ai.js").replace("__RELAY_URL__", js(relay)).replace("__GOOGLE_CLIENT_ID__", js(cid)).replace("__ALLOWED_DOMAINS__", json.dumps(doms))
out = (src.replace("__ENGINE__", js(engine)).replace("__SAMPLE__", js(sample))
          .replace("/*__AI_CSS__*/", rd("ai/ai.css")).replace("<!--__AI_HTML__-->", rd("ai/ai.html"))
          .replace("/*__AI_JS__*/", aijs)
          .replace("/*__DIRECT_CSS__*/", rd("direct/direct.css")).replace("<!--__DIRECT_HTML__-->", rd("direct/direct.html"))
          .replace("/*__DIRECT_JS__*/", rd("direct/convert.js") + "\n" + rd("direct/ui.js"))
          .replace("__PDFJS_LIB__", gz64("ai/vendor/pdf.min.js")).replace("__PDFJS_WORKER__", gz64("ai/vendor/pdf.worker.min.js")))
dst = skill / "assets/builder3d.html"; dst.write_text(out, encoding="utf-8"); print("輸出", dst, round(len(out.encode())/1024), "KB", "｜中繼站網址：" + (relay or "（未設定）"))
(skill / "index.html").write_text(out, encoding="utf-8")  # 根目錄的 index.html 與小幫手頁面相同，方便用 GitHub Pages 分享
