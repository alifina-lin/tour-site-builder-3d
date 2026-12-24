import json, os, pathlib, subprocess
import pytest
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(os.environ.get("DISPATCH_ACCEPTANCE_DIR") or ROOT / "tests/out/p2").resolve()
SAMPLE = (ROOT / "examples/範例內容.md").read_text(encoding="utf-8")
BASE = "519cebd"
GL = ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"]
NOGL = "(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return /webgl/i.test(t)?null:g.call(this,t,...a)}})()"


def evidence(name, data):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(args=GL)
        yield b
        b.close()


class Box:
    def __init__(self, browser):
        self.browser, self.contexts, self.errors, self.external = browser, [], [], []

    def page(self, url, mobile=False, nogl=False):
        kw = dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True) if mobile else dict(viewport={"width": 1440, "height": 900})
        ctx = self.browser.new_context(accept_downloads=True, reduced_motion="reduce", **kw)
        self.contexts.append(ctx)
        pg = ctx.new_page()
        def route(r):
            if r.request.url.startswith(("file:", "data:", "blob:", "about:")):
                return r.continue_()
            self.external.append(r.request.url)
            r.abort()
        pg.route("**/*", route)
        pg.on("pageerror", lambda e: self.errors.append(str(e.stack or e)))
        pg.on("console", lambda m: self.errors.append(m.text) if m.type == "error" else None)
        if nogl:
            pg.add_init_script(NOGL)
        pg.goto(url)
        return pg

    def builder(self, **kw):
        return self.page((ROOT / "assets/builder3d.html").as_uri(), **kw)


@pytest.fixture
def box(browser):
    b = Box(browser)
    yield b
    for c in b.contexts:
        c.close()
    assert b.errors == [], "非預期的 console／pageerror"
    assert b.external == [], "不應有外部連線"


def export(box, tmp_path, text=SAMPLE, tpl="islands", builder_url=None):
    pg = box.page(builder_url) if builder_url else box.builder()
    pg.evaluate("([v,t])=>{window.__b.setText(v); document.querySelector('.tplbar button[data-t='+t+']').click()}", [text, tpl])
    with pg.expect_download() as d:
        pg.click("#dl")
    path = tmp_path / f"{tpl}-{len(list(tmp_path.iterdir()))}.html"
    d.value.save_as(str(path))
    return path


def site_data(path):
    s = path.read_text(encoding="utf-8")
    a = s.index('id="site-data">') + len('id="site-data">')
    return json.loads(s[a:s.index("</script>", a)])


@pytest.fixture(scope="session")
def old_builder(tmp_path_factory):
    f = tmp_path_factory.mktemp("old") / "builder.html"
    f.write_bytes(subprocess.run(["git", "-C", str(ROOT), "show", f"{BASE}:assets/builder3d.html"], capture_output=True, check=True).stdout)
    return f.as_uri()
