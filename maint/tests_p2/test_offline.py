import pytest
from conftest import evidence, export, site_data

LOG = []


@pytest.mark.parametrize("tpl", ["islands", "tower", "market"])
def test_single_file_offline(box, tmp_path, tpl):
    path = export(box, tmp_path, tpl=tpl)
    pg = box.page(path.as_uri())
    pg.context.set_offline(True)
    pg.reload()
    pg.wait_for_function("window.__tour", timeout=60000)
    pg.click("#toflat")
    assert site_data(path)["entities"][0]["name"] in pg.text_content("#flat")
    assert box.external == []
    LOG.append({"template": tpl, "protocol": "file:", "bytes": path.stat().st_size, "external_requests": list(box.external)})
    evidence("offline-network.json", LOG)
