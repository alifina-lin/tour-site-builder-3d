"""合成原始文件案例（全為虛構資料）。每案：來源、預期分類、預期項目、不可遺失的字串。"""
import io, zipfile
import docx, openpyxl, pptx
from pptx.util import Inches


def md(text, name="t.md"):
    return {"name": name, "data": text.encode("utf-8")}


def paste(text):
    return {"paste": text}


def docx_file(build):
    d = docx.Document()
    build(d)
    b = io.BytesIO(); d.save(b)
    return {"name": "t.docx", "data": b.getvalue()}


def xlsx_file(sheets):
    wb = openpyxl.Workbook(); wb.remove(wb.active)
    for name, rows in sheets:
        ws = wb.create_sheet(name)
        for r in rows:
            ws.append(r)
    b = io.BytesIO(); wb.save(b)
    return {"name": "t.xlsx", "data": b.getvalue()}


def pptx_file(slides):
    p = pptx.Presentation()
    for title, lines, note in slides:
        s = p.slides.add_slide(p.slide_layouts[1])
        s.shapes.title.text = title
        tf = s.placeholders[1].text_frame
        for i, (level, text) in enumerate(lines):
            para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            para.text, para.level = text, level
        if note:
            s.notes_slide.notes_text_frame.text = note
    b = io.BytesIO(); p.save(b)
    return {"name": "t.pptx", "data": b.getvalue()}


def _docx_headings(d):
    d.add_heading("虛構圖書館服務", 0)
    d.add_paragraph("這是前言甲。")
    d.add_heading("借閱", 1)
    d.add_heading("自助借書機", 2)
    d.add_paragraph("放上書本即可完成借閱。")
    t = d.add_table(rows=2, cols=2)
    t.cell(0, 0).text, t.cell(0, 1).text, t.cell(1, 0).text, t.cell(1, 1).text = "時段", "說明", "夜間", "自助開放"
    d.add_heading("空間", 1)
    d.add_heading("討論室", 2)
    d.add_paragraph("線上預約後使用。")


def _docx_image(d):
    import base64
    png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
    d.add_heading("餐飲", 1)
    d.add_heading("一樓餐廳", 2)
    d.add_paragraph("供應午餐與晚餐。")
    d.add_picture(io.BytesIO(png))


def _docx_plain(d):
    d.add_paragraph("第一段沒有任何標題樣式。")
    d.add_paragraph("第二段也一樣，但不能不見。")


BOMB = io.BytesIO()
with zipfile.ZipFile(BOMB, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("word/document.xml", b" " * (130 * 1024 * 1024))

CASES = [
    ("md-three-levels", md("# 虛構資訊中心\n\n前言甲。\n\n## 帳號\n\n### 單一登入\n一組帳號通行。\n\n## 網路\n\n### 無線網路\n全校可連。\n"), ["帳號", "網路"], ["單一登入", "無線網路"], ["虛構資訊中心", "前言甲", "一組帳號通行", "全校可連"]),
    ("md-two-levels", md("# 借閱\n## 借書\n可借十本。\n# 空間\n## 自習室\n全天開放。\n"), ["借閱", "空間"], ["借書", "自習室"], ["可借十本", "全天開放"]),
    ("md-single-level", md("# 報修\n壞了就填表。\n\n# 諮詢\n有問題打分機。\n"), None, ["報修", "諮詢"], ["壞了就填表", "有問題打分機"]),
    ("md-no-heading", md("第一段介紹甲服務。\n\n第二段介紹乙服務。\n"), ["內容"], None, ["第一段介紹甲服務", "第二段介紹乙服務"]),
    ("md-deep-headings", md("# 中心\n## 教學\n### 平台\n#### 作業\n##### 補交\n三天內可補交。\n"), ["教學"], ["平台"], ["作業", "補交", "三天內可補交"]),
    ("md-special-chars", md("## 安全\n### 引號\"雙\"與'單'\n符號 a|b & c <script>window.__pwn=1</script> 結束。\n"), ["安全"], None, ["a\\|b", "<script>", "結束"]),
    ("md-blank-crlf", md("## 甲類\r\n\r\n\r\n### 甲一\r\n\r\n　　全形空白開頭。\r\n\r\n### 甲二\r\n內容二。\r\n"), ["甲類"], ["甲一", "甲二"], ["全形空白開頭", "內容二"]),
    ("md-mixed-lang", md("## Cloud 雲端\n### Google Workspace 信箱\n每人 30GB storage。\n"), ["Cloud 雲端"], ["Google Workspace 信箱"], ["30GB storage"]),
    ("md-duplicate-names", md("## 甲\n### 服務台\n一樓。\n## 乙\n### 服務台\n二樓。\n"), ["甲", "乙"], ["服務台", "服務台"], ["一樓", "二樓"]),
    ("md-empty-body", md("## 甲\n### 只有標題\n### 有內容\n說明在此。\n"), ["甲"], ["只有標題", "有內容"], ["說明在此"]),
    ("md-links-images", md("## 甲\n### 入口\n請看[使用手冊](https://example.com/guide)。\n![圖](https://example.com/a.png)\n[壞連結](javascript:alert(1))\n"), ["甲"], ["入口"], ["使用手冊", "https://example.com/guide", "壞連結"]),
    ("txt-indented-outline", paste("虛構服務導覽\n  帳號服務\n    密碼重設\n      線上自助完成\n  網路服務\n    校園網路\n      宿舍也能用\n"), ["帳號服務", "網路服務"], ["密碼重設", "校園網路"], ["虛構服務導覽", "線上自助完成", "宿舍也能用"]),
    ("txt-numbered-outline", paste("一、教學\n（一）教室借用\n1. 線上申請\n二、行政\n（一）公文系統\n1. 電子簽核\n"), ["教學", "行政"], ["教室借用", "公文系統"], ["線上申請", "電子簽核"]),
    ("txt-tab-bullets", paste("- 設備\n\t- 印表機\n\t\t- 二樓走廊\n- 軟體\n\t- 授權下載\n\t\t- 限校內\n"), ["設備", "軟體"], ["印表機", "授權下載"], ["二樓走廊", "限校內"]),
    ("docx-heading-styles", docx_file(_docx_headings), ["借閱", "空間"], ["自助借書機", "討論室"], ["虛構圖書館服務", "這是前言甲", "夜間", "自助開放", "線上預約後使用"]),
    ("docx-with-image", docx_file(_docx_image), ["餐飲"], ["一樓餐廳"], ["供應午餐與晚餐"]),
    ("docx-no-styles", docx_file(_docx_plain), ["內容"], None, ["第一段沒有任何標題樣式", "第二段也一樣"]),
    ("xlsx-columns", xlsx_file([("清單", [["分類", "名稱", "說明", "亮點"], ["帳號", "單一登入", "一組帳號。", "一次搞定"], ["網路", "無線網路", "全校可連。", "走到哪連到哪"]])]), ["帳號", "網路"], ["單一登入", "無線網路"], ["一次搞定", "走到哪連到哪"]),
    ("xlsx-multi-sheet", xlsx_file([("借閱", [["名稱", "說明"], ["借書", "十本。"], [None, None], ["還書", None]]), ("空間", [["名稱", "說明"], ["自習室", "全天。"]])]), ["借閱", "空間"], ["借書", "還書", "自習室"], ["十本", "全天"]),
    ("xlsx-extra-columns", xlsx_file([("清單", [["分類", "名稱", "說明", "費用", "時間"], ["服務", "影印", "黑白彩色。", "每張一元", "週一至週五"]])]), ["服務"], ["影印"], ["費用", "每張一元", "時間", "週一至週五"]),
    ("pptx-levels", pptx_file([("網路", [(0, "無線網路"), (1, "涵蓋全校"), (0, "有線網路"), (1, "宿舍可用")], None), ("帳號", [(0, "單一登入"), (1, "一組帳號")], None)]), ["網路", "帳號"], ["無線網路", "有線網路", "單一登入"], ["涵蓋全校", "宿舍可用", "一組帳號"]),
    ("pptx-notes", pptx_file([("信箱", [(0, "申請信箱"), (1, "新生自動開通")], "講者備註丙")]), ["信箱"], ["申請信箱"], ["新生自動開通", "講者備註丙"]),
]

BAD = [
    ("corrupt-docx", {"name": "x.docx", "data": b"not a zip at all, definitely"}, "不是有效"),
    ("legacy-doc", {"name": "x.doc", "data": b"\xd0\xcf\x11\xe0"}, "另存"),
    ("pdf", {"name": "x.pdf", "data": b"%PDF-1.4"}, "AI"),
    ("empty-text", paste("   \n\n  "), "沒有"),
    ("zip-bomb", {"name": "x.docx", "data": BOMB.getvalue()}, "太大"),
]
