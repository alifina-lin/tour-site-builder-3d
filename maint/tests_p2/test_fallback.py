import pytest
from conftest import OUT, SAMPLE, evidence, export, site_data


def content_check(pg, data):
    flat = pg.locator("#flat")
    flat.wait_for(state="visible", timeout=30000)
    text = flat.text_content()
    want = [data["site"][k] for k in ("title", "tagline", "intro", "outro")]
    want += [c["name"] for c in data["categories"]]
    for e in data["entities"]:
        want += [e[k] for k in ("name", "highlight", "intro", "history", "howto", "contact")]
    for s in data["steps"]:
        want += [s["headline"], s["body"], s["caseText"]]
    want += [s["name"] for s in data["sources"]] + [d["name"] for d in data["dynamics"]]
    missing = [w for w in want if w and w not in text]
    assert missing == []
    counts = {"categories": flat.locator("[data-cat]").count(), "entities": flat.locator("[data-ent]").count(), "steps": flat.locator("[data-step]").count()}
    assert counts == {k: len(data[k]) for k in counts}
    for c in data["categories"]:
        inside = flat.locator(f"[data-cat='{c['id']}'] [data-ent]").count()
        assert inside == len([e for e in data["entities"] if e["cat"] == c["id"]]), c["id"]
    return counts


@pytest.mark.parametrize("tpl", ["islands", "tower", "market"])
def test_no_webgl(box, tmp_path, tpl):
    path = export(box, tmp_path, tpl=tpl)
    pg = box.page(path.as_uri(), nogl=True, mobile=tpl == "tower")
    counts = content_check(pg, site_data(path))
    assert pg.evaluate("window.__tour") is None
    assert pg.locator("#to3d").is_hidden()
    assert pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    OUT.joinpath("screenshots").mkdir(parents=True, exist_ok=True)
    pg.screenshot(path=str(OUT / "screenshots" / f"fallback-{tpl}.png"))
    evidence(f"fallback-content-{tpl}.json", counts)


def test_context_lost(box, tmp_path):
    path = export(box, tmp_path)
    pg = box.page(path.as_uri())
    pg.wait_for_function("window.__tour", timeout=60000)
    pg.evaluate("window.__tour.renderer.getContext().getExtension('WEBGL_lose_context').loseContext()")
    content_check(pg, site_data(path))
    assert "3D 畫面中斷" in pg.inner_text("#flat [role=status]")
    pg.click("#to3d")
    pg.wait_for_function("window.__tour && document.querySelector('#flat').hidden", timeout=60000)


def test_manual_switch_pauses_rendering(box, tmp_path):
    path = export(box, tmp_path)
    pg = box.page(path.as_uri())
    pg.wait_for_function("window.__tour", timeout=60000)
    pg.click("#toflat")
    content_check(pg, site_data(path))
    frame = pg.evaluate("window.__tour.renderer.info.render.frame")
    pg.wait_for_timeout(700)
    assert pg.evaluate("window.__tour.renderer.info.render.frame") == frame
    assert pg.evaluate("document.querySelector('#stage').inert")
    pg.click("#to3d")
    pg.wait_for_timeout(700)
    assert pg.evaluate("window.__tour.renderer.info.render.frame") > frame


def test_helper_preview_falls_back(box):
    pg = box.builder(nogl=False)
    pg.add_init_script("(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return /webgl/i.test(t)?null:g.call(this,t,...a)}})()")
    pg.reload()
    pg.evaluate("v=>window.__b.setText(v)", SAMPLE)
    pg.frame_locator("#pv iframe").locator("#flat h1").wait_for(timeout=30000)


def test_unsafe_resource_links_are_dropped(box, tmp_path):
    path = export(box, tmp_path, text=SAMPLE.replace("| 忘記密碼怎麼辦 | https://example.com |", "| 忘記密碼怎麼辦 | javascript:window.__pwn=1 |"))
    pg = box.page(path.as_uri(), nogl=True)
    assert pg.locator("#flat a[href^='javascript']").count() == 0
    assert "忘記密碼怎麼辦" in pg.text_content("#flat")
    pg2 = box.page(path.as_uri())
    pg2.wait_for_function("window.__tour", timeout=60000)
    pg2.evaluate("window.__tour.openCard('e1')")
    assert pg2.locator("#card a[href^='javascript']").count() == 0
