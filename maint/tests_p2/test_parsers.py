import json
import pytest
from cases import CASES, BAD
from conftest import OUT, SAMPLE, ROOT, evidence, export, site_data


def feed(pg, src):
    pg.click("#dopen")
    if "paste" in src:
        pg.fill("#dtext", src["paste"])
        pg.click("#dgo")
    else:
        pg.set_input_files("#dfile", {"name": src["name"], "mimeType": "application/octet-stream", "buffer": src["data"]})


def tables(pg):
    return pg.evaluate("()=>{const t=document.querySelector('#src').value;const p=window.__b.parse(t);return {X:p.X,text:t,todo:window.__b.check(p.X,p.seen).todo}}")


@pytest.mark.parametrize("cid,src,cats,ents,tokens", CASES, ids=[c[0] for c in CASES])
def test_direct_convert(box, cid, src, cats, ents, tokens):
    pg = box.builder()
    feed(pg, src)
    pg.wait_for_function("document.querySelector('#src').value.includes('1_全站設定')", timeout=15000)
    r = tables(pg)
    if cats is not None:
        assert [c["名稱"] for c in r["X"]["2_類別表"]] == cats
    if ents is not None:
        assert [e["名稱"] for e in r["X"]["4_實體表"]] == ents
    ids = [e["代號"] for e in r["X"]["4_實體表"]]
    assert len(ids) == len(set(ids)) and ids
    for token in tokens:
        assert token in r["text"], f"內容遺失：{token}"
    assert pg.locator("#notes li").count() > 0, "要說明怎麼對應的"
    if r["todo"]:
        pg.click("#editbtn")
        pg.click("#fix")
        assert tables(pg)["todo"] == []
        pg.click("#ex")
    assert pg.is_enabled("#dl")
    assert pg.evaluate("window.__pwn") is None


@pytest.mark.parametrize("cid,src,message", BAD, ids=[c[0] for c in BAD])
def test_bad_input(box, cid, src, message):
    pg = box.builder()
    feed(pg, src)
    pg.wait_for_function("m=>document.querySelector('#derr').textContent.includes(m)", arg=message, timeout=20000)
    assert pg.input_value("#src") == ""


def test_unknown_columns_ask_for_mapping(box):
    from cases import xlsx_file
    pg = box.builder()
    feed(pg, xlsx_file([("清單", [["甲欄", "乙欄", "丙欄"], ["帳號", "單一登入", "一組帳號。"]])]))
    pg.wait_for_selector("#dmap", state="visible")
    assert pg.input_value("#src") == ""
    pg.select_option("#dmap select[data-role=category]", "甲欄")
    pg.select_option("#dmap select[data-role=name]", "乙欄")
    pg.select_option("#dmap select[data-role=intro]", "丙欄")
    pg.click("#dapply")
    pg.wait_for_function("document.querySelector('#src').value.includes('1_全站設定')")
    r = tables(pg)
    assert [c["名稱"] for c in r["X"]["2_類別表"]] == ["帳號"]
    assert [e["名稱"] for e in r["X"]["4_實體表"]] == ["單一登入"]
    assert "一組帳號" in r["text"]


def test_six_table_workbook_matches_markdown_sample(box):
    pg = box.builder()
    pg.click("#dopen")
    pg.set_input_files("#dfile", str(ROOT / "examples/範例內容.xlsx"))
    pg.wait_for_function("document.querySelector('#src').value.includes('1_全站設定')")
    got = pg.evaluate("window.__b.toData(window.__b.parse(document.querySelector('#src').value).X)")
    want = pg.evaluate("v=>window.__b.toData(window.__b.parse(v).X)", SAMPLE)
    assert got == want


@pytest.mark.parametrize("tpl", ["islands", "tower", "market"])
def test_export_data_unchanged_from_base(box, tmp_path, old_builder, tpl):
    new = site_data(export(box, tmp_path, tpl=tpl))
    old = site_data(export(box, tmp_path, tpl=tpl, builder_url=old_builder))
    assert new == old


def test_fixture_manifest():
    assert len(CASES) + len(BAD) >= 20
    evidence("fixture-manifest.json", {"synthetic": True, "convert": [{"id": c[0], "tokens": c[4]} for c in CASES], "rejected": [{"id": c[0], "message": c[2]} for c in BAD]})
