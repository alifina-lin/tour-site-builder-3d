/* 讀取上傳的文件，取出純文字（全部在瀏覽器本機完成，不上傳）。
   支援：txt／md／csv／tsv／html、docx、pptx、xlsx、pdf（有文字層的）。 */
const DocRead=(function(){
 const MAX_BYTES=25*1024*1024;
 const dec=(buf)=>{try{return new TextDecoder("utf-8",{fatal:true}).decode(buf)}catch(e){try{return new TextDecoder("big5").decode(buf)}catch(e2){return new TextDecoder("utf-8").decode(buf)}}};
 /* ── 最小的 zip 讀取器（docx／pptx／xlsx 都是 zip） ── */
 async function inflateRaw(u8){
  if(typeof DecompressionStream==="undefined")throw new Error("這個瀏覽器太舊，無法解壓縮 Office 檔案，請改用最新版 Chrome／Edge／Safari。");
  const ds=new DecompressionStream("deflate-raw"),w=ds.writable.getWriter();w.write(u8);w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
 }
 function unzip(buf){
  const u8=new Uint8Array(buf),dv=new DataView(buf);let e=-1;
  for(let i=u8.length-22;i>=Math.max(0,u8.length-66000);i--)if(dv.getUint32(i,true)===0x06054b50){e=i;break}
  if(e<0)throw new Error("不是有效的 Office 檔案（找不到 zip 結構）。");
  const n=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const files={};
  for(let i=0;i<n;i++){
   if(dv.getUint32(p,true)!==0x02014b50)break;
   const flag=dv.getUint16(p+8,true),meth=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),el=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),off=dv.getUint32(p+42,true);
   const name=new TextDecoder("utf-8").decode(u8.subarray(p+46,p+46+nl));
   files[name]={meth,csize,off,enc:flag&1};p+=46+nl+el+cl;
  }
  const get=async name=>{
   const f=files[name];if(!f)return null;
   if(f.enc)throw new Error("這個檔案有設密碼，請先解除密碼再上傳。");
   const lh=f.off,nl=dv.getUint16(lh+26,true),el=dv.getUint16(lh+28,true),st=lh+30+nl+el,raw=u8.subarray(st,st+f.csize);
   const bytes=f.meth===0?raw:await inflateRaw(raw);return new TextDecoder("utf-8").decode(bytes);
  };
  return {names:Object.keys(files),get};
 }
 const xml=s=>new DOMParser().parseFromString(s,"application/xml");
 const ln=n=>n.localName;
 const kids=n=>Array.prototype.slice.call(n.childNodes).filter(c=>c.nodeType===1);
 /* 一個段落的文字：w:t／a:t 取字，tab、換行補上 */
 function paraText(p){
  let s="";
  (function w(n){for(const c of kids(n)){const l=ln(c);if(l==="t")s+=c.textContent;else if(l==="tab")s+="\t";else if(l==="br"||l==="cr")s+="\n";else if(l==="instrText"||l==="delText")continue;else w(c)}})(p);
  return s;
 }
 async function readDocx(z){
  const d=await z.get("word/document.xml");if(!d)throw new Error("這個 docx 裡找不到內文。");
  const doc=xml(d),out=[];
  (function walk(n){
   for(const c of kids(n)){
    const l=ln(c);
    if(l==="p")out.push(paraText(c));
    else if(l==="tbl"){for(const tr of kids(c).filter(x=>ln(x)==="tr"))out.push(kids(tr).filter(x=>ln(x)==="tc").map(tc=>kids(tc).filter(x=>ln(x)==="p").map(paraText).join(" ").trim()).join(" | "));out.push("")}
    else if(l==="body"||l==="sdt"||l==="sdtContent"||l==="document")walk(c);
   }
  })(doc.documentElement);
  return out.join("\n").replace(/\n{3,}/g,"\n\n").trim();
 }
 async function readPptx(z){
  const slides=z.names.filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>parseInt(a.match(/(\d+)\.xml/)[1])-parseInt(b.match(/(\d+)\.xml/)[1]));
  if(!slides.length)throw new Error("這個 pptx 裡找不到投影片。");
  const out=[];
  for(let i=0;i<slides.length;i++){
   const d=xml(await z.get(slides[i])),ps=[];
   (function w(n){for(const c of kids(n)){if(ln(c)==="p")ps.push(paraText(c));else w(c)}})(d.documentElement);
   const num=slides[i].match(/(\d+)\.xml/)[1];let note="";
   const nf="ppt/notesSlides/notesSlide"+num+".xml";
   if(z.names.indexOf(nf)>=0){const nd=xml(await z.get(nf)),np=[];(function w(n){for(const c of kids(n)){if(ln(c)==="p")np.push(paraText(c));else w(c)}})(nd.documentElement);note=np.join(" ").replace(/\s+/g," ").trim();if(/^\d*$/.test(note))note=""}
   out.push("【第 "+(i+1)+" 張投影片】\n"+ps.filter(s=>s.trim()).join("\n")+(note?"\n（講者備註）"+note:""));
  }
  return out.join("\n\n");
 }
 const colIdx=r=>{const m=/^([A-Z]+)/.exec(r);if(!m)return 0;let n=0;for(const ch of m[1])n=n*26+ch.charCodeAt(0)-64;return n-1};
 async function readXlsx(z){
  const ss=[];const sst=await z.get("xl/sharedStrings.xml");
  if(sst)for(const si of Array.prototype.slice.call(xml(sst).getElementsByTagName("*")).filter(x=>ln(x)==="si")){let s="";(function w(n){for(const c of kids(n)){if(ln(c)==="t")s+=c.textContent;else if(ln(c)!=="rPh")w(c)}})(si);ss.push(s)}
  const wb=xml(await z.get("xl/workbook.xml")),rels=xml((await z.get("xl/_rels/workbook.xml.rels"))||"<r/>");
  const target={};Array.prototype.slice.call(rels.getElementsByTagName("*")).forEach(r=>{if(ln(r)==="Relationship")target[r.getAttribute("Id")]=r.getAttribute("Target")});
  const sheets=Array.prototype.slice.call(wb.getElementsByTagName("*")).filter(x=>ln(x)==="sheet");
  const out=[];let rowsTotal=0;
  for(const sh of sheets){
   const rid=sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id")||sh.getAttribute("r:id");
   let tg=target[rid];if(!tg)continue;tg=tg.replace(/^\//,"");const path=tg.indexOf("xl/")===0?tg:"xl/"+tg;
   const sx=await z.get(path);if(!sx)continue;
   const rows=[];
   for(const row of Array.prototype.slice.call(xml(sx).getElementsByTagName("*")).filter(x=>ln(x)==="row")){
    const cells=[];
    for(const c of kids(row).filter(x=>ln(x)==="c")){
     const t=c.getAttribute("t"),vEl=kids(c).find(x=>ln(x)==="v"),isEl=kids(c).find(x=>ln(x)==="is");let v="";
     if(t==="s"&&vEl)v=ss[parseInt(vEl.textContent,10)]||"";else if(t==="inlineStr"&&isEl)v=isEl.textContent;else if(vEl)v=vEl.textContent;
     cells[colIdx(c.getAttribute("r")||"A1")]=String(v).replace(/[\t\n]+/g," ");
    }
    if(cells.some(x=>x))rows.push(Array.from(cells,x=>x||"").join("\t"));
    if(++rowsTotal>3000)break;
   }
   out.push("【工作表：" + sh.getAttribute("name") + "】\n" + rows.join("\n"));
   if(rowsTotal>3000){out.push("（列數太多，只讀前 3000 列）");break}
  }
  return out.join("\n\n");
 }
 /* ── PDF：用內嵌的 pdf.js（第一次讀 PDF 才載入，全程離線） ── */
 let pdfReady=null;
 async function gunzipB64(b64){
  const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  const ds=new DecompressionStream("gzip"),w=ds.writable.getWriter();w.write(u);w.close();return new Uint8Array(await new Response(ds.readable).arrayBuffer());
 }
 function loadPdfjs(){
  if(pdfReady)return pdfReady;
  pdfReady=(async()=>{
   const a=document.getElementById("pdfjs-lib"),b=document.getElementById("pdfjs-worker");
   if(!a||!b||!a.textContent.trim())throw new Error("這份小幫手沒有內建 PDF 讀取功能，請先把 PDF 另存成 Word／純文字，或直接複製文字貼上。");
   const lib=await gunzipB64(a.textContent.trim()),wk=await gunzipB64(b.textContent.trim());
   const libUrl=URL.createObjectURL(new Blob([lib],{type:"text/javascript"}));
   await new Promise((ok,no)=>{const s=document.createElement("script");s.src=libUrl;s.onload=ok;s.onerror=()=>no(new Error("PDF 讀取元件載入失敗"));document.head.appendChild(s)});
   const wurl=URL.createObjectURL(new Blob([wk],{type:"text/javascript"}));
   window.pdfjsLib.GlobalWorkerOptions.workerSrc=wurl;
   try{window.pdfjsLib.GlobalWorkerOptions.workerPort=new Worker(wurl)}catch(e){/* 不行就讓 pdf.js 自己退回主執行緒 */}
   return window.pdfjsLib;
  })();
  pdfReady.catch(()=>{pdfReady=null});
  return pdfReady;
 }
 async function readPdf(buf){
  const lib=await loadPdfjs();
  const pdf=await lib.getDocument({data:new Uint8Array(buf),isEvalSupported:false,disableFontFace:true}).promise;
  const out=[];let chars=0;
  for(let i=1;i<=pdf.numPages&&i<=200;i++){
   const tc=await (await pdf.getPage(i)).getTextContent();let s="",lastY=null;
   for(const it of tc.items){
    if(lastY!==null&&Math.abs(it.transform[5]-lastY)>2)s+="\n";
    s+=it.str;lastY=it.transform[5];
    if(it.hasEOL)s+="\n";
   }
   s=s.replace(/[\u2e80-\u2fdf\uf900-\ufaff]/g,c=>c.normalize("NFKC")).replace(/[ \t]+\n/g,"\n").replace(/\n{3,}/g,"\n\n").trim();chars+=s.length;
   out.push("【第 "+i+" 頁】\n"+s);
  }
  if(chars<Math.min(pdf.numPages,200)*15)throw new Error("這份 PDF 幾乎讀不到文字，可能是掃描檔（圖片）。小幫手不支援文字辨識，請改傳有文字的版本，或自行貼上文字。");
  return out.join("\n\n")+(pdf.numPages>200?"\n（頁數太多，只讀前 200 頁）":"");
 }
 /* ── 對外：讀一個 File，回傳 {text,note} ── */
 async function read(file){
  if(file.size>MAX_BYTES)throw new Error("檔案超過 25 MB，請縮小或分段。");
  const name=file.name||"",ext=(name.split(".").pop()||"").toLowerCase(),buf=await file.arrayBuffer();let text;
  if(["txt","md","markdown","csv","tsv","json"].indexOf(ext)>=0)text=dec(buf);
  else if(ext==="html"||ext==="htm"){const d=new DOMParser().parseFromString(dec(buf),"text/html");d.querySelectorAll("script,style,noscript").forEach(x=>x.remove());text=(d.body&&d.body.innerText||d.documentElement.textContent||"").replace(/\n{3,}/g,"\n\n")}
  else if(ext==="docx")text=await readDocx(unzip(buf));
  else if(ext==="pptx")text=await readPptx(unzip(buf));
  else if(ext==="xlsx")text=await readXlsx(unzip(buf));
  else if(ext==="pdf")text=await readPdf(buf);
  else if(["doc","ppt","xls","odt","odp","ods","rtf","pages","key","numbers"].indexOf(ext)>=0)throw new Error("舊版或其他格式（."+ext+"）讀不了，請另存成 .docx／.pptx／.xlsx／.pdf 再上傳。");
  else throw new Error("不支援這種檔案（."+ext+"）。可以上傳 txt、md、csv、docx、pptx、xlsx、pdf，或直接把文字貼上。");
  text=text.replace(/\r/g,"").replace(/\u0000/g,"").trim();
  if(!text)throw new Error("沒有讀到任何文字，檔案可能是空的或只有圖片。");
  return {text,note:"已讀取「"+name+"」，共 "+text.length.toLocaleString()+" 字。"};
 }
 return {read,_unzip:unzip,_readDocx:readDocx,_readPptx:readPptx,_readXlsx:readXlsx};
})();
