/* NCCULogin — 政大 Google 帳號登入（共用模組）
 *
 * 任何頁面都可以用：先 NCCULogin.init({clientId, tool})，再 NCCULogin.render(元素) 放登入按鈕，
 * 呼叫閘道時用 NCCULogin.call(閘道網址, 內容)，它會自動附上登入憑證與工具代號。
 *
 * 憑證（Google ID token）只放在這個分頁的 sessionStorage，約 1 小時過期，過期前會嘗試無聲續期。
 * 這裡只做「使用者體驗」層級的網域檢查；真正的驗證與擋人在閘道（Gateway.gs）。
 * Google 的 JS（accounts.google.com/gsi/client）只在需要登入時才載入。
 */
const NCCULogin=(function(){
 const cfg={clientId:"",tool:"",domains:["g.nccu.edu.tw","mail2.nccu.tw"]};
 let tok="",user=null,gsi=null,inited=false,pending=null;const subs=[];
 const KEY="nccu_login_v1";
 const emit=()=>subs.forEach(f=>{try{f(user)}catch(e){}});
 const b64=s=>decodeURIComponent(atob(s.replace(/-/g,"+").replace(/_/g,"/")).split("").map(c=>"%"+("00"+c.charCodeAt(0).toString(16)).slice(-2)).join(""));
 function parse(jwt){try{return JSON.parse(b64(String(jwt).split(".")[1]))}catch(e){return null}}
 const allowed=email=>{const m=/@([^@]+)$/.exec(String(email||"").toLowerCase());return !!m&&cfg.domains.indexOf(m[1])>=0};
 function accept(jwt){
  const p=parse(jwt);
  if(!p||!p.email)return {ok:false,message:"登入資料讀不出來，請再試一次。"};
  if(!allowed(p.email))return {ok:false,message:"這個帳號（"+p.email+"）不是政大的 Google 帳號。請改用 "+cfg.domains.map(d=>"@"+d).join(" 或 ")+" 登入。"};
  tok=jwt;user={email:p.email,name:p.name||"",exp:(p.exp||0)*1000};
  try{sessionStorage.setItem(KEY,jwt)}catch(e){}
  return {ok:true};
 }
 function onCred(r){
  const res=accept(r&&r.credential);
  if(pending){const p=pending;pending=null;clearTimeout(p.t);res.ok?p.ok():p.no(new Error(res.message))}
  lastError=res.ok?"":res.message;emit();
 }
 let lastError="";
 function init(o){
  Object.assign(cfg,o||{});
  try{const j=sessionStorage.getItem(KEY);if(j){const p=parse(j);if(p&&p.exp*1000>Date.now()+60000&&allowed(p.email)){tok=j;user={email:p.email,name:p.name||"",exp:p.exp*1000}}}}catch(e){}
 }
 /* 這個環境能不能登入？不能就回傳原因（給畫面顯示），可以就回傳空字串 */
 function unusable(){
  if(!cfg.clientId)return "Google 登入還沒設定完成（管理者需要填入 Google 用戶端 ID）。";
  if(!/^https?:$/.test(location.protocol))return "Google 登入需要從網站網址開啟本頁（直接開啟本機檔案時無法登入）。";
  return "";
 }
 function loadGsi(){
  if(gsi)return gsi;
  gsi=new Promise((ok,no)=>{
   if(window.google&&google.accounts&&google.accounts.id)return ok();
   const s=document.createElement("script");s.src="https://accounts.google.com/gsi/client";s.async=true;
   s.onload=()=>ok();s.onerror=()=>{gsi=null;no(new Error("連不上 Google 登入服務（accounts.google.com），請檢查網路。"))};
   document.head.appendChild(s);
  });
  return gsi;
 }
 async function ready(){
  await loadGsi();
  if(!inited){google.accounts.id.initialize({client_id:cfg.clientId,callback:onCred,auto_select:true,cancel_on_tap_outside:false,use_fedcm_for_prompt:true});inited=true}
 }
 async function render(el){
  try{await ready();el.textContent="";google.accounts.id.renderButton(el,{theme:"outline",size:"large",text:"signin_with",shape:"pill",locale:"zh-TW",logo_alignment:"left"})}
  catch(e){el.textContent=e.message}
 }
 function signOut(){
  tok="";user=null;lastError="";try{sessionStorage.removeItem(KEY)}catch(e){}
  try{if(window.google&&google.accounts&&google.accounts.id)google.accounts.id.disableAutoSelect()}catch(e){}
  emit();
 }
 /* 取得有效的憑證；快過期就嘗試無聲續期（Google 的 One Tap／自動登入），失敗就要求重新登入 */
 async function token(){
  if(!tok)throw Object.assign(new Error("請先登入。"),{code:"auth_required"});
  if(user.exp-Date.now()>120000)return tok;
  await ready();
  await new Promise((ok,no)=>{pending={ok,no,t:setTimeout(()=>{pending=null;no(new Error("登入已過期，請重新登入。"))},8000)};google.accounts.id.prompt()})
   .catch(e=>{signOut();throw Object.assign(e,{code:"auth_required"})});
  return tok;
 }
 /* 呼叫閘道：POST text/plain（避開預檢請求；Apps Script 不支援預檢），附上憑證與工具代號 */
 async function call(url,payload,maxMs){
  const t=await token();
  const ac=new AbortController(),to=setTimeout(()=>ac.abort(),maxMs||290000);let res;
  try{res=await fetch(url,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(Object.assign({},payload,{tool:cfg.tool,id_token:t})),signal:ac.signal})}
  catch(e){clearTimeout(to);throw Object.assign(new Error(e.name==="AbortError"?"等太久了（超過 5 分鐘），閘道或 AI 服務沒有回應。可以改用較快的模型（Haiku）或把文件切短再試。":"連不上閘道。請確認網址正確、網路正常。"),{code:e.name==="AbortError"?"timeout":"network"})}
  clearTimeout(to);
  let j;try{j=await res.json()}catch(e){throw Object.assign(new Error("閘道回應的格式不對。請確認貼的是「網頁應用程式」的 /exec 網址。"),{code:"format"})}
  if(!j.ok){
   if(j.error==="auth_required"||j.error==="auth_invalid")signOut();
   throw Object.assign(new Error(j.message||"服務發生錯誤。"),{code:j.error||"error"});
  }
  return j;
 }
 return {init,render,signOut,token,call,unusable,allowed,get user(){return user},get lastError(){return lastError},onChange:f=>subs.push(f),get domains(){return cfg.domains.slice()}};
})();
