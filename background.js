// Background service worker: owns all chrome.alarms scheduling and notifications.
// chrome.storage.sync (key "tasks") is the single source of truth; the popup only
// ever reads/writes storage, never touches chrome.alarms directly.

const WARN_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PAST_DUE_GRACE_MS = 60 * 60 * 1000; // fire once if missed by <1hr, else mark done silently

async function getTasks() {
  const { tasks = [] } = await chrome.storage.sync.get('tasks');
  return tasks;
}

async function saveTasks(tasks) {
  await chrome.storage.sync.set({ tasks });
}

function warnAlarmName(id) {
  return `warn:${id}`;
}

function dueAlarmName(id) {
  return `due:${id}`;
}

async function clearAlarmsForTask(id) {
  await chrome.alarms.clear(warnAlarmName(id));
  await chrome.alarms.clear(dueAlarmName(id));
}

// Creates/replaces the warn+due alarms for a task's current dueAt.
// Skips the warn alarm if there's less than 10 minutes left, so a task added
// close to (or past) its due time doesn't fire two notifications back to back.
async function scheduleAlarmsForTask(task) {
  await clearAlarmsForTask(task.id);
  const now = Date.now();
  const warnAt = task.dueAt - WARN_MS;
  if (!task.warnFired && warnAt > now) {
    chrome.alarms.create(warnAlarmName(task.id), { when: warnAt });
  }
  if (!task.dueFired) {
    chrome.alarms.create(dueAlarmName(task.id), { when: Math.max(task.dueAt, now) });
  }
}

async function ensureOffscreenDocument() {
  const has = await chrome.offscreen.hasDocument();
  if (has) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['AUDIO_PLAYBACK'],
    justification: 'Play an alert sound when a reminder is due',
  });
}

async function playAlertSound() {
  try {
    await ensureOffscreenDocument();
    chrome.runtime.sendMessage({ type: 'PLAY_ALERT' });
  } catch (err) {
    console.error('Failed to play alert sound', err);
  }
}

async function notify(task, kind) {
  const title = kind === 'warn' ? 'Due in 10 minutes' : 'Due now';
  chrome.notifications.create(`notif:${kind}:${task.id}:${task.dueAt}`, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message: task.title,
    priority: 2,
  });
  playAlertSound();
}

// Lets the popup trigger a notification + sound on demand, so the user can
// verify the pipeline without waiting on a real alarm.
async function sendTestNotification() {
  chrome.notifications.create(`notif:test:${Date.now()}`, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: 'Test Notification',
    message: 'This is what your reminders will look like.',
    priority: 2,
  });
  playAlertSound();
}

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'TEST_NOTIFICATION') {
    sendTestNotification();
  }
});

// Full rebuild: reads all tasks, clears every alarm, and reschedules from
// scratch. Used on install/startup as a safety net against drift (alarms
// dropped, extension updated, storage edited outside the normal flow).
async function reconcileAllAlarms() {
  const tasks = await getTasks();
  await chrome.alarms.clearAll();
  const now = Date.now();
  let changed = false;

  for (const task of tasks) {
    if (task.dueAt <= now) {
      if (task.repeatDaily) {
        // Roll forward by whole days so we don't fire a burst of stale
        // catch-up notifications after e.g. a laptop being closed for days.
        while (task.dueAt <= now) {
          task.dueAt += DAY_MS;
        }
        task.warnFired = false;
        task.dueFired = false;
        changed = true;
      } else if (!task.dueFired) {
        if (now - task.dueAt < PAST_DUE_GRACE_MS) {
          // Missed recently enough to still be relevant; let scheduleAlarmsForTask
          // fire the due alarm immediately (it clamps to "now").
        } else {
          // Too stale to be useful; suppress without notifying.
          task.dueFired = true;
          task.warnFired = true;
          changed = true;
        }
      }
    }
    await scheduleAlarmsForTask(task);
  }

  if (changed) {
    await saveTasks(tasks);
  }
}

// Incremental path: diff old vs new task lists and only touch alarms for
// tasks that were actually added, removed, or rescheduled. Deliberately
// ignores warnFired/dueFired-only changes (those are our own writes from the
// onAlarm handler) to avoid a reschedule/write feedback loop.
async function syncAlarmsForDiff(oldTasks, newTasks) {
  const oldById = new Map(oldTasks.map((t) => [t.id, t]));
  const newById = new Map(newTasks.map((t) => [t.id, t]));

  for (const [id, oldTask] of oldById) {
    if (!newById.has(id)) {
      await clearAlarmsForTask(id);
    }
  }

  for (const [id, newTask] of newById) {
    const oldTask = oldById.get(id);
    if (!oldTask) {
      await scheduleAlarmsForTask(newTask);
    } else if (
      oldTask.dueAt !== newTask.dueAt ||
      oldTask.repeatDaily !== newTask.repeatDaily
    ) {
      await scheduleAlarmsForTask(newTask);
    }
  }
}

chrome.runtime.onInstalled.addListener(() => {
  reconcileAllAlarms();
});

chrome.runtime.onStartup.addListener(() => {
  reconcileAllAlarms();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'sync' || !changes.tasks) return;
  const oldTasks = changes.tasks.oldValue || [];
  const newTasks = changes.tasks.newValue || [];
  syncAlarmsForDiff(oldTasks, newTasks);
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const [kind, id] = alarm.name.split(':');
  if (kind !== 'warn' && kind !== 'due') return;

  const tasks = await getTasks();
  const task = tasks.find((t) => t.id === id);
  if (!task) return; // task was deleted; stale alarm, nothing to do

  if (kind === 'warn' && !task.warnFired) {
    await notify(task, 'warn');
    task.warnFired = true;
    await saveTasks(tasks);
  } else if (kind === 'due' && !task.dueFired) {
    await notify(task, 'due');
    task.dueFired = true;
    if (task.repeatDaily) {
      task.dueAt += DAY_MS;
      task.warnFired = false;
      task.dueFired = false;
      await scheduleAlarmsForTask(task);
    }
    await saveTasks(tasks);
  }
});
