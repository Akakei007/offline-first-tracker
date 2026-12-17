import {
  getOutbox, removeOp, updateOp, putTask, deleteTaskLocal,
  markTaskSyncedIfNoPending
} from './db.js';

let isSyncing = false;

function log(message) {
  window.dispatchEvent(new CustomEvent('sync-log', { detail: message }));
}

async function sendOperationToServer(op) {
  const options = { headers: { 'Content-Type': 'application/json' } };
  if (op.type === 'CREATE') {
    options.method = 'POST';
    options.body = JSON.stringify(op.payload);
    return fetch('/api/tasks', options);
  }
  if (op.type === 'UPDATE') {
    options.method = 'PATCH';
    options.body = JSON.stringify(op.payload);
    return fetch(`/api/tasks/${encodeURIComponent(op.taskId)}`, options);
  }
  if (op.type === 'DELETE') {
    options.method = 'DELETE';
    return fetch(`/api/tasks/${encodeURIComponent(op.taskId)}`, options);
  }
  throw new Error(`Неизвестный тип операции: ${op.type}`);
}

export async function syncOutbox(onProgress) {
  if (isSyncing || !navigator.onLine) return { skipped: true, sent: 0, errors: 0 };
  isSyncing = true;
  let sent = 0;
  let errors = 0;
  try {
    const queue = (await getOutbox()).sort((a, b) => a.opId - b.opId);
    for (const op of queue) {
      if (!navigator.onLine) break;
      let response;
      try {
        response = await sendOperationToServer(op);
      } catch (error) {
        op.retries = (op.retries || 0) + 1;
        op.lastAttemptAt = new Date().toISOString();
        await updateOp(op);
        errors += 1;
        log(`Ошибка сети: ${op.type} для задачи ${op.taskId}. Операция оставлена в очереди.`);
        break;
      }

      if (response.status >= 500) {
        op.retries = (op.retries || 0) + 1;
        op.lastAttemptAt = new Date().toISOString();
        await updateOp(op);
        errors += 1;
        log(`Сервер вернул ${response.status}: ${op.type} оставлена в очереди.`);
        break;
      }

      if (!response.ok) {
        // Логическая ошибка: не блокируем навсегда всю очередь.
        // 404 для DELETE считается успешным идемпотентным результатом.
        if (!(op.type === 'DELETE' && response.status === 404)) {
          op.retries = (op.retries || 0) + 1;
          op.lastAttemptAt = new Date().toISOString();
          await updateOp(op);
          errors += 1;
          log(`Логическая ошибка ${response.status}: ${op.type} для ${op.taskId} оставлена в очереди.`);
          break;
        }
      }

      await removeOp(op.opId);
      if (op.type === 'DELETE') {
        await deleteTaskLocal(op.taskId);
      } else {
        await markTaskSyncedIfNoPending(op.taskId);
      }
      sent += 1;
      if (onProgress) await onProgress();
    }
    if (sent || errors) log(`Синхронизация завершена: отправлено ${sent}, ошибок ${errors}.`);
    return { sent, errors };
  } finally {
    isSyncing = false;
  }
}

export function startAutoSync(onProgress) {
  window.addEventListener('online', async () => {
    log('Сеть восстановлена: запускаем синхронизацию.');
    await syncOutbox(onProgress);
  });
}