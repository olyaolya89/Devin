(() => {
  const legacyRecords = 'nr:live';
  const legacyUpdatedAt = 'nr:liveAt';
  const metadata = 'updatedAt'; // YouTube channel IDs use the UC prefix.
  let connection;

  function readLegacy() {
    let records = [], updatedAt = null;
    try {
      const saved = JSON.parse(localStorage.getItem(legacyRecords) || '[]');
      if (Array.isArray(saved)) records = saved.filter(record => typeof record?.id === 'string' && record.id);
      updatedAt = localStorage.getItem(legacyUpdatedAt);
    } catch {}
    return { records, updatedAt };
  }

  function transact(db, mode, action) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('channels', mode);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      try { action(transaction.objectStore('channels')); }
      catch (error) {
        transaction.abort();
        reject(error);
      }
    });
  }

  async function connect() {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('niche-radar-live', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('channels');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.onversionchange = () => { db.close(); connection = null; };
    db.onclose = () => { connection = null; };
    try {
      await transact(db, 'readwrite', store => {
        const request = store.get(metadata);
        request.onsuccess = () => {
          if (request.result) return;
          const { records, updatedAt } = readLegacy();
          for (const record of records) store.put(record, record.id);
          store.put({ updatedAt }, metadata);
        };
      });
    } catch (error) {
      db.close();
      throw error;
    }
    // Keep the legacy copy until the IndexedDB transaction has committed.
    try {
      localStorage.removeItem(legacyRecords);
      localStorage.removeItem(legacyUpdatedAt);
    } catch {}
    return db;
  }

  function ready() {
    return connection ??= connect().catch(error => {
      connection = null;
      throw error;
    });
  }

  async function load() {
    let records, info;
    await transact(await ready(), 'readonly', store => {
      records = store.getAll();
      info = store.get(metadata);
    });
    return { records: records.result.filter(record => record.id), updatedAt: info.result?.updatedAt };
  }

  async function save(channels, patches, updatedAt) {
    if (!channels.length && !patches.length && !updatedAt) return;
    await transact(await ready(), 'readwrite', store => {
      for (const channel of channels) store.put(channel, channel.id);
      // Combine patches for the same channel before reading its current record.
      const updates = new Map();
      for (const patch of patches) updates.set(patch.id, { ...updates.get(patch.id), ...patch });
      for (const [id, patch] of updates) {
        const request = store.get(id);
        request.onsuccess = () => store.put({ ...request.result, ...patch }, id);
      }
      if (updatedAt) store.put({ updatedAt }, metadata);
    });
  }

  async function clear() {
    await transact(await ready(), 'readwrite', store => {
      store.clear();
      store.put({ updatedAt: null }, metadata);
    });
  }

  window.NR_LIVE_STORAGE = { ready, readLegacy, load, save, clear };
})();
