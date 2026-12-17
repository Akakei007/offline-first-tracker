# Практическая работа №4.7 — TaskFlow Offline-first Tracker

Репозиторий: https://github.com/Akakei007/offline-first-tracker

Offline-first трекер задач на Express, IndexedDB и Outbox.

## Запуск

Требуется Node.js 18+.

```bash
npm install
npm run dev
```

Откройте http://localhost:3000. Service Worker работает на `localhost`; не открывайте HTML через `file://`.

## Что реализовано

- REST API `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/:id`, `DELETE /api/tasks/:id`.
- Хранение серверных задач в `data/tasks.json`.
- Идемпотентный POST по клиентскому `id`: повторная отправка возвращает существующую задачу с `200`, новая запись — `201`.
- IndexedDB `offline-tracker-db` с Object Store `tasks` и `outbox`.
- Local-first интерфейс: сначала отображаются локальные записи, действия не зависят от сети.
- Операции CREATE / UPDATE / DELETE попадают в Outbox и сохраняются после перезагрузки.
- FIFO-синхронизация, блокировка `isSyncing`, обработка сетевых ошибок и повторов.
- Статусы задач, счётчик очереди, индикатор сети и журнал событий.
- Service Worker кэширует App Shell; `/api/*` не кэшируются Service Worker-ом.

## Проверка

1. Запустите сервер и откройте приложение.
2. Создайте несколько задач онлайн — они должны получить статус «Синхронизировано».
3. В DevTools → Network включите Offline.
4. Создайте две задачи, измените статус одной и удалите одну существующую задачу.
5. Проверьте счётчик очереди и Application → IndexedDB → `offline-tracker-db` → `outbox`.
6. Нажмите F5 в режиме Offline: интерфейс и локальные задачи должны сохраниться.
7. Снимите Offline. Синхронизация запустится автоматически, очередь должна опустеть.
8. Проверьте `data/tasks.json`.

## Проверка идемпотентности

В консоли браузера на `http://localhost:3000` выполните:

```js
const sameTask = {
  id: 'demo-idempotency-001',
  title: 'Проверка идемпотентности',
  priority: 'normal',
  done: false,
  updatedAt: new Date().toISOString()
};

await fetch('/api/tasks', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(sameTask)
});

await fetch('/api/tasks', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(sameTask)
});
```

Первый запрос вернёт `201`, второй — `200`. В `data/tasks.json` останется одна запись с этим `id`.

## Структура

```text
offline-first-tracker/
├── server.js
├── package.json
├── data/
│   └── tasks.json
├── public/
│   ├── index.html
│   ├── styles.css
│   ├── sw.js
│   ├── db.js
│   ├── sync.js
│   └── app.js
```
