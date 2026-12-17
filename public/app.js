import {
  getAllTasks, putTask, deleteTaskLocal, enqueueOp, getOutbox,
  replaceAllSyncedTasks
} from './db.js';
import { syncOutbox, startAutoSync } from './sync.js';

const taskList = document.querySelector('#task-list');
const taskForm = document.querySelector('#task-form');
const titleInput = document.querySelector('#task-title');
const priorityInput = document.querySelector('#task-priority');
const networkStatus = document.querySelector('#network-status');
const queueCount = document.querySelector('#queue-count');
const syncButton = document.querySelector('#sync-button');
const taskSummary = document.querySelector('#task-summary');
const syncLog = document.querySelector('#sync-log');

function addLog(message) {
  const item = document.createElement('li');
  const time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  item.textContent = `${time} — ${message}`;
  if (syncLog.firstElementChild?.textContent === 'Приложение запускается…') syncLog.innerHTML = '';
  syncLog.prepend(item);
  while (syncLog.children.length > 30) syncLog.lastElementChild.remove();
}
window.addEventListener('sync-log', (event) => addLog(event.detail));

function updateNetworkStatus() {
  const online = navigator.onLine;
  networkStatus.textContent = online ? 'Онлайн' : 'Офлайн';
  networkStatus.classList.toggle('online', online);
  networkStatus.classList.toggle('offline', !online);
}
window.addEventListener('online', updateNetworkStatus);
window.addEventListener('offline', () => {
  updateNetworkStatus();
  addLog('Офлайн: изменения будут сохранены на устройстве.');
});
updateNetworkStatus();

async function updateQueueCount() {
  queueCount.textContent = (await getOutbox()).length;
}

function renderTasks(tasks) {
  taskList.innerHTML = '';
  if (!tasks.length) {
    taskList.innerHTML = '<div class="empty-state">Пока нет задач. Добавьте первую задачу выше.</div>';
    taskSummary.textContent = '0 задач';
    return;
  }
  tasks.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  for (const task of tasks) {
    const article = document.createElement('article');
    article.className = `task-item${task.done ? ' done' : ''}`;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'task-check';
    checkbox.checked = Boolean(task.done);
    checkbox.setAttribute('aria-label', `Выполнено: ${task.title}`);
    checkbox.addEventListener('change', () => toggleTask(task.id));

    const main = document.createElement('div');
    main.className = 'task-main';
    const title = document.createElement('span');
    title.className = 'task-title';
    title.textContent = task.title;
    const meta = document.createElement('div');
    meta.className = 'task-meta';

    const priority = document.createElement('span');
    priority.className = `priority ${task.priority || 'normal'}`;
    priority.textContent = ({ high: 'Высокий', normal: 'Обычный', low: 'Низкий' })[task.priority] || 'Обычный';

    const sync = document.createElement('span');
    const isPending = task.syncStatus === 'pending';
    sync.className = `sync-badge ${isPending ? 'pending' : 'synced'}`;
    sync.textContent = isPending ? 'Ожидает отправки' : 'Синхронизировано';

    meta.append(priority, sync);
    main.append(title, meta);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'delete-button';
    remove.textContent = 'Удалить';
    remove.setAttribute('aria-label', `Удалить задачу ${task.title}`);
    remove.addEventListener('click', () => removeTask(task.id));

    article.append(checkbox, main, remove);
    taskList.append(article);
  }
  const done = tasks.filter((task) => task.done).length;
  taskSummary.textContent = `${tasks.length} задач · выполнено ${done}`;
}

async function refreshUI() {
  renderTasks(await getAllTasks());
  await updateQueueCount();
}

async function refreshFromServer() {
  if (!navigator.onLine) return;
  try {
    const response = await fetch('/api/tasks');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const serverTasks = await response.json();
    await replaceAllSyncedTasks(serverTasks);
    await refreshUI();
    addLog(`Получен список с сервера: ${serverTasks.length} записей.`);
  } catch (error) {
    addLog('Не удалось получить список с сервера. Оставляем локальные данные.');
  }
}

taskForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const title = titleInput.value.trim();
  if (!title) return;

  const task = {
    id: crypto.randomUUID(),
    title,
    priority: priorityInput.value,
    done: false,
    updatedAt: new Date().toISOString(),
    syncStatus: 'pending'
  };
  await putTask(task);
  await enqueueOp({
    type: 'CREATE',
    taskId: task.id,
    payload: { ...task },
    createdAt: Date.now(),
    retries: 0
  });
  titleInput.value = '';
  await refreshUI();
  addLog(`${navigator.onLine ? 'Задача добавлена' : 'Офлайн: задача добавлена'} в очередь CREATE.`);
  if (navigator.onLine) await syncOutbox(refreshUI);
});

async function toggleTask(id) {
  const task = (await getAllTasks()).find((item) => item.id === id);
  if (!task) return;
  const updated = { ...task, done: !task.done, updatedAt: new Date().toISOString(), syncStatus: 'pending' };
  await putTask(updated);
  await enqueueOp({
    type: 'UPDATE', taskId: id,
    payload: { title: updated.title, done: updated.done, priority: updated.priority, updatedAt: updated.updatedAt },
    createdAt: Date.now(), retries: 0
  });
  await refreshUI();
  addLog(`${navigator.onLine ? 'Изменение' : 'Офлайн: изменение'} добавлено в очередь UPDATE.`);
  if (navigator.onLine) await syncOutbox(refreshUI);
}

async function removeTask(id) {
  await deleteTaskLocal(id);
  await enqueueOp({ type: 'DELETE', taskId: id, payload: null, createdAt: Date.now(), retries: 0 });
  await refreshUI();
  addLog(`${navigator.onLine ? 'Удаление' : 'Офлайн: удаление'} добавлено в очередь DELETE.`);
  if (navigator.onLine) await syncOutbox(refreshUI);
}

syncButton.addEventListener('click', async () => {
  syncButton.disabled = true;
  addLog('Запрошена ручная синхронизация.');
  await syncOutbox(refreshUI);
  await refreshUI();
  syncButton.disabled = false;
});

document.querySelector('#clear-log').addEventListener('click', () => {
  syncLog.innerHTML = '';
  addLog('Журнал очищен.');
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      addLog(`Service Worker зарегистрирован: ${registration.scope}`);
    } catch (error) {
      addLog('Ошибка регистрации Service Worker.');
      console.error(error);
    }
  });
}

async function init() {
  await refreshUI(); // Local-first: сначала IndexedDB.
  addLog('Локальные данные загружены из IndexedDB.');
  startAutoSync(refreshUI);
  if (navigator.onLine) {
    await syncOutbox(refreshUI);
    await refreshFromServer();
  }
}
init().catch((error) => {
  console.error(error);
  addLog('Ошибка доступа к IndexedDB. Проверьте поддержку браузера.');
});