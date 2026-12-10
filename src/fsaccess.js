(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.fsaccess = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // 공용폴더(Y:\700_영업관리실) 연결. 브라우저 전용(File System Access API). wm_report와 같은 방식이다.
  // 폴더 핸들만 IndexedDB(wmTargetFS)에 기억한다. 파일 내용은 저장하지 않는다.
  const KV_DB = 'wmTargetFS';
  const MARKERS = ['04_영업관리실 성과', '00_2023년 이전자료']; // 이 중 하나는 있어야 올바른 폴더

  function kv() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(KV_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function kvGet(k) {
    try { const d = await kv(); return await new Promise(r => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); }
    catch (e) { return null; }
  }
  async function kvSet(k, v) {
    try { const d = await kv(); await new Promise(r => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = r; t.onerror = r; }); }
    catch (e) { /* 기억 못 해도 이번 세션은 쓸 수 있다 */ }
  }

  const supported = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

  async function isRoot(h) {
    for (const m of MARKERS) { try { await h.getDirectoryHandle(m); return true; } catch (e) { /* 다음 */ } }
    return false;
  }

  // 폴더 고르기 → 확인 → 기억. 취소하면 null.
  async function connect() {
    if (!supported()) throw new Error('이 브라우저는 폴더 연결을 지원하지 않습니다. 크롬이나 엣지에서 열어 주세요.');
    let h;
    // 결과 파일을 일자 폴더에 쓰므로 쓰기 권한도 받는다(오너 허락함)
    try { h = await window.showDirectoryPicker({ id: 'wmtarget', mode: 'readwrite' }); }
    catch (e) { if (e.name === 'AbortError') return null; throw e; }
    if (!await isRoot(h)) throw new Error('고른 폴더: ' + h.name + '\n\n' +
      "이 폴더 말고 Y: 드라이브 바로 아래의 '700_영업관리실' 폴더를 골라 주세요.\n\n" +
      '1. 폴더 고르는 창에서 Y: 드라이브로 갑니다.\n' +
      '2. 700_영업관리실을 한 번만 클릭합니다(안으로 들어가지 않습니다).\n' +
      '3. [폴더 선택]을 누르고, 권한을 물으면 허용합니다.');
    await kvSet('root', h);
    return h;
  }

  // 기억해 둔 핸들과 권한 상태: {handle, permission:'granted'|'prompt'|'denied'} 또는 null
  async function restore() {
    const h = await kvGet('root');
    if (!h) return null;
    try { return { handle: h, permission: await h.queryPermission({ mode: 'read' }) }; }
    catch (e) { return null; }
  }

  // 사용자 클릭 안에서 불러야 한다
  async function requestPermission(h, mode) {
    return (await h.requestPermission({ mode: mode || 'read' })) === 'granted';
  }
  // 쓰기 권한이 있는지 보고, 없으면 묻는다(버튼 클릭 직후, 다른 await보다 먼저 불러야 한다)
  async function ensureWritable(h) {
    try { if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true; } catch (e) { /* 아래에서 묻는다 */ }
    try { return (await h.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch (e) { return false; }
  }

  const split = relPath => String(relPath || '').split(/[\\/]+/).filter(Boolean);

  async function dirOf(rootHandle, relPath) {
    let d = rootHandle;
    for (const p of split(relPath)) d = await d.getDirectoryHandle(p);
    return d;
  }

  // 폴더 안 파일 이름(하위 폴더 제외). 폴더가 없으면 빈 배열.
  async function listFiles(rootHandle, relPath) {
    let d;
    try { d = await dirOf(rootHandle, relPath); } catch (e) { return []; }
    const out = [];
    for await (const [name, h] of d.entries()) if (h.kind === 'file') out.push(name);
    return out.sort();
  }

  // 하위 폴더 이름
  async function listDirs(rootHandle, relPath) {
    let d;
    try { d = await dirOf(rootHandle, relPath); } catch (e) { return []; }
    const out = [];
    for await (const [name, h] of d.entries()) if (h.kind === 'directory') out.push(name);
    return out.sort();
  }

  // 파일이나 폴더가 있는지
  async function exists(rootHandle, relPath) {
    const parts = split(relPath);
    if (!parts.length) return true;
    let d;
    try { d = await dirOf(rootHandle, parts.slice(0, -1).join('/')); } catch (e) { return false; }
    const last = parts[parts.length - 1];
    try { await d.getFileHandle(last); return true; } catch (e) { /* 폴더일 수 있다 */ }
    try { await d.getDirectoryHandle(last); return true; } catch (e) { return false; }
  }

  // 폴더를 (없으면 만들어) 돌려준다
  async function ensureDir(rootHandle, relPath) {
    let d = rootHandle;
    for (const p of split(relPath)) d = await d.getDirectoryHandle(p, { create: true });
    return d;
  }

  // 파일 쓰기. 같은 이름이 있고 overwrite가 아니면 code 'EXISTS' 오류. 폴더는 미리 있어야 한다(ensureDir).
  // createWritable은 임시 파일에 쓰고 close 때 바꿔 넣는다. 엑셀에서 열려 있으면 close가 실패한다.
  async function writeFile(rootHandle, relPath, bytes, opts) {
    const parts = split(relPath);
    const d = await dirOf(rootHandle, parts.slice(0, -1).join('/'));
    const name = parts[parts.length - 1];
    let had = true;
    try { await d.getFileHandle(name); } catch (e) { had = false; }
    if (had && !(opts && opts.overwrite)) { const e = new Error('같은 이름의 파일이 있습니다: ' + name); e.code = 'EXISTS'; throw e; }
    const fh = await d.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    try { await w.write(bytes); await w.close(); }
    catch (e) {
      try { await w.abort(); } catch (e2) { /* 이미 닫힘 */ }
      const err = new Error('파일을 쓰지 못했습니다(엑셀에서 열려 있으면 닫고 다시 해 주세요): ' + name + ' — ' + e.message);
      err.cause = e; throw err;
    }
  }

  async function removeFile(rootHandle, relPath) {
    const parts = split(relPath);
    const d = await dirOf(rootHandle, parts.slice(0, -1).join('/'));
    await d.removeEntry(parts[parts.length - 1]);
  }

  async function readFile(rootHandle, relPath) {
    const parts = split(relPath);
    const d = await dirOf(rootHandle, parts.slice(0, -1).join('/'));
    const fh = await d.getFileHandle(parts[parts.length - 1]);
    return (await fh.getFile()).arrayBuffer();
  }

  return { supported, connect, restore, requestPermission, ensureWritable, listFiles, listDirs, readFile, exists, ensureDir, writeFile, removeFile, split };
});
