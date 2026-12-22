/* 個資偵測（只在瀏覽器本機執行，不上傳）。
   只抓「格式明確」的項目；敘述式的個資（例如「某同學因故休學」）抓不到，仍要靠使用者自己確認。 */
const PII=(function(){
 const KINDS=[
  ["id","身分證／居留證號","[身分證]"],["mobile","手機號碼","[手機]"],["email","電子郵件","[email]"],
  ["acct","銀行帳號／信用卡號","[帳號]"],["sid","學號","[學號]"],["dob","生日／出生日期","[生日]"],
  ["addr","地址","[地址]"],["phone","市話／分機","[電話]"]];
 const LABEL={},MASK={};KINDS.forEach(k=>{LABEL[k[0]]=k[1];MASK[k[0]]=k[2]});
 const luhn=s=>{const d=s.replace(/\D/g,"");let sum=0,alt=false;for(let i=d.length-1;i>=0;i--){let n=+d[i];if(alt){n*=2;if(n>9)n-=9}sum+=n;alt=!alt}return d.length>=13&&sum%10===0};
 const RULES=[
  ["id",/(?<![A-Za-z0-9])[A-Za-z][12489]\d{8}(?!\d)/g],
  ["mobile",/(?<!\d)(?:\+?886[-\s]?|0)9\d{2}[-\s]?\d{3}[-\s]?\d{3}(?!\d)/g],
  ["email",/[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}/g],
  ["acct",/(?<!\d)(?:\d{4}[-\s]?){3}\d{4}(?!\d)/g,m=>luhn(m[0])],
  ["acct",/(?:帳號|帳戶|匯款帳號|戶號)[:：\s]*\d[\d\-\s]{8,18}\d/g],
  ["sid",/(?:學號|Student\s*ID)[:：\s]*[A-Za-z]?\d{8,9}/gi],
  ["dob",/(?:生日|出生(?:日期|年月日)?|DOB|Birthday)[:：\s]*(?:民國\s*)?\d{2,4}\s*[年\/.\-]\s*\d{1,2}\s*[月\/.\-]\s*\d{1,2}\s*日?/gi],
  ["addr",/[\u4e00-\u9fff]{2,3}[縣市](?:[\u4e00-\u9fff]{1,4}[區鄉鎮市])?[\u4e00-\u9fff\d]{1,12}?(?:路|街|大道)(?:[一二三四五六七八九十\d]+段)?(?:\d+巷)?(?:\d+弄)?\d+號(?:之\d+)?(?:[之\-]?\d+樓)?/g],
  ["addr",/[\u4e00-\u9fff]{1,8}(?:路|街)(?:[一二三四五六七八九十]+段)?(?:\d+巷)?(?:\d+弄)?\d+號(?:之\d+)?(?:[之\-]?\d+樓)?/g],
  ["phone",/(?<!\d)\(?0\d{1,2}\)?[-\s]?\d{3,4}[-\s]?\d{3,4}(?:\s*(?:#|分機|ext\.?|轉)\s*\d{1,6})?(?!\d)/gi],
  ["phone",/(?:分機|ext\.?)\s*\d{3,6}/gi]];

 /* 回傳 [{kind,start,end,text}]，不重疊，依位置排序 */
 function scan(text){
  const taken=[],out=[];
  const free=(a,b)=>!taken.some(r=>a<r[1]&&b>r[0]);
  for(const [kind,re,ok,grp] of RULES){
   re.lastIndex=0;let m;
   while((m=re.exec(text))){
    if(m[0]==="")re.lastIndex++;
    if(ok&&!ok(m))continue;
    let s=m.index,e=s+m[0].length;
    if(grp){const g=m[grp];if(!g)continue;s=m.index+m[0].indexOf(g);e=s+g.length}
    if(!free(s,e))continue;
    taken.push([s,e]);out.push({kind,start:s,end:e,text:text.slice(s,e)});
   }
  }
  return out.sort((a,b)=>a.start-b.start);
 }
 /* 整理成每一類一筆：{kind,label,count,items:[{start,end,text,ctx}]} */
 function group(text,found){
  const by={};
  for(const f of found){(by[f.kind]=by[f.kind]||[]).push(f)}
  return KINDS.filter(k=>by[k[0]]).map(k=>({kind:k[0],label:k[1],count:by[k[0]].length,
   items:by[k[0]].map(f=>({start:f.start,end:f.end,text:f.text,ctx:(text.slice(Math.max(0,f.start-8),f.start)+"【"+f.text+"】"+text.slice(f.end,f.end+8)).replace(/\s+/g," ")}))}));
 }
 /* 把指定類別的命中處換成 [身分證] 之類的占位字 */
 function mask(text,found,kinds){
  const set=new Set(kinds);let out=text;
  for(const f of found.slice().sort((a,b)=>b.start-a.start))if(set.has(f.kind))out=out.slice(0,f.start)+MASK[f.kind]+out.slice(f.end);
  return out;
 }
 return {scan,group,mask,LABEL,MASK,KINDS};
})();
if(typeof module!=="undefined")module.exports=PII;
