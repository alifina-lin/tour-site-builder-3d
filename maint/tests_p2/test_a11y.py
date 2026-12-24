import pytest
from conftest import ROOT, SAMPLE, evidence, export

RESULTS = {}


def axe(pg, key, selector):
    pg.add_script_tag(content=(ROOT / "node_modules/axe-core/axe.min.js").read_text(encoding="utf-8"))
    v = pg.evaluate("s=>axe.run(s,{resultTypes:['violations']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target.join(' ')).slice(0,5)})))", selector)
    RESULTS[key] = v
    evidence("a11y.json", RESULTS)
    assert v == []


@pytest.mark.parametrize("mobile", [False, True], ids=["desktop", "mobile"])
@pytest.mark.parametrize("tpl", ["islands", "tower", "market"])
def test_flat_view(box, tmp_path, tpl, mobile):
    path = export(box, tmp_path, tpl=tpl)
    pg = box.page(path.as_uri(), nogl=True, mobile=mobile)
    axe(pg, f"flat-{tpl}-{'mobile' if mobile else 'desktop'}", "#flat")


def test_keyboard_switching(box, tmp_path):
    path = export(box, tmp_path)
    pg = box.page(path.as_uri())
    pg.wait_for_function("window.__tour", timeout=60000)
    pg.focus("#toflat")
    assert pg.evaluate("getComputedStyle(document.activeElement).outlineStyle") != "none"
    pg.keyboard.press("Enter")
    assert pg.evaluate("document.activeElement.matches('#flat h1')")
    pg.keyboard.press("Tab")
    assert pg.evaluate("!!document.activeElement.closest('#flat')")
    pg.focus("#to3d")
    pg.keyboard.press("Enter")
    assert pg.evaluate("document.activeElement.id") == "toflat"


def test_import_dialog_and_editor(box):
    pg = box.builder()
    pg.focus("#dopen")
    pg.keyboard.press("Enter")
    axe(pg, "import-dialog", "#ddlg")
    pg.keyboard.press("Escape")
    assert pg.evaluate("document.activeElement.id") == "dopen"
    pg.evaluate("v=>window.__b.setText(v)", SAMPLE.replace("#c8643b |", "紅 |", 2))
    pg.click("#editbtn")
    axe(pg, "editor", "#edlg")
    pg.keyboard.press("Escape")
    assert pg.evaluate("document.activeElement.id") == "editbtn"
