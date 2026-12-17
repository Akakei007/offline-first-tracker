const DB_NAME = 'offline-tracker-db';
const DB_VERSION = 1;

export function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'opId', autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function runStore(storeName, mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    let request;
    try {
      request = action(store);
      if (request) request.onsuccess = () => { result = request.result; };
    } catch (error) {
      db.close();
      reject(error);
      return;
    }
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onerror = () => { db.close(); reject(tx.error || (request && request.error)); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Транзакция IndexedDB отменена')); };
  });
}

export const getAllTasks = () =>
  runStore('tasks', 'readonly', (store) => store.getAll());

export const putTask = (task) =>
  runStore('tasks', 'readwrite', (store) => store.put(task));

export const deleteTaskLocal = (id) =>
  runStore('tasks', 'readwrite', (store) => store.delete(id));

export const enqueueOp = (op) =>
  runStore('outbox', 'readwrite', (store) => store.add(op));

export const getOutbox = () =>
  runStore('outbox', 'readonly', (store) => store.getAll());

export const removeOp = (opId) =>
  runStore('outbox', 'readwrite', (store) => store.delete(opId));

export const updateOp = (op) =>
  runStore('outbox', 'readwrite', (store) => store.put(op));

export async function replaceAllSyncedTasks(serverTasks) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['tasks', 'outbox'], 'readwrite');
    const tasksStore = tx.objectStore('tasks');
    const outboxStore = tx.objectStore('outbox');
    const pendingIds = new Set();

    const queueRequest = outboxStore.getAll();
    queueRequest.onsuccess = () => {
      for (const op of queueRequest.result) pendingIds.add(op.taskId);
      const localRequest = tasksStore.getAll();
      localRequest.onsuccess = () => {
        const localTasks = localRequest.result;
        const serverIds = new Set(serverTasks.map((task) => task.id));
        for (const local of localTasks) {
          if (!pendingIds.has(local.id) && !serverIds.has(local.id)) tasksStore.delete(local.id);
        }
        for (const task of serverTasks) {
          if (!pendingIds.has(task.id)) tasksStore.put({ ...task, syncStatus: 'synced' });
        }
      };
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Транзакция отменена')); };
  });
}

export async function markTaskSyncedIfNoPending(taskId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['tasks', 'outbox'], 'readwrite');
    const tasks = tx.objectStore('tasks');
    const outbox = tx.objectStore('outbox');
    const queueReq = outbox.getAll();
    queueReq.onsuccess = () => {
      const hasNewer = queueReq.result.some((op) => op.taskId === taskId);
      if (!hasNewer) {
        const taskReq = tasks.get(taskId);
        taskReq.onsuccess = () => {
          if (taskReq.result) tasks.put({ ...taskReq.result, syncStatus: 'synced' });
        };
      }
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Транзакция отменена')); };
  });
}