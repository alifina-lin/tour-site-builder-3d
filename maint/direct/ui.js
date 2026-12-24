/* 匯入文件與表格修補的介面 */
(function () {
  const dlg = $("#ddlg"), editor = $("#edlg"), undo = [];
  let pending = null;
  const fail = (e) => { $("#derr").textContent = (e && e.message) || "讀取失敗。"; };
  function apply(result) {
    if (result.needsMap) {
      const box = $("#dmap");
      box.hidden = false;
      box.querySelectorAll("select").forEach((s) => {
        s.innerHTML = '<option value="">（不使用）</option>' + result.needsMap.map((h) => "<option>" + esc(h) + "</option>").join("");
        s.value = result.guess[s.dataset.role] || "";
      });
      $("#derr").textContent = "認不出哪一欄是名稱，請在下面指定。";
      box.querySelector("select").focus();
      return;
    }
    const before = $("#src").value;
    if (before.trim()) undo.push(before);
    $("#src").value = Direct.serialize(result.X, "");
    $("#notes").innerHTML = "<b>匯入說明</b><ul>" + result.notes.map((n) => "<li>" + esc(n) + "</li>").join("") + "</ul>";
    $("#notes").hidden = false;
    dlg.close();
    run();
  }
  async function go(input, map) {
    $("#derr").textContent = "";
    try { apply(await Direct.convert(input, map)); } catch (e) { fail(e); }
  }
  $("#dopen").addEventListener("click", () => { $("#derr").textContent = ""; $("#dmap").hidden = true; $("#dfile").value = ""; dlg.showModal(); });
  $("#dx3").addEventListener("click", () => dlg.close());
  $("#dfile").addEventListener("change", (e) => { pending = e.target.files[0]; if (pending) go(pending); });
  $("#dgo").addEventListener("click", () => go($("#dtext").value));
  $("#dapply").addEventListener("click", () => {
    const map = Object.fromEntries(Array.from($("#dmap").querySelectorAll("select"), (s) => [s.dataset.role, s.value]));
    if (!map.name) { $("#derr").textContent = "請至少指定名稱欄。"; return; }
    go(pending, map);
  });

  let X = null;
  const sheetSelect = $("#esheet");
  SHEETS.forEach((n) => sheetSelect.add(new Option(n, n)));
  const label = (sheet, row, col) => sheet + " 第 " + row + " 列 " + col;
  function write() {
    $("#src").value = Direct.serialize(X, $("#src").value);
    later();
    listDiag();
  }
  function listDiag() {
    const found = Direct.diagnose(X);
    $("#diag").innerHTML = found.length ? "" : "<li>沒有需要修補的項目。</li>";
    for (const d of found) {
      const li = document.createElement("li"), b = document.createElement("button");
      b.type = "button";
      b.textContent = d.sheet + " 第 " + d.row + " 列「" + d.col + "」：" + d.reason;
      b.addEventListener("click", () => {
        sheetSelect.value = d.sheet;
        grid();
        const input = Array.from($("#egrid").querySelectorAll("input")).find((x) => x.getAttribute("aria-label") === label(d.sheet, d.row, d.col));
        if (input) { input.focus(); input.select(); }
      });
      li.appendChild(b);
      $("#diag").appendChild(li);
    }
  }
  function grid() {
    const sheet = sheetSelect.value, rows = X[sheet] || [], heads = HEAD[sheet].slice();
    rows.forEach((r) => Object.keys(r).forEach((k) => { if (!heads.includes(k)) heads.push(k); }));
    const table = $("#egrid");
    table.innerHTML = "<thead><tr><th scope='col'>列</th>" + heads.map((h) => "<th scope='col'>" + esc(h) + "</th>").join("") + "</tr></thead><tbody></tbody>";
    rows.forEach((r, i) => {
      const tr = table.tBodies[0].insertRow();
      tr.insertCell().textContent = i + 1;
      heads.forEach((h) => {
        const input = document.createElement("input");
        input.value = r[h] || "";
        input.setAttribute("aria-label", label(sheet, i + 1, h));
        input.addEventListener("focus", () => { input.dataset.before = $("#src").value; });
        input.addEventListener("input", () => {
          if (input.dataset.before !== undefined) { undo.push(input.dataset.before); delete input.dataset.before; }
          r[h] = input.value;
          write();
        });
        tr.insertCell().appendChild(input);
      });
    });
    if (!rows.length) table.tBodies[0].insertRow().insertCell().textContent = "這張表沒有資料。";
  }
  function reload() { X = parse($("#src").value).X; grid(); listDiag(); }
  $("#editbtn").addEventListener("click", () => {
    if (!$("#src").value.trim()) { $("#msg").textContent = "還沒有資料可以修補，請先匯入文件或貼上內容。"; return; }
    $("#estat").textContent = "";
    reload();
    editor.showModal();
  });
  $("#ex").addEventListener("click", () => editor.close());
  sheetSelect.addEventListener("change", grid);
  $("#fix").addEventListener("click", () => {
    const result = Direct.autofix(X);
    if (result.changed) {
      undo.push($("#src").value);
      X = result.X;
      write();
      grid();
      run();
    }
    $("#estat").textContent = result.changed ? "已修補 " + result.changed + " 處，可按「復原」。" : "沒有可以安全自動修補的項目。";
  });
  $("#undo").addEventListener("click", () => {
    if (!undo.length) { $("#estat").textContent = "沒有可以復原的步驟。"; return; }
    $("#src").value = undo.pop();
    reload();
    run();
    $("#estat").textContent = "已復原上一步。";
  });
})();
