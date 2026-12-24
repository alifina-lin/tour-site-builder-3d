/* 原始文件直轉六張表：全部在瀏覽器本機、用固定規則完成，不呼叫 AI、不連網。 */
const Direct = (function () {
  const MAX_BYTES = 25 * 1024 * 1024, MAX_UNZIPPED = 100 * 1024 * 1024, MAX_STEPS = 12;
  const PALETTE = ["#c8643b", "#3f86a8", "#6f9a56", "#a07bb5", "#c0a043", "#d0708a"];
  const clean = (s) => String(s == null ? "" : s).replace(/[\r\n\t]+/g, " ").replace(/\u0000/g, "").trim();
  const firstSentence = (s, n) => {
    const head = (clean(s).split(/(?<=[。！？!?；;])/)[0] || "").replace(/[。；;]$/, "");
    return head.length > n ? head.slice(0, n - 1) + "…" : head;
  };
  const stem = (name) => clean(String(name || "").replace(/\.[^.]+$/, ""));

  /* ── 讀取：轉成 {h:層級,text} 或 {p:內文} 的序列 ── */
  function inline(text, links, state) {
    return text.replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (m, alt, url) => { state.images++; return "（圖片未匯入：" + (alt ? alt + " " : "") + url + "）"; })
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
        if (/^(https?:|mailto:)/i.test(url)) { links.push({ name: label, url }); return label; }
        return label + "（" + url + "）";
      });
  }
  function markdown(lines, state) {
    const out = [];
    for (const raw of lines) {
      const h = raw.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
      const links = [];
      if (h) out.push({ h: h[1].length, text: clean(inline(h[2], links, state)), links });
      else {
        const t = clean(inline(raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""), links, state));
        if (t && !/^[-=*_]{3,}$/.test(t)) out.push({ p: t, links });
      }
    }
    return out;
  }
  const NUMBERING = [/^[一二三四五六七八九十]+[、.．]\s*/, /^[（(][一二三四五六七八九十]+[）)]\s*/, /^\d+[.、)．]\s*/, /^(?:[（(]\d+[）)]|[-*•‧·])\s*/];
  function outline(lines, state) {
    const rows = lines.filter((l) => l.trim()).map((l) => {
      const lead = l.match(/^[ \t\u3000]*/)[0];
      const indent = lead.replace(/\t/g, "    ").replace(/\u3000/g, "  ").length;
      let text = l.slice(lead.length).trim(), number = -1;
      NUMBERING.forEach((re, i) => { if (number < 0 && re.test(text)) { number = i; text = text.replace(re, ""); } });
      return { indent, number, text };
    });
    const widths = [...new Set(rows.map((r) => r.indent))].sort((a, b) => a - b);
    const marks = [...new Set(rows.map((r) => r.number).filter((n) => n >= 0))].sort((a, b) => a - b);
    let depth;
    if (widths.length > 1) depth = rows.map((r) => widths.indexOf(r.indent));
    else if (marks.length > 1) depth = rows.map((r) => (r.number >= 0 ? marks.indexOf(r.number) : marks.length));
    else return null;
    const max = Math.max(...depth);
    return rows.map((r, i) => {
      const links = [], text = clean(inline(r.text, links, state));
      const leaf = !(depth[i + 1] > depth[i]);
      return leaf && max >= 2 && depth[i] === max ? { p: text, links } : { h: depth[i] + 1, text, links };
    });
  }
  function fromText(text, state) {
    const lines = String(text).replace(/\r/g, "").split("\n");
    if (lines.some((l) => /^\s{0,3}#{1,6}\s+\S/.test(l))) return markdown(lines, state);
    return outline(lines, state) || markdown(lines, state);
  }

  const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
  const all = (node, name) => Array.from(node.getElementsByTagName("*")).filter((x) => x.localName === name);
  const attr = (node, name) => { if (!node) return null; const a = Array.from(node.attributes).find((x) => x.localName === name); return a ? a.value : null; };
  const textOf = (p) => all(p, "t").map((t) => t.textContent).join("");

  function guardZip(buf) {
    const u = new DataView(buf);
    let end = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (u.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error("不是有效的 Office 檔案（找不到 zip 結構）。");
    let p = u.getUint32(end + 16, true), total = 0;
    for (let i = 0; i < u.getUint16(end + 10, true) && u.getUint32(p, true) === 0x02014b50; i++) {
      total += u.getUint32(p + 24, true);
      p += 46 + u.getUint16(p + 28, true) + u.getUint16(p + 30, true) + u.getUint16(p + 32, true);
    }
    if (total > MAX_UNZIPPED) throw new Error("這個檔案解壓後太大（超過 100 MB），請縮小或分段。");
    return DocRead._unzip(buf);
  }

  async function docxBlocks(z, state) {
    const main = await z.get("word/document.xml");
    if (!main) throw new Error("這個 docx 裡找不到內文。");
    const styles = {}, sheet = await z.get("word/styles.xml");
    if (sheet) for (const s of all(xml(sheet), "style")) {
      const name = String(attr(all(s, "name")[0], "val") || "").toLowerCase();
      const outlineLevel = attr(all(s, "outlineLvl")[0], "val");
      const m = name.match(/^(?:heading|標題)\s*(\d)/);
      styles[attr(s, "styleId")] = name === "title" || name === "標題" ? 0 : m ? +m[1] : outlineLevel != null && +outlineLevel < 9 ? +outlineLevel + 1 : null;
    }
    const out = [];
    const walk = (node) => {
      for (const c of Array.from(node.children)) {
        if (c.localName === "p") {
          const text = clean(textOf(c));
          if (!text) continue;
          const style = attr(all(c, "pStyle")[0], "val"), level = style in styles ? styles[style] : null;
          if (level === 0 && !state.title) state.title = text;
          else if (level != null) out.push({ h: level || 1, text, links: [] });
          else out.push({ p: text, links: [] });
        } else if (c.localName === "tbl") {
          for (const tr of all(c, "tr")) {
            const row = clean(all(tr, "tc").map(textOf).join(" | "));
            if (row) out.push({ p: row, links: [] });
          }
        } else walk(c);
      }
    };
    walk(xml(main).documentElement);
    state.images += z.names.filter((n) => n.startsWith("word/media/")).length;
    return out;
  }

  async function pptxBlocks(z, state) {
    const num = (n) => +n.match(/(\d+)\.xml$/)[1];
    const slides = z.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
    if (!slides.length) throw new Error("這個 pptx 裡找不到投影片。");
    const out = [];
    for (let i = 0; i < slides.length; i++) {
      const doc = xml(await z.get(slides[i]));
      let title = "";
      const lines = [];
      for (const shape of all(doc, "sp").concat(all(doc, "graphicFrame"))) {
        const type = attr(all(shape, "ph")[0], "type");
        const paragraphs = all(shape, "p").map((p) => ({ level: +(attr(all(p, "pPr")[0], "lvl") || 0), text: clean(textOf(p)) })).filter((p) => p.text);
        if (!title && (type === "title" || type === "ctrTitle")) title = paragraphs.map((p) => p.text).join(" ");
        else lines.push(...paragraphs);
      }
      const noteName = "ppt/notesSlides/notesSlide" + num(slides[i]) + ".xml";
      const notes = z.names.includes(noteName) ? clean(all(xml(await z.get(noteName)), "p").map(textOf).join(" ")).replace(/^\d+$|\s+\d+$/g, "") : "";
      if (i === 0 && slides.length > 1 && title && !lines.some((l) => l.level > 0) && lines.length <= 2) {
        state.title = title;
        lines.forEach((l) => out.push({ p: l.text, links: [] }));
        continue;
      }
      out.push({ h: 1, text: title || "第 " + (i + 1) + " 張投影片", links: [] });
      const nested = lines.some((l) => l.level > 0);
      lines.forEach((l) => out.push(nested && l.level === 0 ? { h: 2, text: l.text, links: [] } : { p: l.text, links: [] }));
      if (notes) out.push({ p: "講者備註：" + notes, links: [] });
    }
    state.images += z.names.filter((n) => n.startsWith("ppt/media/")).length;
    state.slides = true;
    return out;
  }

  /* ── 大綱 → 分類與項目 ── */
  function tree(blocks) {
    const root = { level: 0, title: "", body: [], links: [], children: [] }, stack = [root];
    for (const b of blocks) {
      if (b.h) {
        while (stack.length > 1 && stack[stack.length - 1].level >= b.h) stack.pop();
        const node = { level: b.h, title: b.text, body: [], links: b.links.slice(), children: [] };
        stack[stack.length - 1].children.push(node);
        stack.push(node);
      } else {
        const node = stack[stack.length - 1];
        node.body.push(b.p);
        node.links.push(...b.links);
      }
    }
    return root;
  }
  const flatten = (n) => [n.title, ...n.body, ...n.children.map(flatten)].filter(Boolean).join(" ");
  const gather = (n) => [...n.links, ...n.children.flatMap(gather)];
  const toEntity = (n) => ({ name: n.title, intro: [...n.body, ...n.children.map(flatten)].join(" "), links: gather(n) });

  function fromBlocks(blocks, state) {
    const notes = [];
    let root = tree(blocks), title = state.title || "", preamble = root.body.join(" "), top = root.children;
    if (!state.slides && !title && top.length === 1 && top[0].children.some((c) => c.children.length)) {
      title = top[0].title;
      preamble = [preamble, ...top[0].body].filter(Boolean).join(" ");
      top = top[0].children;
    }
    let cats;
    if (!top.length) {
      notes.push("文件裡沒有找到標題或縮排層級：全部放進「內容」分類，每一段是一個項目，名稱取開頭幾個字。");
      cats = [{ name: "內容", pitch: "", items: root.body.map((p) => ({ name: firstSentence(p, 12), intro: p, links: [] })) }];
      cats[0].items.forEach((it, i) => { it.links = i === 0 ? root.links : []; });
      preamble = "";
    } else if (!top.some((c) => c.children.length) && !state.slides) {
      notes.push("文件只有一層標題：放進「內容」分類，每個標題是一個項目。");
      cats = [{ name: "內容", pitch: "", items: top.map(toEntity) }];
    } else {
      notes.push("第一層標題當分類、第二層當項目；更深的層級併入項目簡介。");
      cats = top.map((c) => c.children.length
        ? { name: c.title, pitch: c.body.join(" "), items: c.children.map(toEntity) }
        : { name: c.title, pitch: "", items: [toEntity(c)] });
    }
    if (!cats.length || !cats.some((c) => c.items.length)) throw new Error("沒有讀到可以整理的內容。");
    return build(title || state.fileTitle, preamble, cats, notes, state);
  }

  /* ── 試算表 ── */
  function readSheets(text) {
    const sheets = [];
    for (const l of text.split("\n")) {
      const m = l.match(/^【工作表：(.*)】$/);
      if (m) sheets.push({ name: m[1], rows: [] });
      else if (l.trim() && sheets.length && !l.startsWith("（列數太多")) sheets[sheets.length - 1].rows.push(l.split("\t").map(clean));
    }
    return sheets.filter((s) => s.rows.length);
  }
  const SYNONYMS = {
    category: /^(分類|類別|類型|部門|category)$/i,
    name: /^(名稱|項目|項目名稱|服務|服務名稱|標題|主題|name|title)$/i,
    intro: /^(說明|簡介|內容|描述|介紹|description)$/i,
    highlight: /^(亮點|重點|摘要|一句話亮點)$/i,
  };
  const guess = (heads) => Object.fromEntries(Object.entries(SYNONYMS).map(([k, re]) => [k, heads.find((h) => re.test(h)) || ""]));
  function fromRows(sheets, map, state, notes) {
    const cats = [], index = {};
    let unnamed = 0;
    for (const sheet of sheets) {
      const [heads, ...rows] = sheet.rows;
      const own = map && heads.includes(map.name) ? map : guess(heads);
      if (!own.name) { notes.push("工作表「" + sheet.name + "」認不出名稱欄，沒有匯入。"); continue; }
      const col = (row, key) => (own[key] ? row[heads.indexOf(own[key])] || "" : "");
      notes.push("工作表「" + sheet.name + "」：" + [["category", "分類"], ["name", "名稱"], ["intro", "簡介"], ["highlight", "亮點"]].filter(([k]) => own[k]).map(([k, label]) => "「" + own[k] + "」→" + label).join("、") + (own.category ? "" : "；分類用工作表名稱"));
      const used = Object.values(own).filter(Boolean);
      const extra = heads.filter((h) => h && !used.includes(h));
      if (extra.length) notes.push("其他欄位（" + extra.join("、") + "）以「欄名：值」併入簡介。");
      rows.forEach((row) => {
        const category = col(row, "category") || sheet.name;
        const rest = heads.map((h, i) => (row[i] && !used.includes(h) ? (h || "未命名欄") + "：" + row[i] : "")).filter(Boolean)
          .concat(row.slice(heads.length).filter(Boolean));
        const item = { name: col(row, "name") || "未命名項目 " + ++unnamed, intro: [col(row, "intro"), ...rest].filter(Boolean).join(" "), highlight: col(row, "highlight"), links: [] };
        if (!(category in index)) { index[category] = cats.length; cats.push({ name: category, pitch: "", items: [] }); }
        cats[index[category]].items.push(item);
      });
    }
    if (unnamed) notes.push(unnamed + " 列沒有名稱，先用「未命名項目」代替。");
    if (!cats.length) throw new Error("沒有讀到可以整理的資料列。");
    return build(state.fileTitle, "", cats, notes, state);
  }

  /* ── 組成六張表 ── */
  function build(title, preamble, cats, notes, state) {
    const X = { "1_全站設定": [], "2_類別表": [], "3_步驟表": [], "4_實體表": [], "5_動態元素表": [], "6_來源表": [] };
    const items = [];
    cats.forEach((c, i) => {
      const id = "C" + (i + 1);
      X["2_類別表"].push({ "代號": id, "名稱": clean(c.name), "識別色": PALETTE[i % PALETTE.length], "一句話定位": clean(c.pitch) });
      c.items.forEach((it, j) => items.push({ ...it, id: "e" + (items.length + 1), cat: id, first: j === 0 }));
    });
    for (const it of items) {
      const row = { "代號": it.id, "名稱": clean(it.name), "類別代號": it.cat, "一句話亮點": clean(it.highlight) || firstSentence(it.intro, 28), "簡介": clean(it.intro) };
      it.links.forEach((l, i) => {
        if (i < 3) { row["資源" + (i + 1) + "名稱"] = clean(l.name); row["資源" + (i + 1) + "連結"] = l.url; }
        else row["簡介"] += " " + l.name + " " + l.url;
      });
      X["4_實體表"].push(row);
    }
    const chosen = new Set(items.filter((it) => it.first).slice(0, MAX_STEPS));
    for (const it of items) { if (chosen.size >= MAX_STEPS) break; chosen.add(it); }
    items.filter((it) => chosen.has(it)).forEach((it, i) => X["3_步驟表"].push({ "順序": String(i + 1), "類別代號": it.cat, "實體代號": it.id, "宣告標題": clean(it.name), "說明文字": clean(it.intro) }));
    if (items.length > chosen.size) notes.push("導覽路線放 " + chosen.size + " 步；其餘 " + (items.length - chosen.size) + " 個項目仍在實體表，畫面上可以點開。");
    const name = clean(title) || "導覽網站";
    X["1_全站設定"].push({ "標題": name, "開場標語": "認識" + name, "導言": clean(preamble) || "這份導覽整理了 " + cats.length + " 個分類、" + items.length + " 個項目。", "收束結語": "以上是全部內容，歡迎回到全景逐項查看。" });
    notes.push("系統代填，請改成你的話：開場標語、收束結語" + (clean(preamble) ? "" : "、導言") + "。分類顏色也是自動配的。");
    if (state.images) notes.push("有 " + state.images + " 張圖片沒有匯入（只讀文字）。");
    return { X, notes };
  }

  /* ── 對外 ── */
  async function convert(input, map) {
    const state = { images: 0, title: "", fileTitle: "", slides: false };
    if (typeof input === "string") {
      if (!input.trim()) throw new Error("沒有讀到任何文字。");
      return fromBlocks(fromText(input, state), state);
    }
    const file = input, ext = (file.name.split(".").pop() || "").toLowerCase();
    if (file.size > MAX_BYTES) throw new Error("檔案超過 25 MB，請縮小或分段。");
    state.fileTitle = stem(file.name);
    if (["md", "markdown", "txt"].includes(ext)) return convert((await DocRead.read(file)).text);
    if (ext === "pdf") throw new Error("直接轉換不支援 PDF。請改用 Word 或貼上文字，或使用「進階：用 AI 整理文件」。");
    if (!["docx", "pptx", "xlsx"].includes(ext)) throw new Error("讀不了 ." + ext + "，請另存成 .docx、.pptx、.xlsx、.md 或 .txt。");
    const z = guardZip(await file.arrayBuffer());
    if (ext === "docx") return fromBlocks(await docxBlocks(z, state), state);
    if (ext === "pptx") return fromBlocks(await pptxBlocks(z, state), state);
    const text = await DocRead._readXlsx(z), sheets = readSheets(text);
    const notes = text.includes("（列數太多") ? ["列數超過 3000，只讀了前 3000 列，其餘沒有匯入。"] : [];
    if (!sheets.length) throw new Error("沒有讀到任何資料，試算表是空的。");
    const six = sheets.filter((s) => SHEETS.includes(s.name));
    if (six.length >= 3) {
      const X = Object.fromEntries(SHEETS.map((n) => [n, []]));
      for (const s of six) {
        const [heads, ...rows] = s.rows;
        X[s.name] = rows.map((r) => Object.fromEntries(heads.map((h, i) => [h, r[i] || ""]).filter(([h]) => h)));
      }
      notes.push("偵測到六張表格式，欄位原樣匯入。");
      sheets.filter((s) => !SHEETS.includes(s.name)).forEach((s) => notes.push("工作表「" + s.name + "」不是六張表之一，沒有匯入。"));
      return { X, notes };
    }
    if (!map && !sheets.some((s) => guess(s.rows[0]).name)) return { needsMap: sheets[0].rows[0].filter(Boolean), guess: guess(sheets[0].rows[0]) };
    return fromRows(sheets, map, state, notes);
  }

  /* ── 寫回文字格子（保留表格以外的文字與不認得的欄位） ── */
  const cell = (v) => clean(v).replace(/\|/g, "\\|");
  function serialize(X, previous) {
    const prose = String(previous || "").split("\n").filter((l) => l.trim() && !/^\s{0,3}#{1,4}\s/.test(l) && !/[|\t]/.test(l));
    const tables = SHEETS.map((name) => {
      const rows = X[name] || [];
      const heads = HEAD[name].slice();
      rows.forEach((r) => Object.keys(r).forEach((k) => { if (!heads.includes(k)) heads.push(k); }));
      return ["## " + name, "", "| " + heads.map(cell).join(" | ") + " |", "|" + heads.map(() => "---").join("|") + "|",
        ...rows.map((r) => "| " + heads.map((h) => cell(r[h])).join(" | ") + " |")].join("\n");
    });
    return (prose.length ? prose.join("\n") + "\n\n" : "") + tables.join("\n\n") + "\n";
  }

  /* ── 診斷與可安全自動修補 ── */
  const KEY = { "2_類別表": "代號", "4_實體表": "代號", "6_來源表": "來源代號" };
  const REFS = [["3_步驟表", "類別代號", "2_類別表"], ["3_步驟表", "實體代號", "4_實體表"], ["4_實體表", "類別代號", "2_類別表"]]
    .concat([1, 2, 3].map((k) => ["3_步驟表", "數據" + k + "來源", "6_來源表"]), [1, 2].map((k) => ["4_實體表", "數據" + k + "來源", "6_來源表"]));
  const ids = (X, sheet) => (X[sheet] || []).map((r) => r[KEY[sheet]]).filter(Boolean);
  function diagnose(X) {
    const out = [], push = (sheet, i, col, reason) => out.push({ sheet, row: i + 1, col, reason });
    for (const sheet of SHEETS) (X[sheet] || []).forEach((r, i) => {
      (REQ[sheet] || []).forEach((col) => { if (!r[col]) push(sheet, i, col, "必填欄位是空的"); });
    });
    for (const sheet in KEY) {
      const seen = new Set();
      (X[sheet] || []).forEach((r, i) => {
        const v = r[KEY[sheet]];
        if (v && seen.has(v)) push(sheet, i, KEY[sheet], "代號「" + v + "」重複，參照會指到第一筆");
        seen.add(v);
      });
    }
    (X["2_類別表"] || []).forEach((r, i) => { if (r["識別色"] && !/^#[0-9a-fA-F]{6}$/.test(r["識別色"])) push("2_類別表", i, "識別色", "「" + r["識別色"] + "」不是 #RRGGBB 格式"); });
    for (const [sheet, col, target] of REFS) {
      const known = new Set(ids(X, target));
      (X[sheet] || []).forEach((r, i) => { if (r[col] && !known.has(r[col])) push(sheet, i, col, "「" + r[col] + "」在" + target + "找不到"); });
    }
    return out;
  }
  const loose = (v) => String(v).normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  function autofix(X) {
    const Y = JSON.parse(JSON.stringify(X));
    let changed = 0;
    const set = (row, col, value) => { if (value && row[col] !== value) { row[col] = value; changed++; } };
    for (const [sheet, col, target] of REFS) (Y[sheet] || []).forEach((r) => {
      const known = ids(Y, target);
      if (!r[col] || known.includes(r[col])) return;
      const near = known.filter((k) => loose(k) === loose(r[col]));
      if (near.length === 1) set(r, col, near[0]);
    });
    for (const sheet in KEY) {
      const taken = new Set(ids(Y, sheet)), seen = new Set();
      (Y[sheet] || []).forEach((r, i) => {
        let v = r[KEY[sheet]];
        if (!v || seen.has(v)) {
          const base = v || (sheet === "2_類別表" ? "C" : sheet === "4_實體表" ? "e" : "S") + (i + 1);
          let next = v ? "" : base;
          for (let n = 2; !next || taken.has(next); n++) next = base + "-" + n;
          set(r, KEY[sheet], next);
          v = next;
          taken.add(next);
        }
        seen.add(v);
      });
    }
    (Y["2_類別表"] || []).forEach((r, i) => {
      if (!/^#[0-9a-fA-F]{6}$/.test(r["識別色"] || "")) set(r, "識別色", PALETTE[i % PALETTE.length]);
      if (!r["名稱"]) set(r, "名稱", r["代號"]);
    });
    (Y["4_實體表"] || []).forEach((r) => {
      if (!r["名稱"]) set(r, "名稱", r["代號"]);
      if (!r["簡介"]) set(r, "簡介", r["一句話亮點"] || r["名稱"]);
      if (!r["一句話亮點"]) set(r, "一句話亮點", firstSentence(r["簡介"], 28));
    });
    (Y["3_步驟表"] || []).forEach((r, i) => {
      const e = (Y["4_實體表"] || []).find((x) => x["代號"] === r["實體代號"]) || {};
      if (!r["順序"]) set(r, "順序", String(i + 1));
      if (!r["類別代號"]) set(r, "類別代號", e["類別代號"]);
      if (!r["宣告標題"]) set(r, "宣告標題", e["名稱"]);
      if (!r["說明文字"]) set(r, "說明文字", e["簡介"] || r["宣告標題"]);
    });
    const site = (Y["1_全站設定"] || [])[0];
    if (site) {
      if (!site["標題"]) set(site, "標題", "導覽網站");
      if (!site["開場標語"]) set(site, "開場標語", "認識" + site["標題"]);
      if (!site["導言"]) set(site, "導言", "這份導覽整理了 " + (Y["2_類別表"] || []).length + " 個分類。");
      if (!site["收束結語"]) set(site, "收束結語", "以上是全部內容，歡迎回到全景逐項查看。");
    }
    return { X: Y, changed };
  }
  return { convert, serialize, diagnose, autofix };
})();
