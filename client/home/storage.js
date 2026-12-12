const protect = byId('protect'), saved = byId('saveStatus');
function showProtection(active) {
  saved.textContent = active ? 'このブラウザで保存データの保護が有効です' : '保存先はこのブラウザです';
  protect.hidden = active || !navigator.storage?.persist;
}
async function storage() {
  try {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('hibiki-save-check',1);
      req.onupgradeneeded = () => req.result.createObjectStore('status');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('status','readwrite');
        tx.oncomplete = resolve;
        tx.onabort = reject;
        tx.objectStore('status').put(1,'test');
      });
    } finally { db.close(); }
  } catch {
    byId('notice').textContent = saved.textContent = '保存先に書き込めません。空き容量とブラウザの設定を確認してください。';
    return;
  }
  let active = false;
  try { active = await navigator.storage?.persisted?.(); } catch {}
  showProtection(!!active);
}
protect.onclick = async () => {
  try { if (await navigator.storage.persist()) return showProtection(true); } catch {}
  saved.textContent = '通常保存は使えます。保護は許可されなかったため、Backupもご利用ください。';
};
