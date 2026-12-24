from conftest import SAMPLE

DUP = "| e1 | 重複帳號站 | ID | 重複列亮點 |" + " |" * 10 + " 重複列簡介。 |"
FIRST = next(l for l in SAMPLE.split("\n") if l.startswith("| e1 | 帳號服務站 |"))
BROKEN = (SAMPLE
          .replace(FIRST, FIRST + "\n" + DUP)
          .replace("| e2 | 校園網路塔 | NET |", "| e2 | 校園網路塔 | net |")
          .replace("| NET | 校園網路 | #3f86a8 |", "| NET | 校園網路 | 藍色 |")
          .replace("| 3 | TEACH | e3 |", "| 3 | TEACH | zzz9 |"))


def open_editor(box):
    pg = box.builder()
    pg.evaluate("v=>window.__b.setText(v)", BROKEN)
    pg.click("#editbtn")
    return pg


def diag(pg):
    return pg.locator("#diag button").all_inner_texts()


def test_diagnostics_name_sheet_row_column_and_reason(box):
    pg = open_editor(box)
    text = "\n".join(diag(pg))
    for part in ["4_實體表 第 2 列「代號」", "重複", "2_類別表 第 2 列「識別色」", "#RRGGBB", "3_步驟表 第 3 列「實體代號」", "找不到"]:
        assert part in text, part
    assert pg.is_disabled("#dl")


def test_fix_is_reversible_and_leaves_unfixable(box):
    pg = open_editor(box)
    before = pg.input_value("#src")
    pg.click("#fix")
    text = "\n".join(diag(pg))
    assert "重複" not in text and "識別色" not in text
    assert "zzz9" in text, "猜不到的參照要留給使用者"
    assert "校園網路塔" in pg.input_value("#src")
    pg.click("#undo")
    assert pg.input_value("#src") == before


def test_manual_edit_updates_preview(box):
    pg = open_editor(box)
    pg.click("#fix")
    pg.click("#diag button:has-text('zzz9')")
    assert pg.evaluate("document.activeElement.getAttribute('aria-label')") == "3_步驟表 第 3 列 實體代號"
    pg.keyboard.press("ControlOrMeta+a")
    pg.keyboard.type("e3")
    pg.wait_for_function("!document.querySelector('#dl').disabled", timeout=10000)
    pg.select_option("#esheet", "1_全站設定")
    pg.get_by_label("1_全站設定 第 1 列 標題").fill("改過的標題")
    pg.wait_for_function("document.querySelector('#pv iframe') && document.querySelector('#pv iframe').srcdoc.includes('改過的標題')", timeout=10000)


def test_editing_keeps_unknown_columns_and_prose(box):
    pg = box.builder()
    pg.evaluate("v=>window.__b.setText(v)", "這行是我的備忘。\n\n" + SAMPLE.replace("| 代號 | 名稱 | 識別色 |", "| 代號 | 名稱 | 識別色 |", 1).replace("| 名稱 | 象徵什麼 | 出現位置 | 地標文字 |\n|---|---|---|---|\n| 資料封包 | 網路服務在管線中流動 | e2 |  |", "| 名稱 | 象徵什麼 | 出現位置 | 地標文字 | 我的欄 |\n|---|---|---|---|---|\n| 資料封包 | 網路服務在管線中流動 | e2 |  | 保留我 |"))
    pg.click("#editbtn")
    pg.select_option("#esheet", "1_全站設定")
    pg.get_by_label("1_全站設定 第 1 列 副標").fill("新副標")
    v = pg.input_value("#src")
    assert "保留我" in v and "這行是我的備忘。" in v and "新副標" in v
