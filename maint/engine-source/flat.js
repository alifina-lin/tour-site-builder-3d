/* 2D 文字版：不依賴 canvas。WebGL 不能用、畫面中斷或手動切換時顯示。必須在 3D 主程式之前執行。 */
(function () {
  "use strict";
  var source = document.getElementById("site-data"), data;
  try { data = JSON.parse(source.textContent); } catch (e) { return; }
  var str = function (v) { return String(v == null ? "" : v).trim(); };
  var safeUrl = function (u) { return /^(https?:|mailto:)/i.test(str(u)) ? str(u) : ""; };
  /* 資料裡的連結只放行 http／https／mailto（3D 卡片也讀同一份資料） */
  (data.entities || []).forEach(function (e) { (e.resources || []).forEach(function (r) { r.url = safeUrl(r.url); }); });
  (data.sources || []).forEach(function (s) { s.url = safeUrl(s.url); });
  source.textContent = JSON.stringify(data).replace(/</g, "\\u003c");

  var probe = document.createElement("canvas"), webgl = false;
  try { webgl = !!(probe.getContext("webgl2") || probe.getContext("webgl")); } catch (e) { webgl = false; }
  window.__flatOnly = !webgl;

  function el(tag, text, attrs) {
    var n = document.createElement(tag);
    if (str(text)) n.textContent = str(text);
    for (var k in attrs || {}) n.setAttribute(k, attrs[k]);
    return n;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  var line = function (label, value) { return str(value) ? el("p", (label ? label + "：" : "") + str(value)) : null; };
  var sources = {};
  (data.sources || []).forEach(function (s) { sources[s.id] = s; });
  function stats(list) {
    var ok = list.filter(function (s) { return s && str(s.value) && str(s.unit) && str(s.label) && str(s.year) && sources[s.src]; });
    if (!ok.length) return null;
    var ul = el("ul");
    ok.forEach(function (s) { add(ul, el("li", s.label + "：" + s.value + " " + s.unit + "（" + s.year + "，" + sources[s.src].name + "）")); });
    return ul;
  }
  function link(name, url) {
    return url ? el("a", name, { href: url, target: "_blank", rel: "noopener noreferrer" }) : el("span", name);
  }
  function entity(e) {
    var a = el("article", "", { "data-ent": e.id });
    add(a, el("h3", e.name), line("", e.highlight), stats([e.stat1, e.stat2]), line("", e.intro), line("沿革", e.history), line("怎麼使用／申請", e.howto));
    var res = (e.resources || []).filter(function (r) { return str(r.name); });
    if (res.length) {
      var ul = el("ul");
      res.forEach(function (r) { add(ul, add(el("li"), link(r.name, r.url))); });
      add(a, el("h4", "相關資源"), ul);
    }
    return add(a, line("聯絡窗口", e.contact));
  }

  var flat = el("main", "", { id: "flat", "aria-label": "文字版內容" });
  flat.hidden = true;
  var wrap = el("div", "", { "class": "wrap" });
  var status = el("p", "", { role: "status" });
  var back = el("button", "回到 3D 畫面", { type: "button", id: "to3d" });
  var title = el("h1", data.site.title || "導覽網站", { tabindex: "-1" });
  add(wrap, back, status, title, line("", data.site.subtitle), line("", data.site.tagline), line("", data.site.intro));

  var cats = data.categories || [], used = {};
  cats.forEach(function (c) {
    var section = el("section", "", { "data-cat": c.id });
    if (/^#[0-9a-f]{6}$/i.test(c.color)) section.style.setProperty("--c", c.color);
    add(section, el("h2", c.name), line("", c.pitch));
    (data.entities || []).forEach(function (e) { if (e.cat === c.id) { used[e.id] = true; add(section, entity(e)); } });
    add(wrap, section);
  });
  var rest = (data.entities || []).filter(function (e) { return !used[e.id]; });
  if (rest.length) {
    var other = add(el("section"), el("h2", "其他"));
    rest.forEach(function (e) { add(other, entity(e)); });
    add(wrap, other);
  }
  if ((data.steps || []).length) {
    var ol = el("ol");
    data.steps.forEach(function (s) {
      var li = el("li", "", { "data-step": "" });
      add(li, el("h3", s.headline), line("", s.sub), stats(s.stats || []), str(s.caseText) ? line(s.caseType || "案例", s.caseText) : null, line("", s.body));
      if (str(s.image)) {
        var img = el("img", "", { src: "images/" + encodeURIComponent(s.image), alt: s.headline || "" });
        img.onerror = function () { img.remove(); };
        add(li, img);
      }
      add(ol, li);
    });
    add(wrap, el("h2", "導覽路線"), ol);
  }
  var dyn = (data.dynamics || []).filter(function (d) { return str(d.name); });
  if (dyn.length) {
    var dl = el("ul");
    dyn.forEach(function (d) { add(dl, el("li", d.name + (str(d.meaning) ? "：" + d.meaning : "") + (str(d.label) ? "（" + d.label + "）" : ""))); });
    add(wrap, el("h2", "場景裡的動態元素"), dl);
  }
  add(wrap, line("", data.site.outro), line("", data.site.cta));
  if ((data.sources || []).length) {
    var sl = el("ul");
    data.sources.forEach(function (s) {
      var li = add(el("li"), link(s.name, s.url));
      add(li, el("span", "（" + [s.year, s.method, s.provider].filter(str).join("；") + "）"));
      add(sl, li);
    });
    add(wrap, el("h2", "資料來源"), sl);
  }
  add(flat, wrap);

  var toggle = el("button", "文字版", { type: "button", id: "toflat" });
  var lost = false, showing = false, patched = false;
  function others() { return Array.prototype.filter.call(document.body.children, function (n) { return n !== flat && n.tagName !== "SCRIPT"; }); }
  function show(message) {
    showing = true;
    status.textContent = message || "";
    flat.hidden = false;
    document.body.classList.add("flat");
    others().forEach(function (n) { n.inert = true; });
    if (window.__tour) window.__tour.setPlaying(false);
    title.focus();
  }
  function hide() {
    showing = false;
    flat.hidden = true;
    document.body.classList.remove("flat");
    others().forEach(function (n) { n.inert = false; });
    toggle.focus();
  }
  toggle.addEventListener("click", function () { show(""); });
  back.addEventListener("click", function () { if (lost) location.reload(); else hide(); });
  /* 文字版開著時，不讓 3D 導覽的鍵盤快速鍵接手 */
  window.addEventListener("keydown", function (e) { if (showing) e.stopPropagation(); }, true);
  document.addEventListener("webglcontextlost", function (e) {
    if (!e.target.closest || !e.target.closest("#stage")) return;
    e.preventDefault();
    lost = true;
    show("3D 畫面中斷，已改用文字版。按「回到 3D 畫面」會重新載入。");
  }, true);

  document.body.appendChild(flat);
  if (!webgl) {
    back.hidden = true;
    show("這個瀏覽器目前無法顯示 3D，以下是完整的文字版。");
    return;
  }
  (document.getElementById("tg") || document.body).appendChild(toggle);
  window.addEventListener("load", function () {
    if (!window.__tour) { back.hidden = true; show("3D 畫面沒有啟動，以下是完整的文字版。"); return; }
    if (patched) return;
    patched = true;
    var renderer = window.__tour.renderer, render = renderer.render.bind(renderer);
    renderer.render = function (scene, camera) { if (!showing && !renderer.getContext().isContextLost()) render(scene, camera); };
  });
})();
