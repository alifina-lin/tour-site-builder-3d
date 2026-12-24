import pytest
from conftest import OUT, export

PICK = """(i)=>{const t=window.__tour;const m=t.W.pickables[i];if(!m)return null;const v=new t.THREE.Vector3();m.getWorldPosition(v);v.project(t.camera);
const c=t.renderer.domElement.getBoundingClientRect();const x=(v.x+1)/2*c.width,y=(1-v.y)/2*c.height;return document.elementFromPoint(x,y)===t.renderer.domElement?[x,y]:false}"""
CAM = "()=>window.__tour.camera.position.toArray().map(v=>+v.toFixed(2))"


@pytest.mark.parametrize("mobile", [False, True], ids=["desktop", "mobile"])
@pytest.mark.parametrize("tpl", ["islands", "tower", "market"])
def test_scene(box, tmp_path, tpl, mobile):
    path = export(box, tmp_path, tpl=tpl)
    pg = box.page(path.as_uri(), mobile=mobile)
    pg.wait_for_function("window.__tour", timeout=60000)
    pg.wait_for_timeout(2500)
    assert pg.locator("#flat").is_hidden()
    OUT.joinpath("screenshots").mkdir(parents=True, exist_ok=True)
    pg.screenshot(path=str(OUT / "screenshots" / f"{'mobile' if mobile else 'desktop'}-{tpl}.png"))
    pg.locator("#free").click()
    pg.wait_for_timeout(1500)
    before = pg.evaluate(CAM)
    w, h = pg.viewport_size["width"], pg.viewport_size["height"]
    if mobile:
        cdp = pg.context.new_cdp_session(pg)
        def touch(kind, x):
            cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [] if kind == "touchEnd" else [{"x": x, "y": h * 0.6}]})
        touch("touchStart", w * 0.2)
        for k in range(1, 9):
            touch("touchMove", w * (0.2 + 0.07 * k))
        touch("touchEnd", 0)
    else:
        pg.mouse.move(w * 0.3, h * 0.5); pg.mouse.down(); pg.mouse.move(w * 0.7, h * 0.5, steps=8); pg.mouse.up()
    pg.wait_for_timeout(800)
    assert pg.evaluate(CAM) != before, "拖曳要能旋轉"
    pg.evaluate("window.__tour.goStep(0)")
    pg.wait_for_function("window.__tour.S.mode!=='overview'", timeout=10000)


@pytest.mark.parametrize("mobile", [False, True], ids=["desktop", "mobile"])
@pytest.mark.parametrize("tpl", ["islands", "tower", "market"])
def test_text_button_covers_nothing(box, tmp_path, tpl, mobile):
    pg = box.page(export(box, tmp_path, tpl=tpl).as_uri(), mobile=mobile)
    pg.wait_for_function("window.__tour", timeout=60000)
    pg.wait_for_timeout(1500)
    hit = """()=>{const a=document.querySelector('#toflat').getBoundingClientRect();return [...document.querySelectorAll('button')].filter(b=>b.id!=='toflat'&&b.checkVisibility({visibilityProperty:true,opacityProperty:true})).filter(b=>{const r=b.getBoundingClientRect();return r.width&&r.left<a.right&&r.right>a.left&&r.top<a.bottom&&r.bottom>a.top}).map(b=>b.id||b.textContent)}"""
    assert pg.evaluate(hit) == []
    pg.click("#go", timeout=5000)
    pg.wait_for_function("window.__tour.S.mode!=='overview'", timeout=10000)
    pg.wait_for_timeout(1500)
    assert pg.evaluate(hit) == []
    pg.click("#toflat", timeout=5000)
    assert pg.locator("#flat").is_visible()
