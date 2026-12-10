// 오후 분배 — 2026-12-02 wm_dash(오후 분배 탭)에서 이사.
// 계산·파일 읽기·현황표 수정본·CMS 분배방·톡이즈 15-14 요청 코드는 wm_dash 것을 그대로 옮겼다(af* 이름 유지).
// 이 파일 맨 위 「옮겨 온 공용 기능」만 목표 자동화에 맞게 새로 썼다:
//   · 공용폴더: 목표 자동화가 연결한 700_영업관리실(S.fsRoot) 아래 04_영업관리실 성과/09_WM_데일리 성과 RAW
//   · 공휴일: wm_dash 목록 + ⑤ 설정의 공휴일(cfg().holidays). 토·일은 휴일
//   · 끌어놓기: 이 탭 안에서 받은 파일은 document 처리기(ui-core)로 올려 보내지 않는다
// localStorage 키(af_*)는 wm_dash와 이름이 같지만 사이트(주소)가 달라 서로 섞이지 않는다.
// ═══ 옮겨 온 공용 기능 ═══
const AF_HOLIDAYS=new Set([
  '2025-01-01','2025-01-28','2025-01-29','2025-01-30','2025-03-01','2025-03-03',
  '2025-05-05','2025-05-06','2025-05-15','2025-06-06','2025-08-15',
  '2025-10-03','2025-10-05','2025-10-06','2025-10-07','2025-10-08','2025-10-09','2025-12-25',
  '2026-01-01','2026-02-16','2026-02-17','2026-02-18','2026-02-19',
  '2026-03-01','2026-03-02','2026-05-05','2026-05-24','2026-05-25',
  '2026-06-03','2026-06-06','2026-08-15','2026-08-17',
  '2026-09-24','2026-09-25','2026-09-26',
  '2026-10-03','2026-10-05','2026-10-09','2026-12-25',
  '2027-01-01','2027-02-06','2027-02-07','2027-02-08','2027-02-09',
  '2027-03-01','2027-05-05','2027-05-13','2027-06-06','2027-06-07',
  '2027-08-15','2027-08-16','2027-09-14','2027-09-15','2027-09-16',
  '2027-10-03','2027-10-04','2027-10-09','2027-10-11','2027-12-25',
]);
const AF_WORKDAYS=new Set(['2026-09-28']);
// 공용 공휴일 파일이 담고 있는 해는 공용 파일이 정답(2026-12-09): 그 해의 위 목록 날짜 중 공용에 없는 날은 뺀다(잘못 적힌 날 정리).
// ui-core의 syncApiHolidays가 공용 파일을 읽을 때 부르고, 지난번 받은 목록(localStorage)으로 시작할 때도 한 번 맞춘다
function afAdoptShared(ds){
  const want=new Set(ds),yrs=new Set(ds.map(d=>d.slice(0,4)));
  for(const d of [...AF_HOLIDAYS]) if(yrs.has(d.slice(0,4))&&!want.has(d)) AF_HOLIDAYS.delete(d);
  for(const d of ds) AF_HOLIDAYS.add(d);
}
try{const c=JSON.parse(localStorage.getItem('shared_holidays_v1')||'null');if(c&&Array.isArray(c.dates)&&c.dates.length)afAdoptShared(c.dates);}catch(e){}
function isHoliday(d){
  if(!d) return false;
  const day=d.getDay();
  if(day===0||day===6) return true;
  const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  if(AF_WORKDAYS.has(key)) return false;
  if(AF_HOLIDAYS.has(key)) return true;
  try{const h=(typeof cfg==='function'&&cfg().holidays)||[];if(h.includes(key))return true;}catch(e){}
  return false;
}
function spNormDay(v){
  if(v==null||v==='')return '';
  if(v instanceof Date){if(isNaN(v))return '';return `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`;}
  if(typeof v==='number'){const ms=Math.round((v-25569)*86400000);const d=new Date(ms);if(isNaN(d))return '';return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
  const s=String(v).trim();const m=s.match(/(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if(m)return `${m[1]}-${String(+m[2]).padStart(2,'0')}-${String(+m[3]).padStart(2,'0')}`;
  return '';
}
// 공용폴더 「09_WM_데일리 성과 RAW」 핸들 (wm_dash에서는 계열별성과 탭이 연결한 핸들이었다)
let spDirHandle=null;
const AF_RAW_PATH=['04_영업관리실 성과','09_WM_데일리 성과 RAW'];
async function spIdbGetHandle(){
  const root=(typeof S!=='undefined'&&S&&S.fsRoot)||null;
  if(!root)return null;
  try{let h=root;for(const n of AF_RAW_PATH)h=await h.getDirectoryHandle(n);return h;}catch(e){console.warn('오후 분배: RAW 폴더를 못 찾음',e);return null;}
}
async function spVerifyPerm(h,request){
  if(!h||!h.queryPermission)return false;
  try{
    if(await h.queryPermission({mode:'read'})==='granted')return true;
    if(request)return (await h.requestPermission({mode:'read'}))==='granted';
  }catch(e){}
  return false;
}
// 탭을 열 때마다 afOnShow (ui-core의 showTab은 건드리지 않는다)
document.addEventListener('DOMContentLoaded',()=>{
  const b=document.querySelector('#tabs button[data-tab="afternoon"]');
  if(b)b.addEventListener('click',()=>afOnShow());
});
// ═══ 여기부터 wm_dash 오후 분배 코드 (그대로) ═══
// ═══════════════════════════════════════════
//  오후 분배 (af*) — 오후 2시 추가 분배 (뇌새김 영어 분배 정책 개편_261126 6p)
//  점수 = 어제 실계약 ×1 + 오늘 오전 DB일계약(P열) ×2, 2점부터 점수 비례. 2점 미만은 0.
//  어제 성과 = 공용폴더 「15-7 일일성과」에서 기준일 직전 영업일(주말·공휴일 제외) 파일
//  오늘 오전 성과 = 화면에 끌어놓은 15-7 파일 / DB 분배 현황표 = 끌어놓으면 대상 열의 수량을 고쳐 다시 내려받는다
// ═══════════════════════════════════════════
const AF_MIN_SCORE=2, AF_W_YEST=1, AF_W_TODAY=2;
// 사업부별 대상 센터 — 이 센터만 다시 나누고 나머지(강동·당산 등)는 써놓은 값 그대로
const AF_POOLS={eng:{label:'영어',centers:['대전','유성']},tz:{label:'톡이즈',centers:['송내','인천']}};
const afEl=id=>document.getElementById(id);
const afEsc=v=>String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
let afCrdY=null, afCrdT=null, afHol=null;   // 톡이즈: 1-2 신용정보 보류(어제·오늘), 휴일 근무자
let afHire=null;   // 근태보고 입사일 {names:{이름:'YYYY-MM-DD'}, src} — 톡이즈 신입 규칙용
let afInflow=null;   // 실제 유입 DB(DB수) 파일 건수 {fileName,eng,tz,other,n,from,to} — 건수만, 고객정보 없음
let afToday=null, afYest=null, afYestAuto=true, afFolderMsg='', afBusy=false, afBound=false;
let afSheet=null;     // 현황표 {fileName, buf, sheetName, sheetPath, rows:[{r,name,bare,center,pool,vals:{col:n},att}], cols:[{c,addr,label,pools}], tot:{col|pool:n}}
let afTotOv={};       // 사업부별 총 수량 직접 입력 {col|pool:n}

const afBare=s=>String(s||'').replace(/^\s*\([^)]*\)\s*/,'').trim();
const afCenter=s=>{const m=String(s||'').match(/^\s*\(R?_?([^)]*)\)/);return m?m[1].replace(/^R_/,''):'';};
const afNum=v=>{const n=parseFloat(String(v==null?'':v).replace(/[,\s]/g,''));return isNaN(n)?0:n;};
const afFmtD=d=>{if(!d)return '-';const w='일월화수목금토'[new Date(d+'T00:00:00').getDay()];return `${+d.slice(5,7)}/${+d.slice(8,10)}(${w})`;};
const afIsOff=d=>typeof isHoliday==='function'&&isHoliday(new Date(d+'T00:00:00'));
function afTodayISO(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function afPoolOf(center){for(const k in AF_POOLS)if(AF_POOLS[k].centers.includes(center))return k;return null;}
// 열 이름 → 다시 나눌 사업부. 「오후」 = 영어·톡이즈 둘 다, 「(영)」 = 영어, 「(톡)」 = 톡이즈, 그 외(14(일) 등) = 손대지 않음
function afColPools(label){
  const s=String(label||'').replace(/\s+/g,'');
  if(/\(영\)$/.test(s))return ['eng'];
  if(/\(톡\)$/.test(s))return ['tz'];
  if(/^오후/.test(s)&&!/반차|결근|조퇴|지각|휴가|외출|연차/.test(s))return ['eng','tz'];
  return null;
}
function afExcludes(){let s='';try{s=localStorage.getItem('af_exclude')||'';}catch(e){}return s.split(/[\s,·]+/).map(x=>x.trim()).filter(Boolean);}
// 대상 그룹 = 현황표 「그룹」 열(I열) 값. 사업부별, 쉼표로 여러 개, 비우면 그룹 무관. 기본 영어 = A·W
//  0 그룹 = 무조건 0으로 쓰는 그룹(H). 대상도 0 그룹도 아닌 그룹(B·C·D 등)은 써놓은 값 그대로
const AF_DEFAULT_GROUPS={eng:'A, W',tz:''}, AF_ZERO_GROUPS=new Set(['H']);
// 영어 오후 분배 역할 (실제 유입 DB 파일이 있을 때): 현황표 I열 값 → W / N / H
const AF_DEFAULT_ROLES={w:'A, W',n:'B',h:'C, H'}, AF_DEFAULT_OPTS={hPer:10,base:false,baseN:2,wCap:35,wCapMon:40};
function afRoles(){let g={};try{g=JSON.parse(localStorage.getItem('af_roles')||'{}')||{};}catch(e){}return Object.assign({},AF_DEFAULT_ROLES,g);}
function afOpts(){let g={};try{g=JSON.parse(localStorage.getItem('af_opts')||'{}')||{};}catch(e){}return Object.assign({},AF_DEFAULT_OPTS,g);}
function afSetRole(k,v){const g=afRoles();g[k]=String(v||'').trim();try{localStorage.setItem('af_roles',JSON.stringify(g));}catch(e){}if(typeof wmSyncMarkDirty==='function')try{wmSyncMarkDirty();}catch(e){}afRenderResult();}
function afSetOpt(k,v){const g=afOpts();g[k]=k==='base'?!!v:Math.max(0,parseInt(v,10)||0);try{localStorage.setItem('af_opts',JSON.stringify(g));}catch(e){}if(typeof wmSyncMarkDirty==='function')try{wmSyncMarkDirty();}catch(e){}afRenderResult();}
function afGroups(){let g={};try{g=JSON.parse(localStorage.getItem('af_groups')||'{}')||{};}catch(e){}return Object.assign({},AF_DEFAULT_GROUPS,g);}
function afGroupSet(pk){const v=afGroups()[pk]||'';return new Set(v.split(/[,\s]+/).map(x=>x.trim().toUpperCase()).filter(Boolean));}
function afSetGroups(pk,v){const g=afGroups();g[pk]=String(v||'').trim();try{localStorage.setItem('af_groups',JSON.stringify(g));}catch(e){}if(typeof wmSyncMarkDirty==='function')try{wmSyncMarkDirty();}catch(e){}afRenderResult();}
function afSaveExcludes(txt){
  try{localStorage.setItem('af_exclude',txt.split(/[\s,·]+/).map(x=>x.trim()).filter(Boolean).join(' '));}catch(e){}
  if(typeof wmSyncMarkDirty==='function')try{wmSyncMarkDirty();}catch(e){}
  afRender();
}
function afLoadState(){
  try{const s=JSON.parse(localStorage.getItem('af_state')||'null');if(s){afToday=s.today||null;afInflow=s.inflow||null;afCrdT=s.crdT||null;afCrdY=s.crdY||null;{const T=afTodayISO();if(afToday&&afToday.date<T)afToday=null;if(afCrdT&&afCrdT.date<T)afCrdT=null;}if(s.yest&&!s.yestAuto){afYest=s.yest;afYestAuto=false;}}}catch(e){}
}
function afSaveState(){
  try{localStorage.setItem('af_state',JSON.stringify({today:afToday,inflow:afInflow,crdT:afCrdT,crdY:afCrdY&&afCrdY.src==='올림'?afCrdY:null,yest:afYestAuto?null:afYest,yestAuto:afYestAuto}));}catch(e){}
}

// ── 암호 걸린 엑셀(xlsx) 풀기 — 브라우저 안에서만 (ECMA-376 Agile 암호화 = 엑셀 2010 이후 '암호 설정') ──
//  파일·비밀번호 모두 PC 밖으로 나가지 않는다. 비밀번호는 코드에 넣지 않는다(사이트 소스 공개).
//  '이 PC에서 기억'을 켜면 이 브라우저 localStorage(wm_xlpw)에만 둔다 — 동기화 대상 아님, 로그아웃 때 지움.
const WM_XLPW_LS='wm_xlpw';
function wmXlIsEncrypted(buf){
  const b=new Uint8Array(buf,0,Math.min(8,buf.byteLength));
  if(!(b[0]===0xD0&&b[1]===0xCF&&b[2]===0x11&&b[3]===0xE0))return false;   // OLE 컨테이너 (일반 xlsx는 ZIP)
  try{const cfb=XLSX.CFB.read(new Uint8Array(buf),{type:'array'});return !!(XLSX.CFB.find(cfb,'EncryptionInfo')&&XLSX.CFB.find(cfb,'EncryptedPackage'));}catch(e){return false;}
}
function _xlU8(c){return c instanceof Uint8Array?c:new Uint8Array(c);}
function _xlCat(...a){let n=0;for(const x of a)n+=x.length;const o=new Uint8Array(n);let p=0;for(const x of a){o.set(x,p);p+=x.length;}return o;}
function _xlLe32(i){const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,i,true);return b;}
function _xlB64(s){const t=atob(s);const o=new Uint8Array(t.length);for(let i=0;i<t.length;i++)o[i]=t.charCodeAt(i);return o;}
function _xlFit(b,n,pad){if(b.length>=n)return b.slice(0,n);const o=new Uint8Array(n).fill(pad);o.set(b);return o;}
const _XL_HASH={'SHA512':'SHA-512','SHA-512':'SHA-512','SHA384':'SHA-384','SHA-384':'SHA-384','SHA256':'SHA-256','SHA-256':'SHA-256','SHA1':'SHA-1','SHA-1':'SHA-1'};
async function _xlH(alg,data){return new Uint8Array(await crypto.subtle.digest(alg,data));}
// AES-CBC 패딩 없는 복호화 (WebCrypto는 PKCS7 패딩을 요구 → 올바른 패딩 블록을 하나 만들어 붙인다)
async function _xlAesCbc(keyBytes,iv,ct){
  const key=await crypto.subtle.importKey('raw',keyBytes,{name:'AES-CBC'},false,['encrypt','decrypt']);
  const last=ct.slice(ct.length-16);
  const padBlk=new Uint8Array(await crypto.subtle.encrypt({name:'AES-CBC',iv:last},key,new Uint8Array(16).fill(16))).slice(0,16);
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-CBC',iv},key,_xlCat(ct,padBlk)));
}
// 비밀번호가 틀리면 Error('WRONG_PW'), 지원 안 하는 방식이면 Error('UNSUPPORTED')
async function wmXlDecrypt(buf,password){
  const cfb=XLSX.CFB.read(new Uint8Array(buf),{type:'array'});
  const info=_xlU8(XLSX.CFB.find(cfb,'EncryptionInfo').content),pkg=_xlU8(XLSX.CFB.find(cfb,'EncryptedPackage').content);
  const vMaj=info[0]|(info[1]<<8),vMin=info[2]|(info[3]<<8);
  if(!(vMaj===4&&vMin===4))throw new Error('UNSUPPORTED');
  const doc=new DOMParser().parseFromString(new TextDecoder('utf-8').decode(info.slice(8)),'application/xml');
  const kd=doc.getElementsByTagName('keyData')[0];
  const ek=[...doc.getElementsByTagName('*')].find(e=>e.localName==='encryptedKey'&&e.getAttribute('spinCount'));
  if(!kd||!ek)throw new Error('UNSUPPORTED');
  const pAlg=_XL_HASH[ek.getAttribute('hashAlgorithm')],dAlg=_XL_HASH[kd.getAttribute('hashAlgorithm')];
  if(!pAlg||!dAlg||!/AES/i.test(ek.getAttribute('cipherAlgorithm')||'AES'))throw new Error('UNSUPPORTED');
  const spin=+ek.getAttribute('spinCount'),pKeyLen=+ek.getAttribute('keyBits')/8,pBlk=+ek.getAttribute('blockSize')||16;
  const pSalt=_xlB64(ek.getAttribute('saltValue'));
  // 비밀번호 → 키 (spinCount번 해시 반복)
  const pw=new Uint8Array(password.length*2);for(let i=0;i<password.length;i++){const c=password.charCodeAt(i);pw[2*i]=c&255;pw[2*i+1]=c>>8;}
  let h=await _xlH(pAlg,_xlCat(pSalt,pw));
  const it=new Uint8Array(4+h.length),dv=new DataView(it.buffer);
  for(let i=0;i<spin;i++){dv.setUint32(0,i,true);it.set(h,4);h=await _xlH(pAlg,it);}
  const blockKey=async bk=>_xlFit(await _xlH(pAlg,_xlCat(h,new Uint8Array(bk))),pKeyLen,0x36);
  const iv=_xlFit(pSalt,pBlk,0x36);
  // 비밀번호 확인 (verifier)
  const vIn=(await _xlAesCbc(await blockKey([0xfe,0xa7,0xd2,0x76,0x3b,0x4b,0x9e,0x79]),iv,_xlB64(ek.getAttribute('encryptedVerifierHashInput')))).slice(0,pSalt.length);
  const vHash=await _xlAesCbc(await blockKey([0xd7,0xaa,0x0f,0x6d,0x30,0x61,0x34,0x4e]),iv,_xlB64(ek.getAttribute('encryptedVerifierHashValue')));
  const want=await _xlH(pAlg,vIn);
  for(let i=0;i<want.length;i++)if(want[i]!==vHash[i])throw new Error('WRONG_PW');
  const dKeyLen=+kd.getAttribute('keyBits')/8,dBlk=+kd.getAttribute('blockSize')||16,dSalt=_xlB64(kd.getAttribute('saltValue'));
  const secret=(await _xlAesCbc(await blockKey([0x14,0x6e,0x0b,0xe7,0xab,0xac,0xd0,0xd6]),iv,_xlB64(ek.getAttribute('encryptedKeyValue')))).slice(0,dKeyLen);
  // 본문: 4096바이트 구간마다 IV = H(salt + 구간번호)
  const size=new DataView(pkg.buffer,pkg.byteOffset,8).getUint32(0,true)+new DataView(pkg.buffer,pkg.byteOffset,8).getUint32(4,true)*4294967296;
  const out=new Uint8Array(size);let o=0;
  for(let seg=0,p=8;p<pkg.length&&o<size;seg++,p+=4096){
    let ct=pkg.slice(p,Math.min(p+4096,pkg.length));ct=ct.slice(0,ct.length-ct.length%16);if(!ct.length)break;
    const sIv=_xlFit(await _xlH(dAlg,_xlCat(dSalt,_xlLe32(seg))),dBlk,0x36);
    const pt=await _xlAesCbc(secret,sIv,ct);
    out.set(pt.slice(0,Math.min(pt.length,size-o)),o);o+=Math.min(pt.length,size-o);
  }
  return out.buffer;
}
// 비밀번호 입력창 — 확인 시 {pw,remember}, 취소 시 null
function wmXlAskPassword(fileName,wrong){
  return new Promise(res=>{
    const ov=document.createElement('div');
    ov.style.cssText='position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:100000;display:flex;align-items:center;justify-content:center';
    ov.innerHTML=`<div style="background:#fff;border-radius:12px;padding:22px 24px;width:min(420px,calc(100vw - 32px));box-shadow:0 12px 40px rgba(0,0,0,.25);font-size:14px;color:#1e293b">
      <div style="font-weight:700;font-size:16px;margin-bottom:6px">암호 걸린 파일입니다</div>
      <div style="color:#64748b;margin-bottom:12px;word-break:break-all">${String(fileName).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}</div>
      ${wrong?'<div style="color:#dc2626;margin-bottom:8px">비밀번호가 맞지 않습니다. 다시 입력해 주세요.</div>':''}
      <input type="password" autocomplete="off" placeholder="파일 비밀번호" style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px">
      <label style="display:flex;gap:6px;align-items:center;margin:10px 0 4px;color:#475569;cursor:pointer"><input type="checkbox" checked> 이 PC에서 기억하기 (다음부터 묻지 않음)</label>
      <div style="color:#94a3b8;font-size:12px;margin-bottom:14px">파일과 비밀번호는 이 브라우저 밖으로 나가지 않습니다.</div>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button data-x="0" style="padding:8px 14px;border:1px solid #cbd5e1;background:#fff;border-radius:8px;cursor:pointer">취소</button><button data-x="1" style="padding:8px 16px;border:0;background:#2563eb;color:#fff;border-radius:8px;cursor:pointer;font-weight:600">풀기</button></div></div>`;
    document.body.appendChild(ov);
    const inp=ov.querySelector('input[type=password]'),ck=ov.querySelector('input[type=checkbox]');
    const done=v=>{ov.remove();res(v);};
    ov.querySelector('[data-x="0"]').onclick=()=>done(null);
    ov.querySelector('[data-x="1"]').onclick=()=>{if(inp.value)done({pw:inp.value,remember:ck.checked});};
    inp.onkeydown=e=>{if(e.key==='Enter'&&inp.value)done({pw:inp.value,remember:ck.checked});else if(e.key==='Escape')done(null);};
    setTimeout(()=>inp.focus(),0);
  });
}
// 암호 파일이면 풀어서 돌려준다(아니면 그대로). 취소하면 Error('CANCEL')
async function wmXlUnlock(buf,fileName){
  if(!wmXlIsEncrypted(buf))return buf;
  let saved=null;try{saved=localStorage.getItem(WM_XLPW_LS);}catch(e){}
  if(saved){try{return await wmXlDecrypt(buf,saved);}catch(e){if(e.message!=='WRONG_PW')throw e;}}
  for(let wrong=!!saved;;wrong=true){
    const a=await wmXlAskPassword(fileName,wrong);
    if(!a)throw new Error('CANCEL');
    try{
      const out=await wmXlDecrypt(buf,a.pw);
      try{if(a.remember)localStorage.setItem(WM_XLPW_LS,a.pw);else localStorage.removeItem(WM_XLPW_LS);}catch(e){}
      return out;
    }catch(e){if(e.message!=='WRONG_PW')throw e;}
  }
}

// ── 파일 → AOA (일일성과는 HTML 형식 .xls) ──
async function afFileAoa(file,buf){
  buf=buf||await file.arrayBuffer();
  buf=await wmXlUnlock(buf,file.name);   // 암호 걸린 xlsx면 비밀번호로 풀어서 읽는다
  const head=new TextDecoder('utf-8').decode(buf.slice(0,400)).trim().toLowerCase();
  if(head.startsWith('<')){
    const doc=new DOMParser().parseFromString(new TextDecoder('utf-8').decode(buf),'text/html');
    return {buf,aoa:[...doc.querySelectorAll('tr')].map(tr=>[...tr.querySelectorAll('th,td')].map(td=>td.textContent.trim()))};
  }
  const wb=XLSX.read(buf,{type:'array'});
  return {wb,buf,aoa:XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:'',raw:false})};
}
// 일일성과(15-7) — 머리글로 열을 찾는다(실계약 = O열, DB일계약 = P열). 아니면 null
function afParsePerf(aoa,fileName){
  const hi=aoa.findIndex(r=>r&&r.some(c=>String(c).trim()==='상담원')&&r.some(c=>String(c).trim()==='실계약'));
  if(hi<0)return null;
  const h=aoa[hi].map(c=>String(c).trim());
  const ci={d:h.indexOf('날짜'),n:h.indexOf('상담원'),c:h.indexOf('실계약'),dc:h.indexOf('DB일계약')};
  if(ci.dc<0)return null;
  const rows={};let date='';
  for(let i=hi+1;i<aoa.length;i++){
    const r=aoa[i];if(!r)continue;
    const raw=String(r[ci.n]||'').trim();
    if(!raw||raw===':'||/합\s*계/.test(String(r[0]||'')))continue;
    const m=String(r[ci.d]||'').match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    if(m&&!date)date=`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
    const name=afBare(raw);if(!name)continue;
    const p=rows[name]||(rows[name]={center:afCenter(raw),c:0,dc:0});
    p.c+=afNum(r[ci.c]);p.dc+=afNum(r[ci.dc]);
  }
  if(!date){const m=String(fileName||'').match(/(\d{4})-(\d{2})-(\d{2})/);if(m)date=`${m[1]}-${m[2]}-${m[3]}`;}
  return {date,fileName,at:new Date().toISOString(),rows};
}
// DB 분배 현황표 — 코디 이름 열(「(R_센터)이름」)과 다시 나눌 열(머리글 「오후…」「…(영)」「…(톡)」)을 찾는다
function afParseSheet(wb,fileName,buf){
  for(const sn of wb.SheetNames){
    const ws=wb.Sheets[sn];if(!ws||!ws['!ref'])continue;
    const rg=XLSX.utils.decode_range(ws['!ref']);
    const aoa=XLSX.utils.sheet_to_json(ws,{header:1,defval:null,raw:true});
    // 이름 열 = 「(R_」로 시작하는 칸이 가장 많은 열
    const nameCnt={};
    aoa.forEach(r=>(r||[]).forEach((v,c)=>{if(typeof v==='string'&&/^\s*\(R_/.test(v))nameCnt[c]=(nameCnt[c]||0)+1;}));
    const nc=+Object.keys(nameCnt).sort((a,b)=>nameCnt[b]-nameCnt[a])[0];
    if(isNaN(nc)||nameCnt[nc]<5)continue;
    // 머리글 = 대상 열 이름이 가장 많이 나온 행 (현황표는 코디 표 아래 96행에 있다)
    let best=-1,bestN=0;
    aoa.forEach((r,i)=>{if((r||[]).some(v=>typeof v==='string'&&/^\s*\(R_/.test(v)))return;   // 코디 행(근태 값 '오후 반차' 등)은 머리글이 아니다
      const n=(r||[]).filter(v=>typeof v==='string'&&afColPools(v)).length;if(n>bestN){bestN=n;best=i;}});
    if(best<0)continue;
    // 그룹 열 = 「그룹」 머리글이 있는 열(현재 I열), 없으면 I열
    let gc=-1;
    for(let i=0;i<aoa.length&&gc<0;i++){const r=aoa[i]||[];for(let c=0;c<r.length;c++){if(typeof r[c]==='string'&&r[c].trim()==='그룹'){gc=c;break;}}}
    if(gc<0)gc=8-rg.s.c;
    // 오늘 근태 열 = 「근태」 머리글이 있는 첫 열(현재 G열). 못 찾으면 G열
    let ac=-1;
    for(let i=0;i<aoa.length&&ac<0;i++){const r=aoa[i]||[];if(r.some(v=>typeof v==='string'&&/^\s*\(R_/.test(v)))continue;for(let c=0;c<r.length;c++){if(typeof r[c]==='string'&&r[c].trim()==='근태'){ac=c;break;}}}
    if(ac<0)ac=6-rg.s.c;
    const cols=[];
    (aoa[best]||[]).forEach((v,c)=>{const pools=typeof v==='string'&&afColPools(v);if(pools)cols.push({c,label:String(v).trim(),pools,letter:XLSX.utils.encode_col(c+rg.s.c)});});
    const cats=[];const ocAll=(aoa[best]||[]).findIndex(v=>typeof v==='string'&&v.trim().startsWith('오후'));
    {const hr=aoa[best]||[],oc=ocAll;
     if(oc>=0)for(let c=oc+1;c<hr.length;c++){
       const v=String(hr[c]==null?'':hr[c]).replace(/\s+/g,' ').trim();let key='';
       if(v==='홈페이지')key='hp';else if(v==='브랜드 검색')key='br';else{const m=v.match(/^ML (\d)계열$/);if(m)key='ml'+m[1];}
       if(key&&!cats.some(x=>x.key===key))cats.push({key,c,label:v,letter:XLSX.utils.encode_col(c+rg.s.c)});
     }}
    const rows=[];
    aoa.forEach((r,i)=>{
      const raw=r&&r[nc];if(typeof raw!=='string'||!/^\s*\(R_/.test(raw))return;
      const center=afCenter(raw),pool=afPoolOf(center);
      const vals={};cols.forEach(col=>{vals[col.c]=afNum(r[col.c]);});
      // 근태 글자(2026-12-09): 오후 반차·조퇴·결근·휴가·연차·공석은 오후 분배를 받지 않는다(off → 오후 칸 0). 오전 반차·지각은 오후에 일하므로 출근과 같다
      // 오늘 근태는 첫 「근태」 머리글 열(G열)만 읽는다. 다음 근태 열(H열)은 어제·오늘 근태를 손으로 적어 패널티를 점검하는 칸이라 쓰지 않는다(사용자 설명)
      const attTxt=ac>=0?String(r[ac]==null?'':r[ac]).trim():'';
      const off=/오후\s*반차|조퇴|결근|휴가|연차|공석/.test(attTxt);
      const att=!off&&(attTxt==='출근'||/오전\s*반차|지각/.test(attTxt)||(ac<0&&(r||[]).some(v=>typeof v==='string'&&v.trim()==='출근')));
      const grp=String((r||[])[gc]==null?'':r[gc]).trim();
      const cv={};cats.forEach(x=>{cv[x.key]=afNum(r[x.c]);});
      let am=0;if(ocAll>gc)for(let c=gc+1;c<ocAll;c++){const v=r[c];if(typeof v==='number')am+=v;}   // 오전까지 받은 DB (2시 분배 전)
      rows.push({r:i+rg.s.r+1,raw:raw.trim(),bare:afBare(raw),center,pool,grp,vals,cv,am,att,off,attTxt,f:attTxt.startsWith('오전')?0.5:1});   // f: 오전 반차는 오후 분배 50%(영어·톡이즈, 2026-12-09 사용자 규칙)
    });
    // 시트 XML 경로 (내려받을 때 그 칸만 고쳐 쓴다)
    return {fileName,buf,sheetName:sn,headRow:best+rg.s.r+1,grpLetter:XLSX.utils.encode_col(gc+rg.s.c),cols,cats,rows};
  }
  return null;
}

// ── 공용폴더 「15-7 일일성과」에서 기준일 직전 영업일 파일 ──
// 실제 유입 DB(DB수) 파일 — 제품(코드)타입(R열)으로 사업부를 나눠 건수만 센다: 뇌새김 더위크·결합 = 영어, 톡이즈 = 톡이즈
function afParseInflow(wb,fileName){
  const ws=wb.Sheets[wb.SheetNames[0]];if(!ws)return null;
  const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
  const hi=aoa.findIndex(r=>r&&r.some(c=>String(c).trim()==='제품(코드)타입')&&r.some(c=>String(c).trim()==='유입일'));
  if(hi<0)return null;
  const h=aoa[hi].map(c=>String(c).trim()),ti=h.indexOf('제품(코드)타입'),di=h.indexOf('유입일'),ci=h.indexOf('코드'),si=h.indexOf('ML계열');
  const cat={};   // 항목(hp·br·ml0~6)별 {w: W그룹 몫, o: 그 밖}
  const units={}; // 'W 우선순위(hp·br·tb·ml0·ml1·ml2·x)|항목 열(hp·br·ml0~6)' → 건수
  let eng=0,tz=0,other=0,from='',to='';const otherT={};
  // 영어 중 W그룹 몫 = 0~2계열 · 홈페이지 · 브랜드검색 · 타임보드 더위크 (하나라도 해당), 하위 = 그 밖의 5계열
  const w={n:0,se02:0,hp:0,brand:0,tbwk:0};let low5=0;
  for(let i=hi+1;i<aoa.length;i++){
    const r=aoa[i];if(!r||!r.some(c=>c!==''))continue;
    const t=String(r[ti]||'').trim(),code=ci>=0?String(r[ci]||'').toLowerCase():'';
    const isHp=/(^|[^a-z])hp2?_in/.test(code);   // 홈페이지(hp_in·hp2_in)는 제품(코드)타입이 공란 → 영어
    if(t.includes('톡이즈'))tz++;else if(t.includes('뇌새김')||(!t&&isHp)){
      eng++;
      const sv=si>=0?String(r[si]).trim():'',se=sv===''?NaN:+sv;
      const f={se02:se<=2,hp:isHp,brand:code.includes('brand'),tbwk:/_tb(_|$)/.test(code)&&t.includes('더위크')};
      const isW=f.se02||f.hp||f.brand||f.tbwk;
      if(isW){w.n++;for(const k in f)if(f[k])w[k]++;}else if(se===5)low5++;
      const key=isHp?'hp':f.brand?'br':isNaN(se)?'ml5':'ml'+Math.min(6,Math.max(0,se));   // ML계열 빈값은 하위(5)로
      const o=cat[key]||(cat[key]={w:0,o:0});if(isW)o.w++;else o.o++;
      const pri=isHp?'hp':f.brand?'br':f.tbwk?'tb':se<=2?'ml'+se:'x';units[pri+'|'+key]=(units[pri+'|'+key]||0)+1;
    }else{other++;otherT[t||'(빈값)']=(otherT[t||'(빈값)']||0)+1;}
    const v=r[di];let d='';
    if(typeof v==='number'){const x=new Date(Math.round((v-25569)*864e5));d=x.toISOString().slice(0,16).replace('T',' ');}else d=String(v).slice(0,16);
    if(d){if(!from||d<from)from=d;if(!to||d>to)to=d;}
  }
  return {fileName,eng,tz,other,otherT,n:eng+tz+other,from,to,w,low5,cat,units};
}
// 톡이즈: 1-2 고객관리의 고객상태 「신용정보 보류」도 계약으로 센다 — OB담당자(H열)별 건수 + 고객키(신청자관리와 중복 제거)
function afParseCrd(wb,fileName,dateCol){   // dateCol: 날짜를 나눌 열 이름(기본 = 분배일 I열)
  const ws=wb.Sheets[wb.SheetNames[0]];if(!ws)return null;
  const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
  const hi=aoa.findIndex(r=>r&&r.some(c=>String(c).trim()==='고객상태')&&r.some(c=>String(c).trim()==='고객키'));
  if(hi<0)return null;
  const h=aoa[hi].map(c=>String(c).trim()),col=(n,d)=>{const i=h.indexOf(n);return i>=0?i:d;};
  const ci={k:col('고객키',6),ob:7,d:dateCol?col(dateCol,8):8,st:col('고객상태',29)};
  const dayCnt={},rows={},byDate={};let n=0;
  for(let i=hi+1;i<aoa.length;i++){
    const r=aoa[i];if(!r)continue;
    const d=spNormDay(r[ci.d]);if(d)dayCnt[d]=(dayCnt[d]||0)+1;
    if(String(r[ci.st]||'').replace(/\s/g,'')!=='신용정보보류')continue;
    const name=afBare(String(r[ci.ob]||'').replace(/\(종료\)/g,''));if(!name)continue;
    const k=String(r[ci.k]||'').trim();
    (rows[name]=rows[name]||[]).push(k);n++;
    const b=byDate[d||'']||(byDate[d||'']={});(b[name]=b[name]||[]).push(k);
  }
  const date=Object.keys(dayCnt).sort((a,b)=>dayCnt[b]-dayCnt[a])[0]||'';
  return {date,fileName,rows,n,byDate,kind:'crd'};
}
async function afSubDir(test){
  if(!window.showDirectoryPicker)return null;
  if(typeof spIdb!=='undefined'&&!spIdb&&typeof spOpenIDB==='function')await spOpenIDB();
  spDirHandle=spDirHandle||await spIdbGetHandle();
  if(!spDirHandle||!await spVerifyPerm(spDirHandle,false))return null;
  for await(const [n,h] of spDirHandle.entries())if(h.kind==='directory'&&test(n))return h;
  return null;
}
// 1-2 고객관리 DB수/YYYY-MM/WM_고객관리_YYYY-MM-DD.xlsx
async function afFindCrd(iso){
  try{
    const dir=await afSubDir(n=>n.startsWith('1-2'));if(!dir)return null;
    const want=`WM_고객관리_${iso}.xlsx`;let fh=null;
    try{fh=await (await dir.getDirectoryHandle(iso.slice(0,7))).getFileHandle(want);}catch(e){}
    if(!fh)try{fh=await dir.getFileHandle(want);}catch(e){}
    if(!fh)return null;
    const p=afParseCrd(XLSX.read(await (await fh.getFile()).arrayBuffer(),{type:'array'}),want);
    if(p){p.src='공용폴더';if(!p.date)p.date=iso;}
    return p;
  }catch(e){console.warn('1-2 고객관리',e);return null;}
}
// 휴일 근무자: 2-8 그룹표기엑셀/WM_근태보고_그룹_YYYYMM.xls에서 직전 영업일과 기준일 사이 휴일(주말·공휴일)에 근무한 톡이즈 인원
const AF_NOWORK=/연차|휴가|결근|장기공석|경조/;
async function afFindHoliday(prevISO,baseISO){
  const days=[];
  for(let t=new Date(prevISO+'T00:00:00');;){t=new Date(t.getFullYear(),t.getMonth(),t.getDate()+1);const iso=`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;if(iso>=baseISO)break;days.push(iso);}
  const res={days,names:{},src:''};
  if(!days.length)return res;
  try{
    const dir=await afSubDir(n=>n.startsWith('2-8'));if(!dir)return null;
    const files=[];
    for(const ym of [...new Set(days.map(d=>d.slice(0,4)+d.slice(5,7)))]){
      let fh=null;for await(const [n,h] of dir.entries())if(h.kind==='file'&&n.includes('근태보고')&&n.includes(ym))fh=h;
      if(!fh)continue;files.push(fh.name);
      const wb=XLSX.read(await (await fh.getFile()).arrayBuffer(),{type:'array'});
      const aoa=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:'',raw:false});
      const h=(aoa[0]||[]).map(c=>String(c).trim()),ni=h.indexOf('이름');
      for(const d of days.filter(d=>d.slice(0,4)+d.slice(5,7)===ym)){
        const j=h.findIndex(c=>c.startsWith(d.slice(5,7)+'/'+d.slice(8,10)));if(j<0)continue;
        for(const r of aoa.slice(1)){const v=String(r[j]||'').trim();if(!v||AF_NOWORK.test(v))continue;const b=afBare(String(r[ni>=0?ni:4]));if(b)(res.names[b]=res.names[b]||[]).push(d.slice(5));}
      }
    }
    res.src=files.join(', ');
  }catch(e){console.warn('근태',e);return null;}
  return res;
}
// 입사일: 2-8 그룹표기엑셀/WM_근태보고_그룹_YYYYMM.xls 「입사일」 열(기준일 달 파일, 없으면 그 전 달)
function afParseHireDate(v){
  if(typeof v==='number'&&v>20000){const d=new Date(Math.round((v-25569)*864e5));return d.toISOString().slice(0,10);}
  const s=String(v||'').trim();let m;
  if((m=s.match(/^(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})/)))return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
  if((m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))){const y=m[3].length===2?'20'+m[3]:m[3];return `${y}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')}`;}
  return '';
}
async function afFindHires(baseISO){
  try{
    const dir=await afSubDir(n=>n.startsWith('2-8'));if(!dir)return null;
    const b=new Date(baseISO+'T00:00:00'),p=new Date(b.getFullYear(),b.getMonth()-1,1);
    const yms=[baseISO.slice(0,4)+baseISO.slice(5,7),`${p.getFullYear()}${String(p.getMonth()+1).padStart(2,'0')}`];
    for(const ym of yms){
      let fh=null;for await(const [n,h] of dir.entries())if(h.kind==='file'&&n.includes('근태보고')&&n.includes(ym))fh=h;
      if(!fh)continue;
      const wb=XLSX.read(await (await fh.getFile()).arrayBuffer(),{type:'array'});
      const aoa=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:'',raw:true});
      const h=(aoa[0]||[]).map(c=>String(c).trim()),ni=h.indexOf('이름'),hi=h.indexOf('입사일');
      if(hi<0)continue;
      const names={};
      for(const r of aoa.slice(1)){const bn=afBare(String(r[ni>=0?ni:4]||''));const d=afParseHireDate(r[hi]);if(bn&&d)names[bn]=d;}
      return {names,src:fh.name};
    }
  }catch(e){console.warn('입사일',e);}
  return null;
}
// 신입 = 입사일부터 1개월이 지나지 않은 사람(입사 11/13 → 12/13까지)
function afIsNewbie(bare,baseISO){
  const d=afHire&&afHire.names[bare];if(!d)return false;
  const t=new Date(d+'T00:00:00');const end=new Date(t.getFullYear(),t.getMonth()+1,t.getDate());
  const iso=`${end.getFullYear()}-${String(end.getMonth()+1).padStart(2,'0')}-${String(end.getDate()).padStart(2,'0')}`;
  return (baseISO||afBase())<=iso;
}
// 어제 계약 = 신청자관리(일마감) 담당자(N열)별 건수. 코드번호(R열)에 「IN」이 들어간 계약은 뺀다(IN·고객센터IN·고객지원_IN 등)
//  15-7 실계약에는 IN 계약이 섞여 있어 2026-12-01부터 이 파일로 바꿨다(사용자 지정)
function afParseCont(wb,fileName){
  const ws=wb.Sheets[wb.SheetNames[0]];if(!ws)return null;
  const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
  const hi=aoa.findIndex(r=>r&&r.some(c=>String(c).trim()==='담당자')&&r.some(c=>String(c).trim()==='코드번호'));
  if(hi<0)return null;
  const h=aoa[hi].map(c=>String(c).trim()),col=(name,def)=>{const i=h.indexOf(name);return i>=0?i:def;};
  const ci={k:col('고객키',3),m:col('담당자',13),d:col('신청일',15),code:col('코드번호',17),dd:col('분배일',41)};
  const dayCnt={},recs=[];
  for(let i=hi+1;i<aoa.length;i++){
    const r=aoa[i];if(!r)continue;
    const mgr=String(r[ci.m]||'').trim();if(!mgr)continue;
    const d=spNormDay(r[ci.d]);if(d)dayCnt[d]=(dayCnt[d]||0)+1;
    recs.push({k:String(r[ci.k]||'').trim(),mgr,d,dd:spNormDay(r[ci.dd]),isIn:String(r[ci.code]||'').includes('IN'),isRc:String(r[ci.code]||'').includes('재콜')});
  }
  if(!recs.length)return null;
  const date=Object.keys(dayCnt).sort((a,b)=>dayCnt[b]-dayCnt[a])[0]||'';
  const rows={},seen=new Set(),keys=[];let nIn=0,nAll=0,nDay=0;
  for(const x of recs){
    if(date&&x.d&&x.d!==date)continue;          // 일마감 파일 = 그날 신청분 (다른 날짜 행은 섞여 들어온 것으로 보고 뺀다)
    if(x.k){if(seen.has(x.k))continue;seen.add(x.k);}
    nAll++;
    const name=afBare(x.mgr.replace(/\(종료\)/g,''));
    if(name){const q=rows[name]||(rows[name]={center:afCenter(x.mgr),c:0,dc:0,ci:0});q.ci=(q.ci||0)+(x.isIn?1:0);(q.ks=q.ks||[]).push([x.k,x.isIn?1:0,!x.isIn&&x.dd&&x.dd===x.d&&!x.isRc?1:0]);}   // ks = [고객키, IN, 일계약] — 파일 간 중복 제거용   // ci = IN 계약(톡이즈만 셈)
    if(x.k)keys.push(x.k);
    if(x.isIn){nIn++;continue;}
    if(!name)continue;
    const p=rows[name];
    p.c++;
    if(x.dd&&x.dd===x.d&&!x.isRc){p.dc++;nDay++;}   // 일계약 = 분배일(AP) = 신청일(P). 코드번호에 「재콜」이 있으면 분배일이 같아도 이전 계약(0점)
  }
  return {date,fileName,at:new Date().toISOString(),rows,nIn,nAll,nDay,keys,kind:'cont'};
}
async function afContDir(){
  if(!window.showDirectoryPicker)return null;
  if(typeof spIdb!=='undefined'&&!spIdb&&typeof spOpenIDB==='function')await spOpenIDB();
  spDirHandle=spDirHandle||await spIdbGetHandle();
  if(!spDirHandle)return null;
  if(!await spVerifyPerm(spDirHandle,false))return 'perm';
  try{return await spDirHandle.getDirectoryHandle('1-5 신청자관리(일마감)');}catch(e){}
  for await(const [n,h] of spDirHandle.entries())if(h.kind==='directory'&&n.includes('신청자관리')&&n.includes('일마감'))return h;
  return 'nodir';
}
// 기준일 직전 영업일(주말·공휴일 제외)의 신청자관리_YYMMDD.xlsx (월 폴더 YYYY-MM 아래)
async function afFindYest(base){
  afFolderMsg='';
  let dir;
  try{dir=await afContDir();}catch(e){console.warn('오후 분배 폴더',e);dir=null;}
  if(!dir){afFolderMsg='nohandle';return null;}
  if(dir==='perm'){afFolderMsg='perm';return null;}
  if(dir==='nodir'){afFolderMsg='nodir';return null;}
  let t=new Date(base+'T00:00:00');
  for(let tries=0;tries<10;tries++){
    t=new Date(t.getFullYear(),t.getMonth(),t.getDate()-1);
    const iso=`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
    if(afIsOff(iso))continue;
    const want=`신청자관리_${iso.slice(2,4)}${iso.slice(5,7)}${iso.slice(8,10)}.xlsx`;
    let fh=null;
    try{const md=await dir.getDirectoryHandle(iso.slice(0,7));fh=await md.getFileHandle(want);}catch(e){}
    if(!fh)try{fh=await dir.getFileHandle(want);}catch(e){}
    if(!fh)continue;   // 그 영업일 파일이 없으면 하루 더 앞으로
    try{
      const wb=XLSX.read(await (await fh.getFile()).arrayBuffer(),{type:'array'});
      const p=afParseCont(wb,want);
      if(p){p.src='공용폴더';if(!p.date)p.date=iso;return p;}
    }catch(e){console.warn('신청자관리 읽기',want,e);}
  }
  afFolderMsg='nofile';return null;
}

// ── 화면 진입·끌어놓기 ──
async function afOnShow(){
  if(!afBound)afBind();
  afPane(afPaneNow());
  if(!afToday&&!afYest)afLoadState();
  await afRefreshYest(false);
}
// 오늘 오전 계약 = 공용폴더 「오후분배 당일계약/당일계약_YYMMDD.xlsx」(cms_auto/afternoon.mjs가 매일 13:58에 CMS 1-5 당일~당일로 받음)
async function afFindTodayAuto(iso){
  try{
    const dir=await afSubDir(n=>n.startsWith('오후분배'));if(!dir)return null;
    const want=`당일계약_${iso.slice(2,4)}${iso.slice(5,7)}${iso.slice(8,10)}.xlsx`;
    let fh=null;try{fh=await dir.getFileHandle(want);}catch(e){return null;}
    const f=await fh.getFile();
    const p=afParseCont(XLSX.read(await f.arrayBuffer(),{type:'array'}),want);
    if(p){p.src=`CMS 자동 ${new Date(f.lastModified).toTimeString().slice(0,5)}`;if(!p.date)p.date=iso;}
    return p;
  }catch(e){console.warn('오후분배 당일계약',e);return null;}
}
// 톡이즈 신용정보 보류 = 공용폴더 「오후분배 당일계약/톡이즈_신용보류_YYMMDD.xlsx」(cms_auto/tz_credit.mjs가 매일 14:00에 1-2 오더일 직전 영업일~오늘로 받음)
//  오더일이 오늘이면 오늘 칸, 그 전이면 어제 칸. 파일이 있으면 공용폴더 DB수 파일보다 우선 (12-03)
async function afFindCrdAuto(iso){
  try{
    const dir=await afSubDir(n=>n.startsWith('오후분배'));if(!dir)return null;
    const want=`톡이즈_신용보류_${iso.slice(2,4)}${iso.slice(5,7)}${iso.slice(8,10)}.xlsx`;
    let fh=null;try{fh=await dir.getFileHandle(want);}catch(e){return null;}
    const f=await fh.getFile();
    const p=afParseCrd(XLSX.read(await f.arrayBuffer(),{type:'array'}),want,'오더일');if(!p)return null;
    const src=`CMS 자동 ${new Date(f.lastModified).toTimeString().slice(0,5)}`;
    const part=(test,date)=>{const rows={};let n=0;for(const d in p.byDate)if(test(d))for(const k in p.byDate[d]){(rows[k]=rows[k]||[]).push(...p.byDate[d][k]);n+=p.byDate[d][k].length;}return {date,fileName:want,rows,n,src,kind:'crd'};};
    return {y:part(d=>d<iso,(afYest&&afYest.date)||''),t:part(d=>d>=iso,iso)};
  }catch(e){console.warn('톡이즈 신용보류',e);return null;}
}
const afIsCrdAuto=x=>!!(x&&String(x.src||'').startsWith('CMS 자동'));
async function afLoadTodayAuto(){const t=await afFindTodayAuto(afBase());if(t){afToday=t;afSaveState();afRender();afToast&&afToast('CMS 당일 계약을 불러왔습니다');}else{afToast&&afToast('아직 오늘 파일이 없습니다 (매일 13:58 시작, 보통 14:05 전 저장)');}}
async function afRefreshYest(request){
  if(afBusy)return;
  if(request&&spDirHandle&&!await spVerifyPerm(spDirHandle,true)){afRender();return;}
  if(!afToday||!String(afToday.src||'').startsWith('끌어놓')){const t=await afFindTodayAuto(afBase());if(t){afToday=t;afSaveState();}}   // 직접 끌어놓은 파일이 우선
  {const ca=await afFindCrdAuto(afBase());if(ca){if(!afCrdT||afCrdT.src!=='올림')afCrdT=ca.t;if(!afCrdY||afCrdY.src!=='올림')afCrdY=ca.y;afSaveState();}}   // 직접 올린 파일이 우선
  if(!afHire)afHire=await afFindHires(afBase());
  if(!afYestAuto&&afYest){afRender();return;}
  afBusy=true;afRender();
  try{
    afYest=await afFindYest(afBase());
    if(!afIsCrdAuto(afCrdY)&&(!afCrdY||afCrdY.src!=='올림'||!afYest||afCrdY.date!==afYest.date))afCrdY=afYest?await afFindCrd(afYest.date):null;   // 직접 올린 파일이 우선
    afHol=afYest?await afFindHoliday(afYest.date,afBase()):null;
    afHire=await afFindHires(afBase());
    if(!afIsCrdAuto(afCrdT)&&(!afCrdT||(afCrdT.src!=='올림'&&afCrdT.date!==afBase()))){const t=await afFindCrd(afBase());if(t)afCrdT=t;}
  }finally{afBusy=false;}
  afRender();
}
function afBase(){return afTodayISO();}   // 기준일 = 실제 오늘. 지난 날짜 파일이 남아 있어도 밀리지 않게
function afBind(){
  afBound=true;
  const pg=afEl('page-afternoon');
  let depth=0;
  pg.addEventListener('dragenter',e=>{if(![...(e.dataTransfer.types||[])].includes('Files'))return;depth++;pg.classList.add('af-drag');});
  pg.addEventListener('dragleave',()=>{depth=Math.max(0,depth-1);if(!depth)pg.classList.remove('af-drag');});
  pg.addEventListener('dragover',e=>{e.preventDefault();e.stopPropagation();if(e.dataTransfer)e.dataTransfer.dropEffect='copy';});
  pg.addEventListener('drop',async e=>{e.preventDefault();e.stopPropagation();depth=0;pg.classList.remove('af-drag');if(e.dataTransfer.files.length){if(afPaneNow()==='rooms')afRoomFile(e.dataTransfer.files[0]);else await afIngest([...e.dataTransfer.files]);}});
}
// 톡이즈 신용정보 보류(1-2) 파일 — 분배일이 어제면 어제 칸, 오늘(기준일)이면 오늘 칸. 한 파일에 둘 다 있으면 나눠 넣는다
function afApplyCrd(crd){
  const pick=(d)=>{const rows=crd.byDate&&crd.byDate[d];if(!rows)return null;let n=0;for(const k in rows)n+=rows[k].length;return {date:d,fileName:crd.fileName,rows,n,src:'올림',kind:'crd'};};
  const base=afBase(),yd=afYest&&afYest.date;
  const t=pick(base),y=yd?pick(yd):null,out=[];
  if(t){afCrdT=t;out.push(`오늘 ${t.n}건`);}
  if(y){afCrdY=y;out.push(`어제 ${y.n}건`);}
  if(!t&&!y){crd.src='올림';afCrdT=crd;out.push(`${crd.n}건(분배일 ${afFmtD(crd.date)} → 오늘로)`);}
  return `톡이즈 신용정보 보류: ${out.join(' · ')}`;
}
function afClearCrd(){afCrdT=null;afCrdY=null;afSaveState();afRefreshYest();}
// ── CMS 분배방 만들기 (2026-12-02) ── 현황표 열 = 방. 요청 파일을 공용폴더에 쓰면 cms_auto/rooms.mjs(PM2 cms-rooms)가 만든다
let afRoomPlan=null, afRoomPoll=0;
// 이 카드에 끌어놓은 파일 = 실제 분배 현황표 (페이지 전체 끌어놓기와 섞이지 않게 여기서 멈춘다)
function afRoomDrop(e){e.preventDefault();e.stopPropagation();const c=afEl('afRoomCard');if(c)c.classList.remove('af-room-drag');const pg=afEl('page-afternoon');if(pg)pg.classList.remove('af-drag');const f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];if(f)afRoomFile(f);}
const AF_BRIDGE='데일리 성과 메일 발송 자료';
async function afRoomFile(f){
  if(!f)return;
  try{
    let buf=await f.arrayBuffer();buf=await wmXlUnlock(buf,f.name);
    const wb=XLSX.read(buf,{type:'array',cellStyles:true});   // cellStyles: 색칠한 회차 제목
    const ws=wb.Sheets['기준표']||wb.Sheets[wb.SheetNames[0]];
    const aoa=XLSX.utils.sheet_to_json(ws,{header:1,defval:null,raw:true});
    const isName=v=>typeof v==='string'&&/^\s*\(R_/.test(v);
    const cnt={};aoa.forEach(r=>(r||[]).forEach((v,j)=>{if(isName(v))cnt[j]=(cnt[j]||0)+1;}));
    const nc=+Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0];
    if(isNaN(nc))throw new Error('코디 이름 (R_…) 열을 못 찾았습니다');
    const people=aoa.filter(r=>r&&isName(r[nc]));
    let hr=-1,best=0;
    aoa.forEach((r,i)=>{if(!r||r.some(isName))return;const n=r.filter(v=>typeof v==='string'&&/계열|홈페이지|홈피|브검|타임보드|hp_in|japer|esper|frper|중국어/i.test(v)).length;if(n>best){best=n;hr=i;}});
    if(hr<0)throw new Error('방 이름 머리글 행을 못 찾았습니다');
    const sums={};for(const r of people)r.forEach((v,j)=>{if(typeof v==='number')sums[j]=(sums[j]||0)+v;});
    let tr=-1,tb=-1;
    for(let i=Math.max(0,hr-5);i<hr;i++){const r=aoa[i]||[];let m=0;for(const j in sums)if(sums[j]&&r[j]===sums[j])m++;if(m>tb){tb=m;tr=i;}}
    const head=aoa[hr],tot=aoa[tr]||[];
    // 구간 (2026-12-02 사용자 설명): J열부터 = 오전 일반 / 「N시 …」 열 = 그 시간 타임보드 방, 그 오른쪽 = 같은 시간 방들
    //  / 「오후 일반」 열 = 오후 합계 칸(방 아님), 그 오른쪽 = 오후 방들
    const date=afTodayISO(),md=`${+date.slice(5,7)}/${+date.slice(8,10)}`;
    const rooms=[],segs=[];
    let seg={key:'am',name:'오전 일반'};segs.push(seg);
    const num=v=>typeof v==='number'?v:0;
    const addRoom=(j,label,marker,bare)=>{
      const total=num(tot[j]);if(!total)return;
      // half: H열에 「50%」와 「결근」이 같이 적힌 사람(예: '[7] 50% 결근') = 전 영업일 결근으로 현황표에 이미 반으로 적은 사람 (2026-12-07)
      const ps=people.map(r=>{const h=String(r[7]??'');return {name:String(r[nc]).trim(),n:num(r[j]),...(/50\s*%/.test(h)&&/결근/.test(h)?{half:true}:{})};}).filter(p=>p.n>0);
      const title=marker?`${md} ${bare}`:`${md} ${seg.name} ${label}`;
      rooms.push({col:XLSX.utils.encode_col(j),label,seg:seg.key,segName:seg.name,marker,title,total,people:ps,sum:ps.reduce((a,p)=>a+p.n,0),on:false});
    };
    // 색칠한 머리글 칸 = 회차 제목 (2026-12-07 사용자 요청). 하나라도 있으면 글자 규칙 대신 이걸 쓴다.
    //  첫 색칠 칸 앞 = 오전 일반 / 색칠 칸부터 다음 색칠 칸 앞까지 = 그 회차, 방 제목 = 「날짜 회차 제목 열 이름」
    //  제목 칸 자체는 사람마다 값이 오른쪽 칸들 합과 같으면 합계 칸(방 아님), 아니면 그 칸도 방(「날짜 제목」)
    const rg=XLSX.utils.decode_range(ws['!ref']||'A1');
    const filled=j=>{const c=ws[XLSX.utils.encode_cell({r:hr+rg.s.r,c:j+rg.s.c})],st=c&&c.s;if(!st||st.patternType!=='solid'||!st.fgColor)return false;const fc=st.fgColor;if(fc.rgb)return !/^(FF)?FFFFFF$/i.test(fc.rgb);return !(fc.theme===0&&!fc.tint);};
    //  분배 칸은 「개인당 총계」 열 앞까지(그 오른쪽 성과표의 색칠 칸, 예: 총 광고비는 보지 않는다)
    let lim=head.length;for(const r of aoa){const x=(r||[]).findIndex(v=>typeof v==='string'&&v.replace(/\s/g,'')==='개인당총계');if(x>=0){lim=x;break;}}
    const isLab=j=>j>=9&&j<lim&&typeof head[j]==='string'&&!!head[j].trim();
    const pmText=j=>head[j].replace(/\s/g,'').includes('오후일반');
    //  색칠 칸이 있으면 예전 글자 규칙(「N시 …」·「오후 일반」)도 회차 제목으로 같이 본다 — 오후 일반을 안 칠하고 오후 2차만 칠해도 되게
    const colored=head.some((_,j)=>isLab(j)&&filled(j));
    const marks=colored?head.map((_,j)=>isLab(j)&&(filled(j)||pmText(j)||/^\d{1,2}\s*시/.test(head[j].trim().replace(/^\d{1,2}\s*\/\s*\d{1,2}\s*/,'')))?j:-1).filter(j=>j>=0):[];
    if(marks.length){
      head.forEach((lab,j)=>{
        if(!isLab(j))return;
        const label=lab.replace(/\s+/g,' ').trim(),bare=label.replace(/^\d{1,2}\s*\/\s*\d{1,2}\s*/,'');
        const k=marks.indexOf(j);
        if(k<0){addRoom(j,label,false,bare);return;}
        seg={key:'c'+j,name:bare};segs.push(seg);
        const end=k+1<marks.length?marks[k+1]:head.length,right=[];
        for(let x=j+1;x<end;x++)if(isLab(x))right.push(x);
        const rs=r=>right.reduce((a,x)=>a+num(r[x]),0);
        const isTotal=right.length>0&&people.some(r=>rs(r)>0)&&people.every(r=>num(r[j])===rs(r));
        if(!isTotal&&!(pmText(j)&&!right.length))addRoom(j,label,true,bare);   // 오른쪽 방 없는 「오후 일반」 칸은 예전처럼 방 아님
      });
    }else head.forEach((lab,j)=>{
      if(j<9||typeof lab!=='string'||!lab.trim())return;   // J열(9)부터
      const label=lab.replace(/\s+/g,' ').trim();
      let marker=false;
      // 「오후 일반」이 들어간 열(예: 「12시(영, 일) + 오후 일반」 — 12·13시 타임보드를 오후 일반과 함께 뿌리는 날) = 오후 합계 칸, 방 아님
      if(label.replace(/\s/g,'').includes('오후일반')){seg={key:'pm',name:label};segs.push(seg);return;}
      // 회차 제목 열: 「12시 …」 또는 날짜가 붙은 「12/2 12시(영, 일)」. 왼쪽에 이런 열이 없으면 오전 일반 (2026-12-02 사용자 확인)
      const bare=label.replace(/^\d{1,2}\s*\/\s*\d{1,2}\s*/,'');
      if(/^\d{1,2}\s*시/.test(bare)){seg={key:'h'+j,name:bare};segs.push(seg);marker=true;}
      addRoom(j,label,marker,bare);
    });
    const used=segs.filter(g=>rooms.some(r=>r.seg===g.key));
    const pick=!marks.length&&used.some(g=>g.key==='pm')?'pm':(used.length?used[used.length-1].key:'');   // 기본 = 오후 구간(색칠했거나 없으면 맨 뒤 구간)
    rooms.forEach(r=>r.batch=r.seg+'|'+(afBatchKey(r)||r.col));
    afRoomErr='';afPane('rooms');
    afRoomPlan={fileName:f.name,date,hr:hr+1,tr:tr+1,rooms,segs:used,seg:'',done:new Set()};
    afRoomSeg(pick);
    afRoomResume();
    return;
    afRenderRooms();
  }catch(e){afRoomPlan=null;afRoomErr=e.message;afRenderRooms();}
}
// 묶음 (2026-12-03 사용자 요청): 방을 한꺼번에 20개 만들면 헷갈리니 묶음 하나씩 만들고 확인 → 다음 묶음.
//  같은 구간 안에서 「○○ 상위」「○○ 하위」 = 한 묶음(방은 두 개), 「…계열」(ML 유무 무관) = 모두 한 묶음, 나머지(홈페이지·브검 등) = 방 하나가 한 묶음
function afBatchKey(r){
  if(r.marker)return '';
  if(/계열/.test(r.label))return 'ML';   // ML 0계열이든 그냥 2-5계열이든 계열 칸은 모두 한 묶음 (12-03)
  const m=r.label.match(/^(.*\S)\s*(상위|하위)$/);
  return m?'P:'+m[1]:'';
}
function afRoomBatch(i){const P=afRoomPlan;if(!P||!P.rooms[i])return;const b=P.rooms[i].batch;P.rooms.forEach(r=>r.on=r.batch===b&&r.sum===r.total);afRenderRooms();afRoomRequest(true);}
function afRoomSet(i,k,v){const r=afRoomPlan&&afRoomPlan.rooms[i];if(!r)return;r[k]=k==='on'?!!v:String(v);afRenderRooms();}
function afRoomAll(v){const P=afRoomPlan;if(!P)return;P.rooms.forEach(r=>r.on=!!v&&r.sum===r.total&&(!P.seg||P.seg==='*'||r.seg===P.seg));afRenderRooms();}
// 구간 고르기: 그 구간 방만 체크 (사람별 합계가 수량과 다른 방은 빼고)
function afRoomSeg(key){const P=afRoomPlan;if(!P)return;P.seg=key;P.rooms.forEach(r=>r.on=(key==='*'||r.seg===key)&&r.sum===r.total);afRenderRooms();}
// 화면 나누기 (2026-12-07): 「CMS 분배방 만들기」(하루 종일) / 「오후 수량 나누기」(오후 2시). 고른 쪽을 기억한다
function afPane(p){
  p=p==='calc'?'calc':'rooms';
  try{localStorage.setItem('af_pane',p);}catch(e){}
  const r=afEl('afPaneRooms'),c=afEl('afPaneCalc');
  if(r)r.style.display=p==='rooms'?'':'none';
  if(c)c.style.display=p==='calc'?'':'none';
  document.querySelectorAll('#page-afternoon .af-pane-btn').forEach(b=>b.classList.toggle('on',b.dataset.pane===p));
  if(p==='rooms')afRenderRooms();
}
function afPaneNow(){try{return localStorage.getItem('af_pane')==='calc'?'calc':'rooms';}catch(e){return 'rooms';}}
let afRoomErr='';
const afRoomPick=`<label class="pv-btn" style="cursor:pointer">파일 고르기<input type="file" accept=".xlsx" hidden onchange="afRoomFile(this.files[0]);this.value=''"></label>`;
// 진행 상황 한 줄(큰 띠): 차례로 만들기 중이면 몇 번째 묶음·무엇을 기다리는지 + [멈추기]
function afRoomBanner(st,onN){
  if(!st)return '';
  const res=st.results||[],n=k=>res.filter(k).length;
  if(st.state==='running'&&st.chain){
    const c=st.chain;
    return `<div class="af-banner af-run"><div><b>⏳ 차례로 만드는 중 — ${c.at}/${c.of} 묶음</b><div class="af-banner-sub">${c.step==='wait'?'CMS에서 분배완료 기다리는 중':'방 만드는 중'}: ${afEsc((c.titles||[]).join(', '))}</div></div><button class="pv-btn" onclick="afRoomStop()">멈추기</button></div>`;
  }
  if(st.state==='running')return `<div class="af-banner af-run"><b>⏳ 방 만드는 중 ${res.length}/${onN}</b></div>`;
  if(st.state==='error')return `<div class="af-banner af-bad"><div><b>멈췄습니다</b><div class="af-banner-sub">${afEsc(st.error||'')}</div></div></div>`;
  if(st.state==='done'){
    const bad=n(r=>!r.ok&&!r.skip);
    return `<div class="af-banner ${bad?'af-bad':'af-ok'}"><div><b>${bad?'끝났지만 문제 '+bad+'개':'✓ 끝'}</b><div class="af-banner-sub">저장 ${n(r=>r.saved)} · 확인 ${n(r=>r.ok&&!r.saved)} · 건너뜀 ${n(r=>r.skip)}${bad?' — 아래 표의 빨간 줄을 확인해 주세요':''}</div></div></div>`;
  }
  return '';
}
function afRenderRooms(st){
  const el=afEl('afRooms');if(!el)return;
  if(!afRoomPlan){
    el.innerHTML=`<div class="tg-h2">CMS 분배방 만들기</div>${afRoomErr?`<div class="af-warn">⚠ ${afEsc(afRoomErr)}</div>`:''}
      <div class="af-drop"><b>오늘 분배 현황표를 여기에 끌어놓아 주세요</b><span>열 하나가 방 하나가 됩니다. 색칠한 머리글 칸이 회차 제목입니다.</span>${afRoomPick}</div>`;
    return;
  }
  const P=afRoomPlan;
  if(st)P.lastSt=st;else st=P.lastSt;
  if(st&&st.reqAt&&P.chainAt&&st.reqAt!==P.chainAt&&st.state!=='running')P.chainAt=0;
  const res={};(st&&st.results||[]).forEach(r=>res[r.title]=r);
  if(st)(st.results||[]).forEach(r=>{if(r.saved)P.done.add(r.title);});
  const busy=!!(st&&st.state==='running');
  const show=P.rooms.map((r,i)=>({r,i})).filter(({r})=>!P.seg||P.seg==='*'||r.seg===P.seg);
  const on=P.rooms.filter(r=>r.on);
  const doneN=show.filter(({r})=>P.done.has(r.title.trim())).length;
  // 다음 할 묶음 = 보이는 방 중 아직 안 끝난 첫 묶음
  const next=(show.find(({r})=>!P.rooms.filter(q=>q.batch===r.batch).every(q=>P.done.has(q.title.trim())))||{}).r;
  let h=`<div class="af-rhead"><div><div class="tg-h2" style="margin:0">CMS 분배방 만들기</div>
      <div class="af-file">📄 ${afEsc(P.fileName)} · ${afFmtD(P.date)} · 방 ${P.rooms.length}개</div></div>
    <div style="display:flex;gap:6px">${afRoomPick.replace('파일 고르기','다른 파일')}</div></div>`;
  h+=afRoomBanner(st,on.length);
  if(P.segs&&P.segs.length>1)h+=`<div class="af-segs">${P.segs.map(g=>{const rs=P.rooms.filter(r=>r.seg===g.key),d=rs.filter(r=>P.done.has(r.title.trim())).length;return `<button class="af-seg${P.seg===g.key?' on':''}" onclick="afRoomSeg('${g.key}')">${afEsc(g.name)} <span>${d}/${rs.length}</span></button>`;}).join('')}</div>`;
  h+=`<div class="af-prog">이 회차 <b>${doneN}/${show.length}</b>개 완료${next&&!busy?` · 다음: <b>${afEsc(next.title)}</b>${P.rooms.filter(q=>q.batch===next.batch).length>1?' 외':''}`:''}</div>`;
  const man=!!P.manual;
  h+=`<div class="tg-scroll"><table class="tg-tbl af-tbl af-rooms"><tr><th style="width:150px">만들기</th>${man?'<th></th>':''}<th>방 이름 (CMS)</th><th>수량</th><th>인원</th><th>상태</th></tr>`;
  show.forEach(({r,i},k)=>{
    const x=res[r.title],bad=r.sum!==r.total;
    const first=!k||show[k-1].r.batch!==r.batch,bs=P.rooms.filter(q=>q.batch===r.batch),bDone=bs.every(q=>P.done.has(q.title.trim()));
    const isNext=next&&r.batch===next.batch,dis=busy||bs.some(q=>q.sum!==q.total);
    const bCell=first?`<td class="af-batch${isNext&&!busy?' af-next':''}" rowspan="${bs.filter(q=>show.some(s=>s.r===q)).length}">${bDone?'<span class="af-done">✓ 완료</span>':
      `<button class="pv-btn tg-mini${isNext?' pv-dark':''}" ${dis?'disabled':''} onclick="afRoomBatch(${i})">방 ${bs.length}개 만들기</button><button class="pv-btn tg-mini af-chain" ${busy?'disabled':''} onclick="afRoomChain(${i})" title="이 묶음부터 이 회차 끝까지, 분배완료를 확인하며 차례로">여기부터 차례로</button>`}</td>`:'';
    const why=[];
    if(bad)why.push(`사람별 합계 ${r.sum} ≠ 수량 ${r.total} — 현황표를 고쳐 다시 올려 주세요`);
    let cls='',stTxt='';
    if(P.done.has(r.title.trim())||(x&&x.saved)){cls='af-row-ok';stTxt='<span class="af-done">저장됨</span>';}
    else if(x&&x.skip){stTxt=`<span class="tg-src">${afEsc(x.skip)}</span>`;}
    else if(x&&x.ok){stTxt=`<span style="color:#2563eb">확인 OK (CMS ${x.calc})</span>`;}
    else if(x){cls='af-row-bad';why.push(...[x.error,x.calc!=null?'CMS '+x.calc+' / 현황표 '+r.total:'',x.missing&&x.missing.length?'CMS에 없는 이름: '+x.missing.join(', '):'',x.wrongN?'개인 수량 다름 '+x.wrongN+'명':'',x.noMark&&x.noMark.length?'CMS 전일 결근 차감인데 H열에 50% 결근 표시 없음: '+x.noMark.join(', ')+' — 현황표를 반으로 줄였는지 확인':''].filter(Boolean));}
    if(bad)cls='af-row-bad';
    if(x&&x.adjusted&&x.adjusted.length)stTxt+=` <span class="tg-src" title="${afEsc(x.adjusted.join(', '))}">결근 보정 ${x.adjusted.length}명</span>`;
    if(why.length)stTxt+=`<div class="af-why">${why.map(afEsc).join('<br>')}</div>`;
    h+=`<tr class="${cls}${man&&!r.on?' tg-off':''}">${bCell}${man?`<td><input type="checkbox" ${r.on?'checked':''} ${bad?'disabled':''} onchange="afRoomSet(${i},'on',this.checked)"></td>`:''}
      <td><input class="pv-input af-title" value="${afEsc(r.title)}" title="${afEsc(r.col+'열 · '+r.label)}" onchange="afRoomSet(${i},'title',this.value)"></td><td class="n">${r.total}</td><td class="n">${r.people.length}</td><td class="af-st">${stTxt}</td></tr>`;
  });
  h+='</table></div>';
  h+=`<details class="af-more" ${man?'open':''} ontoggle="if(afRoomPlan){afRoomPlan.manual=this.open;if(this.open!==${man})afRenderRooms();}"><summary>직접 골라 만들기 · 확인만 해 보기</summary>
    <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap">
      <button class="pv-btn tg-mini" onclick="afRoomAll(1)">이 회차 전체 선택</button><button class="pv-btn tg-mini" onclick="afRoomAll(0)">전체 해제</button>
      <span class="tg-src">${on.length}개 선택 · ${on.reduce((a,r)=>a+r.total,0).toLocaleString()}건</span>
      <button class="pv-btn" ${on.length&&!busy?'':'disabled'} onclick="afRoomRequest(false)">확인만 (저장 안 함)</button>
      <button class="pv-btn pv-dark" ${on.length&&!busy?'':'disabled'} onclick="afRoomRequest(true)">CMS에 방 ${on.length}개 만들기</button>
    </div></details>`;
  el.innerHTML=h;
}
async function afBridgeDir(){
  spDirHandle=spDirHandle||await spIdbGetHandle();
  if(!spDirHandle)throw new Error('공용폴더가 연결돼 있지 않습니다 (맨 위 [공용폴더 연결])');
  if(await spDirHandle.queryPermission({mode:'readwrite'})!=='granted'&&await spDirHandle.requestPermission({mode:'readwrite'})!=='granted')throw new Error('공용폴더 쓰기 허용이 필요합니다');
  return spDirHandle.getDirectoryHandle(AF_BRIDGE,{create:true});
}
let afTzPoll=0;
async function afTzRequest(mode){   // 0 확인만, 2 저장 + 순차 분배 실행
  const a=afAllocate();const TP=a&&a.pools.tz;if(!TP)return;
  const people=TP.elig.filter(p=>p.total>0).map(p=>({name:p.raw||p.bare,n:p.total}));
  if(!people.length)return;
  if(mode===2&&!confirm(`CMS 15-14 톡이즈: ${people.length}명에게 오후 ${people.reduce((x,p)=>x+p.n,0)}건을 더해 코디 관리를 저장하고(나머지 0), 순차 분배를 실행합니다.
실제로 DB가 나갑니다. 진행하시겠습니까?`))return;
  try{
    const dir=await afBridgeDir();
    const req={date:afTodayISO(),save:mode>0,run:mode===2,by:(typeof authUser!=='undefined'&&authUser&&authUser.id)||'',at:Date.now(),people};
    const w=await (await dir.getFileHandle('cms_tz_request.json',{create:true})).createWritable();await w.write(JSON.stringify(req));await w.close();
    afToast(mode?'15-14 실행 요청을 보냈습니다':'15-14 확인 요청을 보냈습니다');
    const el=afEl('afTzStatus');if(el)el.innerHTML='<span class="tg-src">⏳ 요청 보냄 — 10초 안에 시작합니다</span>';
    clearInterval(afTzPoll);let n=0;
    afTzPoll=setInterval(async()=>{
      if(++n>150){clearInterval(afTzPoll);return;}
      try{
        const st=JSON.parse(await (await (await (await afBridgeDir()).getFileHandle('cms_tz_status.json')).getFile()).text());
        if(st.reqAt!==req.at)return;
        const el=afEl('afTzStatus');if(!el)return;
        if(st.state==='running'){el.innerHTML='<span class="tg-src">⏳ CMS 작업 중…</span>';return;}
        clearInterval(afTzPoll);
        const recv=(st.recv||[]).map(r=>`${afEsc(r.name)} ${r.before??'-'}→<b>${r.to}</b>`).join(' · ');
        el.innerHTML=(st.error?`<div class="af-warn">⚠ ${afEsc(st.error)}</div>`:'')+
          `<div class="af-sum">${st.ran?'<b style="color:#16a34a">순차 분배 실행 완료</b>':st.saved?'<b>코디 관리 저장됨</b>':'확인 결과'} · 받는 사람 ${(st.recv||[]).length}명 · 0으로 바뀌는 사람 ${st.zeroed??'-'}명${st.cnt!=null?` · 분배수량 전체조회 ${st.cnt}`:''}</div><div class="tg-help">${recv}</div>`;
      }catch(e){}
    },4000);
  }catch(e){alert('요청 실패: '+e.message);}
}
async function afRoomRequest(save,chain){
  const P=afRoomPlan;if(!P)return;
  const bOrder=[...new Set(P.rooms.map(r=>r.batch))];
  const rooms=P.rooms.filter(r=>r.on).map(r=>({title:r.title.trim(),total:r.total,people:r.people,batch:bOrder.indexOf(r.batch)}));
  if(!rooms.length)return;
  const nb=new Set(rooms.map(r=>r.batch)).size;
  if(chain&&!confirm(`CMS에 ${afFmtD(P.date)} 분배방을 묶음 ${nb}개(방 ${rooms.length}개)로 차례로 만듭니다.\n한 묶음을 만들고, 15-2 목록에서 그 방이 모두 「분배완료」가 되면 다음 묶음을 만듭니다.\n저장 못 한 방이 있거나 60분 넘게 분배완료가 안 되면 멈춥니다. 진행하시겠습니까?`))return;
  if(save&&!chain&&!confirm(`CMS에 ${afFmtD(P.date)} 분배방 ${rooms.length}개를 만듭니다 (합계 ${rooms.reduce((a,r)=>a+r.total,0)}건).\n수량이 맞는 방만 저장됩니다. 진행하시겠습니까?`))return;
  try{
    const dir=await afBridgeDir();
    const req={date:P.date,save:!!save,chain:!!chain,by:(typeof authUser!=='undefined'&&authUser&&authUser.id)||'',at:Date.now(),rooms};
    const w=await (await dir.getFileHandle('cms_rooms_request.json',{create:true})).createWritable();
    await w.write(JSON.stringify(req));await w.close();
    afToast(save?'방 만들기 요청을 보냈습니다 — 10초 안에 시작합니다':'확인 요청을 보냈습니다');
    P.chainAt=chain?req.at:0;
    afRoomWatch(req.at,chain);
  }catch(e){alert('요청 실패: '+e.message);}
}
// 이 묶음부터 같은 구간 끝까지 차례로 (이미 만든 묶음은 뺀다)
function afRoomChain(i){
  const P=afRoomPlan;if(!P||!P.rooms[i])return;const seg=P.rooms[i].seg;
  const pick=P.rooms.filter((r,j)=>j>=i&&r.seg===seg&&!P.done.has(r.title.trim()));
  const bad=pick.filter(r=>r.sum!==r.total);
  if(bad.length){alert('사람별 합계가 수량과 다른 방이 있습니다: '+bad.map(r=>r.title).join(', ')+'\n현황표를 고치고 다시 올려 주세요.');return;}
  P.rooms.forEach(r=>r.on=pick.includes(r));afRenderRooms();afRoomRequest(true,true);
}
async function afRoomStop(){
  const P=afRoomPlan;if(!P||!P.chainAt)return;
  try{const dir=await afBridgeDir();const w=await (await dir.getFileHandle('cms_rooms_cancel.json',{create:true})).createWritable();await w.write(JSON.stringify({reqAt:P.chainAt,at:Date.now()}));await w.close();afToast('멈추기 요청을 보냈습니다 — 지금 기다리는 묶음 다음은 만들지 않습니다');}catch(e){alert('요청 실패: '+e.message);}
}
// 파일을 새로 올리거나 새로고침해도 돌고 있는 작업(특히 차례로 만들기)의 상태 줄과 [멈추기]를 다시 붙인다 (12-03)
async function afRoomResume(){
  try{
    const dir=await afBridgeDir();
    const st=JSON.parse(await (await (await dir.getFileHandle('cms_rooms_status.json')).getFile()).text());
    if(!afRoomPlan||st.state!=='running')return;
    afRoomPlan.chainAt=st.chain?st.reqAt:0;
    afRenderRooms(st);afRoomWatch(st.reqAt,!!st.chain);
  }catch(e){}
}
function afRoomWatch(at,chain){
  clearInterval(afRoomPoll);let n=0;
  afRoomPoll=setInterval(async()=>{
    if(++n>(chain?5400:180)){clearInterval(afRoomPoll);return;}
    try{
      const dir=await afBridgeDir();
      const st=JSON.parse(await (await (await dir.getFileHandle('cms_rooms_status.json')).getFile()).text());
      if(st.reqAt!==at)return;
      afRenderRooms(st);
      if(st.state!=='running')clearInterval(afRoomPoll);
    }catch(e){}
  },4000);
}
async function afIngest(files){
  const msgs=[];
  for(const f of files){
    let buf,res;
    try{buf=await f.arrayBuffer();res=await afFileAoa(f,buf);buf=res.buf||buf;}
    catch(e){msgs.push(e.message==='CANCEL'?`${f.name}: 비밀번호 입력을 취소했습니다`:e.message==='UNSUPPORTED'?`${f.name}: 이 암호 방식은 풀 수 없습니다 — 엑셀에서 암호를 지운 사본을 올려 주세요`:`${f.name}: 읽을 수 없는 파일`);continue;}
    const p=afParsePerf(res.aoa,f.name);
    if(p){
      if(!p.date){msgs.push(`${f.name}: 날짜를 못 찾았습니다`);continue;}
      p.src='끌어놓음';
      if(p.date>=afTodayISO()){
        afToday=p;
        if(!afYestAuto&&afYest&&afYest.date>=p.date){afYestAuto=true;afYest=null;}
        msgs.push(`오늘 오전 성과: ${afFmtD(p.date)}`);
      }else msgs.push(`${f.name}: 어제 계약은 신청자관리(일마감)로 올려 주세요 — 지난 15-7 파일은 쓰지 않습니다`);
      continue;
    }
    const crd=res.wb&&afParseCrd(res.wb,f.name);
    if(crd){msgs.push(afApplyCrd(crd));continue;}
    const inf=res.wb&&afParseInflow(res.wb,f.name);
    if(inf){afInflow=inf;afTotOv={};msgs.push(`실제 유입 DB: 영어 ${inf.eng}건 · 톡이즈 ${inf.tz}건${inf.other?` · 기타 ${inf.other}건(안 나눔)`:''}`);continue;}
    const ct=res.wb&&afParseCont(res.wb,f.name);
    if(ct){
      if(!ct.date){msgs.push(`${f.name}: 신청일을 못 찾았습니다`);continue;}
      ct.src='끌어놓음';
      if(ct.date>=afTodayISO()){
        afToday=ct;
        if(!afYestAuto&&afYest&&afYest.date>=ct.date){afYestAuto=true;afYest=null;}
        msgs.push(`오늘 오전 일계약: ${afFmtD(ct.date)} 신청자관리 — 일계약 ${ct.nDay}건 (IN ${ct.nIn}건 제외)`);
      }else{afYest=ct;afYestAuto=false;msgs.push(`어제 계약(직접 지정): ${afFmtD(ct.date)} 신청자관리 — IN ${ct.nIn}건 제외`);}
      continue;
    }
    const sh=res.wb&&afParseSheet(res.wb,f.name,buf);
    if(sh){
      if(!sh.cols.length){msgs.push(`${f.name}: 「오후…」「…(영)」「…(톡)」 열을 못 찾았습니다`);continue;}
      afSheet=sh;afTotOv={};
      msgs.push(`분배 현황표: ${sh.cols.map(c=>c.letter+' '+c.label).join(', ')}`);continue;
    }
    msgs.push(`${f.name}: 15-7 일일성과·신청자관리·분배 현황표 중 어느 것도 아닙니다`);
  }
  afSaveState();
  afToast(msgs.join('\n'));
  if(afYestAuto)await afRefreshYest(false);else afRender();
}
function afToast(t){const el=afEl('afToast');if(!el||!t)return;el.textContent=t;el.classList.remove('hidden');clearTimeout(afToast._t);afToast._t=setTimeout(()=>el.classList.add('hidden'),4000);}
function afClearToday(){afToday=null;afSaveState();if(afYestAuto)afRefreshYest(false);else afRender();}
function afClearSheet(){afSheet=null;afTotOv={};afRender();}
function afClearInflow(){afInflow=null;afTotOv={};afSaveState();afRender();}
// ── [바탕화면 현황표 + 15-1 불러오기] (2026-12-09 사용자 요청) ──
// 브라우저는 바탕화면·CMS를 못 쓰므로 공용폴더 _자동백업에 요청을 남기면 감시 프로그램(cms_auto/inflow_fetch.mjs)이
// 15-1 랜딩DB관리 뇌새김·톡이즈 목록(고객 정보 칸은 뺀 것)과 바탕화면 현황표 복사본을 같은 폴더에 둔다. 화면을 복사해 엑셀로 올리던 일을 대신한다.
let afDeskBusy=false,afDeskMsg='';
async function afLoadDesk(){
  if(afDeskBusy)return;
  const root=(typeof S!=='undefined'&&S&&S.fsRoot)||null;
  if(!root){afDeskMsg='공용폴더를 먼저 연결해 주세요(맨 위 [공용폴더 연결])';afRender();return;}
  const dir=U.DIST_DIR+'/_자동백업/';
  afDeskBusy=true;afDeskMsg='감시 프로그램에 맡겼습니다. 15-1 목록과 바탕화면 현황표를 가져오는 중…';afRender();
  try{
    if(!(await M.fsaccess.ensureWritable(root))){afDeskMsg='공용폴더에 쓸 권한이 없습니다';return;}
    const id=Date.now().toString(36)+Math.random().toString(36).slice(2,6);
    await M.fsaccess.writeFile(root,dir+'유입DB_요청.json',new TextEncoder().encode(JSON.stringify({id,at:Date.now(),date:afTodayISO()})),{overwrite:true});
    let res=null;
    for(let i=0;i<60&&!res;i++){   // 최대 90초
      await new Promise(r=>setTimeout(r,1500));
      try{const o=JSON.parse(new TextDecoder().decode(await M.fsaccess.readFile(root,dir+'유입DB_결과.json')));if(o&&o.id===id)res=o;}catch(e){}
    }
    if(!res){afDeskMsg='90초 안에 답이 없습니다. 감시 프로그램이 켜져 있는지 확인해 주세요';return;}
    const msgs=[],hm=new Date(res.at).toTimeString().slice(0,5);
    if(res.inflow&&res.inflow.aoa){
      const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(res.inflow.aoa),'15-1');
      const c=res.inflow.counts||{};
      const inf=afParseInflow(wb,'CMS 15-1 '+hm+' (뇌새김 '+(c['뇌새김']||0)+'·톡이즈 '+(c['톡이즈']||0)+'줄)');
      if(inf){afInflow=inf;afTotOv={};afSaveState();msgs.push(`실제 유입 DB: 영어 ${inf.eng}건 · 톡이즈 ${inf.tz}건${inf.other?` · 기타 ${inf.other}건(안 나눔)`:''}`);}
      else msgs.push('15-1 목록을 읽지 못했습니다');
    }
    if(res.sheet){
      const buf=await M.fsaccess.readFile(root,dir+res.sheet.file);
      await afIngest([new File([buf],res.sheet.name)]);
      msgs.push('현황표: '+res.sheet.name+(res.sheet.today?'':' ⚠️ 오늘 날짜 파일이 아닙니다'));
    }
    msgs.push(...(res.errors||[]).map(e=>'⚠️ '+e));
    afDeskMsg='✓ '+hm+' 불러옴 — '+msgs.join(' / ')+' (엑셀에서 저장하지 않은 고침은 안 들어갑니다)';
  }catch(e){afDeskMsg='불러오기 오류: '+e.message;}
  finally{afDeskBusy=false;afRender();}
}
const afDeskBtn=()=>`<button class="pv-btn pv-dark tg-mini" ${afDeskBusy?'disabled':''} onclick="afLoadDesk()">${afDeskBusy?'불러오는 중…':'바탕화면 현황표 + 15-1 불러오기'}</button>`;
function afUseAutoYest(){afYestAuto=true;afYest=null;afSaveState();afRefreshYest(false);}
function afSetTot(key,v){const s=String(v).trim();if(s==='')delete afTotOv[key];else afTotOv[key]=Math.max(0,Math.round(afNum(s)));afRenderResult();}

// ── 계산 ──
let afCntMemo=null;
function afCounts(){
  const sig=[afYest,afToday,afCrdY,afCrdT];
  if(afCntMemo&&afCntMemo.sig.every((x,i)=>x===sig[i]))return afCntMemo.v;
  const seen=new Set(),v={},get=n=>v[n]||(v[n]={y:0,yIn:0,t:0,tIn:0,tDay:0,crdY:0,crdT:0});
  const cont=(f,yt)=>{if(!f)return;
    for(const n in f.rows){const r=f.rows[n],g=get(n);
      if(r.ks)for(const [k,isIn,isDay] of r.ks){if(k){if(seen.has(k))continue;seen.add(k);}
        if(yt==='y'){if(isIn)g.yIn++;else g.y++;}else{if(isIn)g.tIn++;else{g.t++;if(isDay)g.tDay++;}}}
      else if(yt==='y'){g.y+=r.c;g.yIn+=r.ci||0;}else{g.t+=r.c;g.tIn+=r.ci||0;g.tDay+=r.dc;}   // 옛 저장본(고객키 없음)
    }
    (f.keys||[]).forEach(k=>k&&seen.add(k));};
  const crd=(f,key)=>{if(!f)return;for(const n in f.rows)for(const k of f.rows[n]){if(k){if(seen.has(k))continue;seen.add(k);}get(n)[key]++;}};
  cont(afYest,'y');crd(afCrdY,'crdY');cont(afToday,'t');crd(afCrdT,'crdT');
  afCntMemo={sig,v};return v;
}
function afScoreTz(bare){
  const y=afYest&&afYest.rows[bare],t=afToday&&afToday.rows[bare],g=afCounts()[bare]||{};
  const yc=(g.y||0)+(g.yIn||0)+(g.crdY||0),td=(g.t||0)+(g.tIn||0)+(g.crdT||0);
  const hol=!!(afHol&&afHol.names[bare]);
  let score=yc+td;if(hol&&score<1)score=1;
  return {yc,td,score,hol,found:!!(y||t)};
}
function afMinScore(pk){return pk==='tz'?1:AF_MIN_SCORE;}
function afScoreOf(bare){
  const y=afYest&&afYest.rows[bare], t=afToday&&afToday.rows[bare], g=afCounts()[bare]||{};
  const yc=g.y||0, td=g.tDay||0;   // 영어: IN 제외, 오늘은 일계약만 — 어제·오늘 파일에 같은 고객키가 있으면 어제 쪽에서만 센다
  return {yc,td,score:yc*AF_W_YEST+td*AF_W_TODAY,found:!!(y||t)};
}
// 최대 잔여법 — 합계가 정확히 total. 동률은 점수 높은 순 → 이름순. cap이 있으면 넘지 않는다
function afLRM(total,items,wKey,cap){
  const W=items.reduce((s,x)=>s+x[wKey],0);
  if(!W||!total)return items.map(()=>0);
  const raw=items.map(x=>total*x[wKey]/W);
  const out=raw.map(Math.floor);
  let left=total-out.reduce((s,v)=>s+v,0);
  const ord=items.map((x,i)=>i).sort((a,b)=>(raw[b]-Math.floor(raw[b]))-(raw[a]-Math.floor(raw[a]))||items[b].score-items[a].score||items[a].bare.localeCompare(items[b].bare,'ko'));
  for(let k=0;left>0&&k<ord.length*3;k++){const i=ord[k%ord.length];if(cap&&out[i]>=cap[i])continue;out[i]++;left--;}
  return out;
}
// 영어 + 실제 유입 DB: ① W그룹 = 0~2계열·홈페이지·브랜드검색·타임보드 더위크 전부를 균등 ② H그룹 = 5계열 1인 N개
//  ③ N그룹 = 나머지 — (켜면) N그룹 모두에게 기본 N개를 깔고, 남은 수량을 2점 이상자에게 점수 비례. 「오후」 열만 고친다
function afAllocRoles(pk,cols,all,ex,out){
  const ci=Math.max(0,cols.findIndex(c=>c.label.includes('오후'))),col=cols[ci];
  const R=afRoles(),O=afOpts(),set=v=>new Set(String(v).toUpperCase().split(/[,\s]+/).filter(Boolean));
  const ws=set(R.w),hs=set(R.h),ns=set(R.n);
  const roleOf=g=>{g=String(g).toUpperCase();return ws.has(g)?'W':hs.has(g)?'H':ns.has(g)?'N':'';};
  const ppl=all.filter(r=>!ex.has(r.bare)&&!r.off&&roleOf(r.grp)&&(r.att||r.vals[col.c]>0)).map(r=>Object.assign({},r,afScoreOf(r.bare),{role:roleOf(r.grp),amt:0,cat:{},how:''}));
  const W=ppl.filter(p=>p.role==='W'),H=ppl.filter(p=>p.role==='H'),N=ppl.filter(p=>p.role==='N');
  const cats=afSheet.cats||[],have=new Set(cats.map(x=>x.key)),colOf=c=>!have.size||have.has(c)?c:'ml5';
  const U=Object.assign({},afInflow.units);   // 남은 DB 'W우선순위|항목' → 건수
  const give=(p,k)=>{const c=colOf(k.split('|')[1]);p.cat[c]=(p.cat[c]||0)+1;p.amt++;U[k]--;};
  const E=Object.values(U).reduce((a,b)=>a+b,0);
  // ① W그룹 = 홈페이지 → 브랜드검색 → 타임보드 더위크 → ML0 → ML1 → ML2 순으로, 하루 상한(오전 포함 35개·월요일 40개)까지 고르게
  const isMon=new Date(afBase()+'T00:00:00').getDay()===1,wCap=isMon?O.wCapMon:O.wCap;
  W.forEach(p=>{p.cap=Math.max(0,wCap-(p.am||0));p.how='W';});
  const WPRI=['hp','br','tb','ml0','ml1','ml2'];
  let wWant=0;for(const k in U)if(WPRI.includes(k.split('|')[0]))wWant+=U[k];
  for(const pri of WPRI)for(const k of Object.keys(U).filter(k=>k.split('|')[0]===pri).sort())
    while(U[k]>0){const p=W.filter(p=>p.amt<p.cap).sort((a,b)=>a.amt/a.f-b.amt/b.f||b.score-a.score||a.bare.localeCompare(b.bare,'ko'))[0];if(!p)break;give(p,k);}
  const wTot=W.reduce((x,p)=>x+p.amt,0);
  // ② H그룹 = ML5계열 1인 hPer개
  for(let i=0;i<O.hPer;i++)for(const p of H){if(i>=Math.round(O.hPer*p.f))continue;const k=Object.keys(U).find(k=>k.endsWith('|ml5')&&U[k]>0);if(!k)break;give(p,k);p.how='5계열';}
  const hTot=H.reduce((x,p)=>x+p.amt,0),hLack=H.reduce((x,p)=>x+Math.round(O.hPer*p.f),0)-hTot;
  // ③ N그룹 = 남은 DB를 모두 섞어(무작위) — (켰을 때) 모두에게 기본 b개, 나머지는 2점 이상자에게 점수 비례
  //   2026-12-07 사용자 결정: 0점자만 깔면 낮은 점수자가 0점자보다 적게 받을 수 있어 2점 이상자에게도 같은 기본을 깐다.
  //   모자라면 b를 모두에게 똑같이 줄인다(점수 있는 사람이 0점자보다 적게 받는 일이 없게)
  const N0=N.filter(p=>p.score<AF_MIN_SCORE),N2=N.filter(p=>p.score>=AF_MIN_SCORE).sort((a,b)=>b.score-a.score||a.bare.localeCompare(b.bare,'ko'));
  const bag=[];for(const k in U)for(let i=0;i<U[k];i++)bag.push(k);
  let seed=0;for(const ch of afBase()+'|'+bag.length)seed=(seed*31+ch.charCodeAt(0))>>>0;   // 같은 날·같은 파일이면 같은 결과
  const rnd=()=>{seed=(seed+0x6D2B79F5)>>>0;let t=seed;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
  for(let i=bag.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}
  const q=new Map();
  let rest=bag.length;
  let b=0;
  if(O.base&&N.length){b=Math.min(O.baseN,Math.floor(rest/N.length));N.forEach(p=>{const n=Math.round(b*p.f);q.set(p,n);rest-=n;});}
  if(N2.length){N2.forEach(p=>p.w=p.score*p.f);const a=afLRM(rest,N2,'w');N2.forEach((p,i)=>q.set(p,(q.get(p)||0)+a[i]));rest=0;}
  let bi=0;
  for(const p of N2.concat(N0)){const n=q.get(p)||0;for(let i=0;i<n&&bi<bag.length;i++)give(p,bag[bi++]);p.how=p.amt?(p.score>=AF_MIN_SCORE?'점수':'기본'):'';}
  ppl.forEach(p=>{if(p.f<1&&p.how)p.how+=' · 오전 반차 50%';});
  const bTot=N0.reduce((x,p)=>x+p.amt,0),nTot=N2.reduce((x,p)=>x+p.amt,0),left=bag.length-bi;
  // 현황표에 쓰기: 항목 열이 있으면 항목별로(영어 「오후 일반」은 비움), 없으면 「오후」 열에 합계
  ppl.forEach(p=>{
    if(cats.length){
      cats.forEach(x=>out.changes.set(x.letter+p.r,{old:p.cv[x.key],nw:p.cat[x.key]||0}));
      if(p.vals[col.c])out.changes.set(col.letter+p.r,{old:p.vals[col.c],nw:0});
    }else out.changes.set(col.letter+p.r,{old:p.vals[col.c],nw:p.amt});
  });
  const ord={W:0,H:1,N:2};
  const list=ppl.sort((a,b)=>ord[a.role]-ord[b.role]||b.score-a.score||a.bare.localeCompare(b.bare,'ko'));
  list.forEach(p=>{p.total=p.amt;p.by={[col.c]:p.amt};});
  return {roleMode:true,catMode:!!cats.length,cats,infCol:0,infN:E,cols:[col],colTot:[E],total:E,elig:list,rest:[],S:N2.reduce((s,p)=>s+p.score,0),zero:[],notFound:[],
    parts:{W:W.length,wTot,wWant,wCap,isMon,H:H.length,hTot,hLack,low5:afInflow.low5,N0:N0.length,bTot,b,N2:N2.length,nTot,left,miss:0}};
}
// 사업부마다: ① 대상 열 수량을 모두 합쳐 사람별 총 개수를 점수 비례로 ② 열별로는 남은 몫에 비례해 채운다
function afAllocate(){
  if(!afSheet)return null;
  const ex=new Set(afExcludes());
  const out={pools:{},changes:new Map()};   // changes: 'r|c' → {old,new}
  for(const pk in AF_POOLS){
    const cols=afSheet.cols.filter(c=>c.pools.includes(pk));
    if(!cols.length)continue;
    const all=afSheet.rows.filter(r=>r.pool===pk);
    // 받을 수 있는 사람 = 대상 그룹(I열) · 써놓은 값이 있거나 근태 「출근」 · 제외 명단 아님. H그룹은 무조건 0
    const gs=afGroupSet(pk);
    const zero=all.filter(r=>(AF_ZERO_GROUPS.has(r.grp.toUpperCase())||r.off)&&!ex.has(r.bare));   // H그룹과 오후에 없는 사람(오후 반차 등)은 무조건 0
    zero.forEach(r=>cols.forEach(c=>out.changes.set(c.letter+r.r,{old:r.vals[c.c],nw:0})));
    const cand=all.filter(r=>!AF_ZERO_GROUPS.has(r.grp.toUpperCase())&&!r.off&&!ex.has(r.bare)&&(!gs.size||gs.has(r.grp.toUpperCase()))&&(r.att||cols.some(c=>r.vals[c.c]>0))).map(r=>Object.assign({},r,pk==='tz'?afScoreTz(r.bare):afScoreOf(r.bare)));
    const MS=afMinScore(pk);
    // 톡이즈 신입(입사 1개월 이내): 계약이 있어 대상이면 1/n 100%, 계약이 없어도 대상에 넣고 1/n의 50% (사용자 지정 2026-12-02)
    if(pk==='tz')cand.forEach(p=>{p.newbie=afIsNewbie(p.bare);p.half=p.newbie&&p.score<MS;});
    const elig=cand.filter(p=>p.score>=MS||p.half).sort((a,b)=>(a.half-b.half)||b.score-a.score||a.bare.localeCompare(b.bare,'ko'));
    // 나눌 수량 = 이번에 다시 쓰는 사람(대상 후보 + H그룹)에게 써놓은 값의 합 — 그대로 두는 사람 몫은 건드리지 않는다
    const touched=new Set(cand.map(p=>p.r).concat(zero.map(r=>r.r)));
    if(pk==='eng'&&afInflow&&afInflow.eng>0&&afInflow.units){out.pools[pk]=afAllocRoles(pk,cols,all,ex,out);continue;}
    const infN=afInflow?afInflow[pk]:0;
    const infCol=infN>0?Math.max(0,cols.findIndex(c=>c.label.includes('오후'))):-1;   // 유입 DB는 구분 없이 「오후」 열(없으면 첫 대상 열)로
    const colTot=cols.map((c,ci)=>{const k=c.c+'|'+pk;return k in afTotOv?afTotOv[k]:ci===infCol?infN:all.filter(r=>touched.has(r.r)).reduce((s,r)=>s+r.vals[c.c],0);});
    const total=colTot.reduce((a,b)=>a+b,0);
    elig.forEach(p=>{p.one=(p.half?0.5:1)*p.f;p.w=p.score*p.f;});   // 오전 반차: 영어는 점수 몫의 50%, 톡이즈는 1/n의 50%(신입 50%와 겹치면 25%)
    const tot=afLRM(total,elig,pk==='tz'?'one':'w');   // 톡이즈는 받을지만 점수로 정하고 수량은 1/n (사용자 지정 2026-12-02)
    // 톡이즈 휴일 근무자는 최소 1개 — 0개면 가장 많이 받은 사람(모두 1개면 휴일 근무 아닌 최저점자)에게서 1개 가져온다(합계 유지)
    if(pk==='tz')elig.forEach((p,i)=>{if(!p.hol||tot[i]>0)return;let m=-1;tot.forEach((v,j)=>{if(v>1&&(m<0||v>tot[m]))m=j;});
      if(m<0)for(let j=elig.length-1;j>=0;j--)if(tot[j]>0&&!elig[j].hol){m=j;break;}   // 모두 1개뿐이면 휴일 근무가 아닌 사람 중 점수 낮은 사람에게서
      if(m>=0){tot[m]--;tot[i]=1;}});
    const rem=tot.slice();
    const by=elig.map(()=>({}));
    cols.forEach((c,ci)=>{
      const w=elig.map((p,i)=>({bare:p.bare,score:p.score,r:rem[i]}));
      const a=afLRM(colTot[ci],w,'r',rem);
      a.forEach((v,i)=>{by[i][c.c]=v;rem[i]-=v;});
    });
    elig.forEach((p,i)=>{p.total=tot[i];p.by=by[i];});
    cand.filter(p=>p.score<MS&&!p.half).forEach(p=>{p.total=0;p.by={};cols.forEach(c=>p.by[c.c]=0);});
    cand.forEach(p=>cols.forEach(c=>out.changes.set(c.letter+p.r,{old:p.vals[c.c],nw:p.by[c.c]})));
    const notFound=cand.filter(p=>!p.found).map(p=>p.bare);
    out.pools[pk]={infCol,infN,zero:zero.filter(r=>cols.some(c=>r.vals[c.c]>0)),cols,colTot,total,elig,MS,rest:cand.filter(p=>p.score<MS&&!p.half).sort((a,b)=>b.score-a.score||a.bare.localeCompare(b.bare,'ko')),S:elig.reduce((s,p)=>s+p.score,0),notFound};
  }
  return out;
}

// ── 렌더 ──
function afRender(){afRenderSrc();afRenderResult();afRenderEx();}
function afRenderSrc(){
  const el=afEl('afSrc');if(!el)return;
  const base=afBase();
  const yMsg={nohandle:'공용폴더가 연결돼 있지 않습니다. 맨 위 <b>[공용폴더 연결]</b>로 Y: 드라이브의 700_영업관리실 폴더를 연결하거나, 어제 파일을 여기에 끌어놓아 주세요.',perm:'공용폴더 접근 허용이 필요합니다.',nodir:'공용폴더에서 「1-5 신청자관리(일마감)」 폴더를 못 찾았습니다.',nofile:`「1-5 신청자관리(일마감)」에 ${afFmtD(base)} 이전 영업일 파일이 없습니다.`}[afFolderMsg]||'';
  const box=(ttl,p,extra,empty)=>`<div class="af-src${p?'':' af-src-empty'}"><div class="af-src-t">${ttl}</div>${p?`<div class="af-src-d">${afFmtD(p.date)}</div><div class="af-src-f">${p.src} · ${afEsc(p.fileName||'')}</div>${p.kind==='cont'?`<div class="af-src-f">계약 ${(p.nAll-p.nIn).toLocaleString()}건 · IN ${p.nIn}건 제외</div>`:''}`:`<div class="af-src-f">${empty}</div>`}${extra||''}</div>`;
  const yExtra=afBusy?'<div class="af-src-f">⏳ 공용폴더 확인 중…</div>':
    (!afYestAuto?`<button class="pv-btn tg-mini" onclick="afUseAutoYest()">공용폴더 파일로 되돌리기</button>`:
     (afFolderMsg==='perm'?`<button class="pv-btn pv-dark tg-mini" onclick="afRefreshYest(true)">공용폴더 허용</button>`:
      `<button class="pv-btn tg-mini" onclick="afRefreshYest(true)">다시 찾기</button>`));
  const sh=afSheet,inf=afInflow;
  const infBox=`<div class="af-src${inf?'':' af-src-empty'}"><div class="af-src-t">실제 유입 DB (나눌 수량)</div>${inf?`<div class="af-src-d" style="font-size:15px">영어 ${inf.eng}건 · 톡이즈 ${inf.tz}건</div><div class="af-src-f">${afEsc(inf.fileName)} · 유입 ${afEsc(inf.from.slice(5))} ~ ${afEsc(inf.to.slice(11))}${inf.other?` · 기타 ${inf.other}건 제외`:''}</div><button class="pv-btn tg-mini" onclick="afClearInflow()">지우기</button> ${afDeskBtn()}`:'<div class="af-src-f"><b>[불러오기]를 누르거나 DB수 파일을 끌어놓아 주세요</b><br>CMS 15-1 뇌새김+톡이즈 목록의 제품(코드)타입 뇌새김 → 영어, 톡이즈 → 톡이즈 건수를 「오후」 열 수량으로 씁니다. 없으면 현황표에 써놓은 값 합계</div>'+afDeskBtn()}</div>`;
  const cy=afCrdY,ct=afCrdT,crdUp=!!((cy&&cy.src==='올림')||(ct&&ct.src==='올림'));
  const crdBox=`<div class="af-src${cy||ct?'':' af-src-empty'}"><div class="af-src-t">톡이즈 신용정보 보류 (1-2)</div>
    <div class="af-src-d" style="font-size:15px">어제 ${cy?cy.n+'건':'-'} · 오늘 ${ct?ct.n+'건':'-'}</div>
    <div class="af-src-f">${[cy,ct].filter(Boolean).map(x=>`${x.src==='올림'?'올림':afIsCrdAuto(x)?afEsc(x.src):'공용폴더'} · ${afEsc(x.fileName||'')}`).filter((v,i,a)=>a.indexOf(v)===i).join('<br>')||'1-2 고객관리 파일을 올려 주세요 (고객상태 「신용정보 보류」만 셈)'}</div>
    <label class="pv-btn pv-dark tg-mini" style="cursor:pointer">파일 올리기<input type="file" accept=".xlsx,.xls" multiple hidden onchange="afIngest([...this.files]);this.value=''"></label>${crdUp?` <button class="pv-btn tg-mini" onclick="afClearCrd()">지우기</button>`:''}</div>`;
  el.innerHTML=box('어제 계약 (×1점)',afYest,yExtra,yMsg||'파일 없음')+
    box('오늘 오전 일계약 (×2점)',afToday,(afToday?`<button class="pv-btn tg-mini" onclick="afClearToday()">지우기</button> `:'')+`<button class="pv-btn tg-mini" onclick="afLoadTodayAuto()">CMS 파일 불러오기</button>`,'<b>오늘 신청자관리(일마감) 파일을 끌어놓아 주세요</b><br>분배일 = 오늘인 계약만 2점 (IN·재콜 제외)')+
    `<div class="af-src${sh?'':' af-src-empty'}"><div class="af-src-t">DB 분배 현황표</div>${sh?`<div class="af-src-d" style="font-size:15px">${afEsc(sh.fileName)}</div><div class="af-src-f">${afEsc(sh.sheetName)} 시트 · 대상 열 ${sh.cols.map(c=>`<b>${c.letter}</b> ${afEsc(c.label)}`).join(', ')}</div><button class="pv-btn tg-mini" onclick="afClearSheet()">지우기</button> ${afDeskBtn()}`:'<div class="af-src-f"><b>[불러오기]를 누르거나 현황표 엑셀을 끌어놓아 주세요</b><br>바탕화면의 오늘 DB 분배 현황표를 가져옵니다. 「오후…」「…(영)」「…(톡)」 열만 다시 나눕니다</div>'+afDeskBtn()}</div>`+infBox+crdBox+
    (afDeskMsg?`<div class="af-src-f" style="grid-column:1/-1;margin-top:-4px;color:${/⚠️|오류|없어요|없습니다|못/.test(afDeskMsg)?'#c0392b':'#1e7e45'}">${afEsc(afDeskMsg)}</div>`:'');
  const w=[];
  if(afToday&&afToday.date!==afTodayISO())w.push(`오늘 오전 파일 날짜가 오늘이 아닙니다 (${afFmtD(afToday.date)})`);
  if(!afToday)w.push('오늘 오전 파일이 아직 없어서 어제 계약만으로 계산하고 있습니다');
  {const d=afInflow&&String(afInflow.to||afInflow.from||'').slice(0,10);if(d&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<afTodayISO())w.push(`실제 유입 DB 파일이 오늘 것이 아닙니다 (${afFmtD(d)}) — 지우거나 오늘 DB수 파일을 올려 주세요`);}   // 지난 파일이 남아 있으면 모르고 쓰게 됨(12-07)
  if(afToday&&afYest&&afYest.date>=afToday.date)w.push('어제 파일 날짜가 오늘 파일보다 늦거나 같습니다');
  if(afYest&&afIsOff(afYest.date))w.push(`어제 파일(${afFmtD(afYest.date)})이 주말·공휴일입니다`);
  const warn=afEl('afWarn');warn.innerHTML=w.map(x=>`<div>⚠ ${x}</div>`).join('');warn.classList.toggle('hidden',!w.length);
}
function afRenderResult(){
  const el=afEl('afResult');if(!el)return;
  const btns=['afSheetBtn','afExcelBtn','afCopyBtn'];
  const dis=v=>btns.forEach(id=>{const b=afEl(id);if(b)b.disabled=v;});
  if(!afSheet){el.innerHTML='<div class="tg-none">DB 분배 현황표를 끌어놓으면 대상자별 수량이 나옵니다.</div>';dis(true);return;}
  if(!afYest&&!afToday){el.innerHTML='<div class="tg-none">어제·오늘 성과 파일이 있어야 계산할 수 있습니다.</div>';dis(true);return;}
  const a=afAllocate();
  let h='';
  for(const pk in a.pools){
    const P=a.pools[pk];
    const multi=P.cols.length>1;
    h+=`<div class="tg-h3" style="margin-top:6px">${AF_POOLS[pk].label} <span class="tg-src">(${AF_POOLS[pk].centers.join('·')})</span><label class="af-tot" style="margin-left:14px"><span class="tg-src">대상 그룹(${afSheet.grpLetter}열)</span><input class="pv-input tg-in" style="width:70px" value="${afEsc(afGroups()[pk])}" placeholder="전체" onchange="afSetGroups('${pk}',this.value)"></label></div>`;
    h+=`<div class="af-tots">${P.cols.map((c,i)=>{const k=c.c+'|'+pk;const ov=k in afTotOv;return `<label class="af-tot"><span>${c.letter} ${afEsc(c.label)}</span><input class="pv-input tg-in" type="number" min="0" style="width:80px;text-align:right${ov?';border-color:#4361ee':''}" value="${P.colTot[i]}" onchange="afSetTot('${k}',this.value)"> 건${!ov&&i===P.infCol?' <span class="tg-src">← 실제 유입 DB</span>':''}${ov?` <button class="pv-btn tg-x" title="현황표 합계로" onclick="afSetTot('${k}','')">↺</button>`:''}</label>`;}).join('')}</div>`;
    if(pk==='tz'){
      const hs=afHol?Object.keys(afHol.names):[];
      h+=`<div class="tg-help">톡이즈 점수 = 어제(직전 영업일) 계약 + 오늘 오전 계약(신규·이전 DB 모두, IN 포함) + 1-2 고객관리 「신용정보 보류」, 합계 1건 이상이면 건수 비례. 신용정보 보류: 어제 ${afCrdY?afCrdY.n+'건':'<b>파일 없음</b>'} · 오늘 ${afCrdT?afCrdT.n+'건':'<b>파일 없음 — 오늘 1-2 고객관리를 끌어놓아 주세요</b>'}${afHol&&afHol.days.length?` · 휴일(${afHol.days.map(d=>d.slice(5)).join(', ')}) 근무 ${hs.length}명은 최소 1건으로 대상 포함`:''} · 신입(근태보고 입사일부터 1개월)은 계약이 있으면 1/n, 없어도 1/n의 50%${afHire?'':' <b>— 근태보고 입사일을 못 읽었습니다</b>'}</div>`;
    }
    if(P.roleMode){
      const R=afRoles(),O=afOpts(),Q=P.parts,wi=afInflow.w,inp=(k,v,w)=>`<input class="pv-input tg-in" style="width:${w||60}px" value="${afEsc(v)}" onchange="afSetRole('${k}',this.value)">`;
      h+=`<div class="af-tots"><label class="af-tot"><span>W그룹(I열)</span>${inp('w',R.w)}</label><label class="af-tot"><span>N그룹</span>${inp('n',R.n)}</label><label class="af-tot"><span>H그룹</span>${inp('h',R.h)}</label>
        <label class="af-tot"><span>W 하루 최대</span><input class="pv-input tg-in" type="number" min="0" style="width:55px;text-align:right" value="${O.wCap}" onchange="afSetOpt('wCap',this.value)"> 개 <span class="tg-src">월요일</span><input class="pv-input tg-in" type="number" min="0" style="width:55px;text-align:right" value="${O.wCapMon}" onchange="afSetOpt('wCapMon',this.value)"> 개</label>
        <label class="af-tot"><span>H 1인당</span><input class="pv-input tg-in" type="number" min="0" style="width:60px;text-align:right" value="${O.hPer}" onchange="afSetOpt('hPer',this.value)"> 개</label>
        <label class="af-tot"><input type="checkbox" ${O.base?'checked':''} onchange="afSetOpt('base',this.checked)"><span title="N그룹 모두(0점자 포함)에게 먼저 깔고, 남은 수량은 2점 이상자에게 점수 비례">N 모두 기본</span><input class="pv-input tg-in" type="number" min="0" style="width:50px;text-align:right" value="${O.baseN}" onchange="afSetOpt('baseN',this.value)"> 개씩</label></div>`;
      h+=`<div class="af-sum">W <b>${Q.W}명 · ${Q.wTot}건</b> <span class="tg-src">(대상 ${Q.wWant}건: 홈페이지 ${wi.hp} · 브랜드검색 ${wi.brand} · 타임보드 더위크 ${wi.tbwk} · ML0~2 나머지, 하루 ${Q.wCap}개까지)</span>
        · H <b>${Q.H}명 · ${Q.hTot}건</b> <span class="tg-src">(5계열 ${Q.low5}건 중)</span>
        · N <b>${Q.N0+Q.N2}명 · ${Q.bTot+Q.nTot}건</b> <span class="tg-src">(0점 ${Q.N0}명 ${Q.bTot} + 2점 이상 ${Q.N2}명 ${Q.nTot}${Q.b?' — 모두 기본 '+Q.b+'개씩 포함':''} · ${P.S}점)</span></div>`;
      if(Q.W&&Q.wTot<Q.wWant)h+=`<div class="tg-help">W그룹은 오전 포함 하루 ${Q.wCap}개${Q.isMon?'(월요일)':''}까지라 W 몫 ${Q.wWant}건 중 ${Q.wWant-Q.wTot}건을 N그룹으로 돌렸습니다.</div>`;
      if(!Q.W&&Q.wWant)h+=`<div class="af-warn">⚠ W그룹 인원이 없어 W 몫 ${Q.wWant}건을 N그룹 점수 분배로 돌렸습니다.</div>`;
      if(Q.hLack>0)h+=`<div class="af-warn">⚠ ML5계열이 모자라 H그룹에 ${Q.hLack}건을 덜 주었습니다.</div>`;
      if(Q.left>0)h+=`<div class="af-warn">⚠ 2점 이상인 N그룹이 없어 ${Q.left}건이 나눠지지 않습니다.</div>`;
      if(P.catMode)h+=`<div class="tg-help">현황표 항목 열(${P.cats.map(x=>x.letter+' '+afEsc(x.label)).join(', ')})에 항목별로 나눠 쓰고, 영어 대상자의 「${afEsc(P.cols[0].label)}」은 비웁니다. W = 홈페이지 → 브랜드검색 → 타임보드 더위크 → ML0 → ML1 → ML2 순으로 하루 상한까지, H = ML5계열, N = 남은 DB를 모두 섞어 무작위(같은 날·같은 파일이면 같은 결과).</div>`;
      if(Q.miss)h+=`<div class="af-warn">⚠ 항목 수량이 모자라 ${Q.miss}건을 항목 열에 못 썼습니다.</div>`;
    }else
    h+=`<div class="af-sum">대상 <b>${P.elig.length}명</b> · 총 <b>${P.S}점</b> · 나눌 수량 <b>${P.total.toLocaleString()}건</b>${P.S&&P.total?` · 1점당 <b>${(P.total/P.S).toFixed(2)}건</b>`:''}</div>`;
    if(P.total&&!P.elig.length)h+=`<div class="af-warn">⚠ 2점 이상인 사람이 없어 ${P.total}건이 나눠지지 않습니다.</div>`;
    const list=P.elig.concat(P.rest);
    if(list.length){
      h+=`<div class="tg-scroll"><table class="tg-tbl af-tbl"><tr><th>코디명</th><th>센터</th><th>그룹</th><th>어제 계약</th><th>${pk==='tz'?'오늘 오전<br>계약':'오늘 오전<br>일계약'}</th><th>점수</th>${P.cols.map(c=>`<th>${c.letter} ${afEsc(c.label)}<br><span class="tg-src">써놓은 값 → 변경</span></th>`).join('')}${multi?'<th>합계</th>':''}</tr>`;
      h+=`<tr class="tg-sum"><td>합계</td><td></td><td></td><td class="n">${list.reduce((s,p)=>s+p.yc,0)}</td><td class="n">${list.reduce((s,p)=>s+p.td,0)}</td><td class="n">${P.S}</td>${P.cols.map((c,i)=>`<td class="n">${list.reduce((s,p)=>s+p.vals[c.c],0)} → ${P.colTot[i]}</td>`).join('')}${multi?`<td class="n">${P.total}</td>`:''}</tr>`;
      for(const p of list){
        const off=P.roleMode?!p.amt:p.score<(P.MS||AF_MIN_SCORE)&&!p.half;
        const catTxt=P.catMode&&p.cat?P.cats.filter(x=>p.cat[x.key]).map(x=>`${x.label.replace('계열','')} ${p.cat[x.key]}`).join(' · '):'';
        h+=`<tr class="${off?'tg-off':''}"><td><b>${afEsc(p.raw||p.bare)}</b>${p.hol?' <span class="tg-tag">휴일근무</span>':''}${p.newbie?` <span class="tg-tag">신입${p.half?' 50%':''}</span>`:''}${p.f<1?' <span class="tg-tag">오전 반차 50%</span>':''}</td><td>${afEsc(p.center)}</td><td style="text-align:center">${afEsc(p.grp)}${p.role==='W'?` <span class="tg-src">오전 ${p.am}</span>`:''}${p.role?` <span class="tg-src">${p.role}${p.how?'·'+p.how:''}</span>`:''}</td><td class="n">${p.yc}</td><td class="n">${p.td}</td><td class="n"><b>${p.score}</b></td>${P.cols.map(c=>{const o=p.vals[c.c],n=p.by[c.c];return `<td class="n${n?' af-db':''}"><span class="tg-src">${o}</span> → <b>${n}</b>${catTxt?`<div class="tg-src" style="white-space:nowrap">${catTxt}</div>`:''}</td>`;}).join('')}${multi?`<td class="n af-db">${p.total}</td>`:''}</tr>`;
      }
      h+='</table></div>';
    }
    if(P.zero.length)h+=`<div class="tg-help">0으로 (H그룹·오후에 없는 사람): ${P.zero.map(r=>afEsc(r.bare)+(r.off?' '+afEsc(r.attTxt):'')+' ('+P.cols.map(c=>r.vals[c.c]).join('/')+' → 0)').join(', ')}</div>`;
  }
  if(a.pools.tz){const TP=a.pools.tz,rec=TP.elig.filter(p=>p.total>0);
    h+=`<div class="pv-card" style="margin-top:12px;background:#f8fafc"><div class="tg-h3">톡이즈 → CMS 15-14 DB분배 자동화 (그룹 2026-08-19~ 톡이즈)</div>
      <div class="tg-help">코디 관리에서 <b>받는 사람 ${rec.length}명 = 지금 「당일 최대 DB 분배 수량」 + 오후 개수</b>, 나머지는 전부 0으로 저장 → 분배수량 전체조회 → 순차 분배 실행. 이 PC의 cms_auto가 합니다(10초 안에 시작). <b>순차 분배 실행은 실제로 DB를 나눠 줍니다.</b></div>
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="pv-btn" ${rec.length?'':'disabled'} onclick="afTzRequest(0)">확인만 (저장 안 함)</button><button class="pv-btn pv-dark" ${rec.length?'':'disabled'} onclick="afTzRequest(2)">코디 관리 저장 + 순차 분배 실행</button></div>
      <div id="afTzStatus" style="margin-top:8px"></div></div>`;}
  const untouched=afSheet.rows.filter(r=>!r.pool).length;
  h+=`<div class="tg-help" style="margin-top:12px">다른 센터(강동·당산 등) ${untouched}명, 대상 그룹이 아닌 사람, 제외 명단, 대상이 아닌 열은 현황표에 써놓은 값 그대로 둡니다.</div>`;
  el.innerHTML=h;
  dis(false);
}
function afRenderEx(){
  const ex=afExcludes();
  const t=afEl('afExCnt');if(t)t.textContent=ex.length;
  const ta=afEl('afExText');if(ta&&document.activeElement!==ta)ta.value=ex.join(' ');
}

// ── 내보내기 ──
// ① 현황표 수정본: 원본 xlsx의 그 칸 값만 바꾼다(서식·수식·다른 시트 그대로). 열면 엑셀이 수식을 다시 계산
async function afDownloadSheet(){
  const a=afAllocate();if(!a)return;
  const zip=await JSZip.loadAsync(afSheet.buf);
  const wbx=await zip.file('xl/workbook.xml').async('string');
  const rels=await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const sm=wbx.match(new RegExp('<sheet[^>]*name="'+esc(afSheet.sheetName.replace(/&/g,'&amp;'))+'"[^>]*r:id="([^"]+)"'))||wbx.match(new RegExp('<sheet[^>]*r:id="([^"]+)"[^>]*name="'+esc(afSheet.sheetName)+'"'));
  if(!sm){alert('현황표 시트를 찾지 못했습니다');return;}
  const tm=rels.match(new RegExp('<Relationship[^>]*Id="'+esc(sm[1])+'"[^>]*Target="([^"]+)"'))||rels.match(new RegExp('<Relationship[^>]*Target="([^"]+)"[^>]*Id="'+esc(sm[1])+'"'));
  const path=('xl/'+tm[1].replace(/^\/?xl\//,'')).replace(/\/\.\//g,'/');
  let xml=await zip.file(path).async('string');
  let n=0;
  for(const [key,ch] of a.changes){
    if(ch.old===ch.nw)continue;
    xml=afSetCell(xml,key,+key.replace(/^[A-Z]+/,''),ch.nw);n++;
  }
  zip.file(path,xml);
  zip.file('xl/workbook.xml',/<calcPr\b/.test(wbx)?wbx.replace(/<calcPr\b([^>]*?)\s*\/?>/,(m,at)=>`<calcPr${at.replace(/\s*fullCalcOnLoad="[^"]*"/,'')} fullCalcOnLoad="1"/>`):wbx.replace('</workbook>','<calcPr fullCalcOnLoad="1"/></workbook>'));
  const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const nm=afSheet.fileName.replace(/\.xlsx?$/i,'')+'_오후분배.xlsx';
  const l=document.createElement('a');l.href=URL.createObjectURL(blob);l.download=nm;l.click();setTimeout(()=>URL.revokeObjectURL(l.href),3000);
  afToast(`${n}칸을 고쳐 내려받았습니다`);
}
// 시트 XML에서 한 칸을 숫자로 바꾼다(스타일 유지·수식 제거). 칸이 없으면 행 안 열 순서에 맞게 넣는다
function afSetCell(xml,ref,row,val){
  const re=new RegExp('<c r="'+ref+'"([^>]*?)(?:/>|>[\\s\\S]*?</c>)');
  const m=xml.match(re);
  if(m){const s=(m[1].match(/\ss="\d+"/)||[''])[0];return xml.replace(re,`<c r="${ref}"${s}><v>${val}</v></c>`);}
  const rr=new RegExp('(<row r="'+row+'"[^>]*?)(/>|>([\\s\\S]*?)</row>)');
  const rm=xml.match(rr);
  const cell=`<c r="${ref}"><v>${val}</v></c>`;
  if(!rm)return xml;   // 행 자체가 없으면 건드리지 않는다(현황표 대상 행은 항상 있음)
  if(rm[2]==='/>')return xml.replace(rr,`${rm[1]}>${cell}</row>`);
  const col=XLSX.utils.decode_col(ref.replace(/\d+$/,''));
  let inner=rm[3],placed=false;
  inner=inner.replace(/<c r="([A-Z]+)\d+"/g,(t,cl)=>{if(!placed&&XLSX.utils.decode_col(cl)>col){placed=true;return cell+t;}return t;});
  if(!placed)inner+=cell;
  return xml.replace(rr,`${rm[1]}>${inner}</row>`);
}
// ② 코디명 | DB개수 (대상 열 합계, 받는 사람만)
function afOutRows(){
  const a=afAllocate();
  const head=['코디명','DB개수'],rows=[];
  for(const pk in a.pools){const P=a.pools[pk];P.elig.filter(p=>p.total>0).forEach(p=>rows.push([p.raw||p.bare,p.total]));}
  return {head,rows};
}
async function afCopy(){
  const {head,rows}=afOutRows();
  try{await navigator.clipboard.writeText([head,...rows].map(r=>r.join('\t')).join('\n'));afToast('복사했습니다 — 엑셀에 붙여넣어 주세요');}catch(e){alert('복사 실패: '+e.message);}
}
async function afDownloadExcel(){
  const {head,rows}=afOutRows();if(!rows.length)return;
  const aoa=[head,...rows,['합계',rows.reduce((s,r)=>s+r[1],0)]];
  const ws=XLSX.utils.aoa_to_sheet(aoa);
  const bd={top:{style:'thin',color:{rgb:'D0D5DD'}},bottom:{style:'thin',color:{rgb:'D0D5DD'}},left:{style:'thin',color:{rgb:'D0D5DD'}},right:{style:'thin',color:{rgb:'D0D5DD'}}};
  for(let R=0;R<aoa.length;R++)for(let C=0;C<2;C++){
    const ad=XLSX.utils.encode_cell({r:R,c:C});if(!ws[ad])continue;
    const top=R===0,sum=R===aoa.length-1;
    ws[ad].s={font:{bold:top||sum,color:{rgb:top?'FFFFFF':'1F2937'},name:'맑은 고딕',sz:10},fill:top?{fgColor:{rgb:'2D3748'}}:sum?{fgColor:{rgb:'EEF1FE'}}:undefined,alignment:{horizontal:C===0&&!top?'left':'center',vertical:'center'},border:bd};
  }
  ws['!cols']=[{wch:12},{wch:10}];
  const wb=XLSX.utils.book_new();const d=afBase().slice(2).replace(/-/g,'');
  XLSX.utils.book_append_sheet(wb,ws,'오후분배_'+d);
  const zip=await JSZip.loadAsync(XLSX.write(wb,{bookType:'xlsx',type:'array',bookSST:true}));
  for(const p of Object.keys(zip.files)){if(p.startsWith('xl/worksheets/sheet')&&p.endsWith('.xml')){const x=await zip.file(p).async('string');zip.file(p,x.replace(/<sheetView(?=[\s>])/g,'<sheetView showGridLines="0"'));}}
  const blob=await zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const l=document.createElement('a');l.href=URL.createObjectURL(blob);l.download=`오후분배_${d}.xlsx`;l.click();setTimeout(()=>URL.revokeObjectURL(l.href),2000);
}
