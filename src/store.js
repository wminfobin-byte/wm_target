(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.store = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // IndexedDB 저장소(브라우저 전용). RAW·현황표·고객관리·신청자관리 워크북은 여기에 넣지 않는다.
  const DB_NAME = 'wmTargetDB';
  const VERSION = 2; // 2: idMap 키를 이름에서 ID로
  // 저장소 이름 → keyPath
  const STORES = {
    posts: 'id',          // 성과 글 파싱 결과와 원문 (id = 시작일_끝일)
    rateCards: 'ym',      // 월별 시간대 평일/주말 정가표
    slots: 'id',          // 'date|hour|kind'
    allocs: 'key',        // slotId + '|' + product
    manualPrices: 'pattern',
    idMap: 'id',
    settings: 'key',      // 'main'
    days: 'date',         // 분배일별 totals, 이전계약, slotLabel
  };

  let db = null;

  // 이름 키 idMap 기록 → ID 키 기록(같은 ID는 order가 앞선 첫 기록, ID 없는 기록은 버림)
  function migrateIdMap(records) {
    const list = (records || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const seen = new Set(), out = [];
    for (const r of list) {
      const id = r && r.id != null ? String(r.id).trim() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(Object.assign({}, r, { id }));
    }
    return out;
  }

  function open() {
    if (db) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = ev => {
        const d = req.result;
        for (const [name, keyPath] of Object.entries(STORES)) {
          if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, { keyPath });
        }
        // 이름 키로 저장된 idMap을 읽어 ID 키 저장소로 다시 쓴다
        const t = req.transaction;
        const old = t.objectStore('idMap');
        if (old.keyPath !== 'id') {
          const g = old.getAll();
          g.onsuccess = () => {
            const recs = migrateIdMap(g.result || []);
            d.deleteObjectStore('idMap');
            const st = d.createObjectStore('idMap', { keyPath: 'id' });
            for (const r of recs) st.put(r);
          };
        }
      };
      req.onsuccess = () => { db = req.result; resolve(); };
      req.onerror = () => reject(req.error);
    });
  }

  function tx(storeName, mode, fn) {
    return open().then(() => new Promise((resolve, reject) => {
      const t = db.transaction(storeName, mode);
      const st = t.objectStore(storeName);
      let result;
      const r = fn(st);
      if (r && 'onsuccess' in r) r.onsuccess = () => { result = r.result; };
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  const get = (storeName, key) => tx(storeName, 'readonly', st => st.get(key));
  const put = (storeName, value) => tx(storeName, 'readwrite', st => st.put(value));
  const all = (storeName) => tx(storeName, 'readonly', st => st.getAll()).then(x => x || []);
  const del = (storeName, key) => tx(storeName, 'readwrite', st => st.delete(key));
  const clear = (storeName) => tx(storeName, 'readwrite', st => st.clear());
  // 여러 건을 한 트랜잭션으로(부킹 슬롯 수천 개)
  const putMany = (storeName, values) => tx(storeName, 'readwrite', st => { for (const v of values) st.put(v); });
  // 저장소를 비우고 다시 채운다(한 트랜잭션)
  const replaceAll = (storeName, values) => tx(storeName, 'readwrite', st => { st.clear(); for (const v of values) st.put(v); });

  return { open, get, put, all, del, clear, putMany, replaceAll, migrateIdMap, STORES, DB_NAME, VERSION };
});
