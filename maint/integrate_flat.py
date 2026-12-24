#!/usr/bin/env python3
"""把 engine-source/flat.css、flat.js 併入 assets/engine.html，並讓 3D 模組在沒有 WebGL 時略過。可重複執行。
用法：python3 maint/integrate_flat.py"""
import pathlib, re
here = pathlib.Path(__file__).resolve().parent
path = here.parent / "assets/engine.html"
html = path.read_text(encoding="utf-8")
block = ('<!--flat:begin--><style id="flat-css">\n' + (here / "engine-source/flat.css").read_text(encoding="utf-8")
         + '</style><script id="flat-js">\n' + (here / "engine-source/flat.js").read_text(encoding="utf-8") + '</script><!--flat:end-->')
if "<!--flat:begin-->" in html:
    html = re.sub(r"<!--flat:begin-->.*?<!--flat:end-->", lambda m: block, html, count=1, flags=re.S)
else:
    head = '<script type="application/json" id="site-data">__SITE_DATA__</script>'
    assert html.count(head) == 1
    html = html.replace(head, head + block)
    open_tag = re.compile(r'<script type="module"[^>]*>')
    pos, count = 0, 0
    while True:
        m = open_tag.search(html, pos)
        if not m:
            break
        end = html.index("</script>", m.end())
        body = "if(!window.__flatOnly){/*flat-guard*/" + html[m.end():end] + "\n}"
        html = html[:m.end()] + body + html[end:]
        pos, count = m.end() + len(body), count + 1
    assert count == 4, count
path.write_text(html, encoding="utf-8")
print("完成", path)
