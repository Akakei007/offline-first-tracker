const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'tasks.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

async function readTasks() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const tasks = JSON.parse(raw);
    return Array.isArray(tasks) ? tasks : [];
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function writeTasks(tasks) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempFile = `${DATA_FILE}.tmp`;
  await fs.writeFile(tempFile, JSON.stringify(tasks, null, 2), 'utf8');
  await fs.rename(tempFile, DATA_FILE);
}

app.get('/api/tasks', async (req, res, next) => {
  try {
    res.json(await readTasks());
  } catch (error) {
    next(error);
  }
});

app.post('/api/tasks', async (req, res, next) => {
  try {
    const { id, title, priority = 'normal', done = false, updatedAt } = req.body || {};
    if (!id || typeof id !== 'string' || !title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Поля id и title обязательны.' });
    }

    const tasks = await readTasks();
    const existing = tasks.find((task) => task.id === id);
    if (existing) return res.status(200).json(existing);

    const task = {
      id,
      title: title.trim(),
      priority: ['low', 'normal', 'high'].includes(priority) ? priority : 'normal',
      done: Boolean(done),
      updatedAt: updatedAt || new Date().toISOString()
    };
    tasks.push(task);
    await writeTasks(tasks);
    return res.status(201).json(task);
  } catch (error) {
    next(error);
  }
});

app.patch('/api/tasks/:id', async (req, res, next) => {
  try {
    const tasks = await readTasks();
    const index = tasks.findIndex((task) => task.id === req.params.id);
    if (index === -1) return res.status(404).json({ error: 'Задача не найдена.' });

    const allowed = ['title', 'done', 'priority', 'updatedAt'];
    const patch = {};
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(req.body || {}, key)) patch[key] = req.body[key];
    }
    if (typeof patch.title === 'string') patch.title = patch.title.trim();
    if (patch.priority && !['low', 'normal', 'high'].includes(patch.priority)) {
      return res.status(400).json({ error: 'Некорректный приоритет.' });
    }
    tasks[index] = { ...tasks[index], ...patch, updatedAt: patch.updatedAt || new Date().toISOString() };
    await writeTasks(tasks);
    res.json(tasks[index]);
  } catch (error) {
    next(error);
  }
});

app.delete('/api/tasks/:id', async (req, res, next) => {
  try {
    const tasks = await readTasks();
    const filtered = tasks.filter((task) => task.id !== req.params.id);
    if (filtered.length !== tasks.length) await writeTasks(filtered);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: 'Внутренняя ошибка сервера.' });
});

app.listen(PORT, () => {
  console.log(`Offline-first Tracker: http://localhost:${PORT}`);
});