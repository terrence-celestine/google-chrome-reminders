# google-chrome-reminders

A Chrome extension (Manifest V3) that reminds you to do specific tasks at a
specific date/time — notifying you 10 minutes before, and again when it's
due. Tasks can optionally repeat daily, and can be edited or deleted at any
time. Tasks are stored in `chrome.storage.sync`, so they follow you across
signed-in Chrome installs.

## Load it

1. Open `chrome://extensions`.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select this repo's root folder.
4. Click the toolbar icon to open the popup and add a task.

## How it works

- `manifest.json` — Manifest V3 config (permissions: alarms, notifications,
  storage, offscreen).
- `background.js` — service worker; schedules `chrome.alarms` for each task
  (10-min warning + due time), fires `chrome.notifications`, and reconciles
  alarms against storage on install/startup. Reconciliation also handles
  tasks that came due while Chrome was closed: missed by under an hour, it
  still fires; missed by more, it's silently marked done with no
  notification. Repeating daily tasks roll their due date forward by whole
  days instead of firing a burst of stale catch-up notifications.
- `offscreen.html`/`offscreen.js` — plays the alert sound (`sounds/alert.mp3`)
  from an offscreen document, since service workers can't use `Audio()`.
- `popup/` — the add/edit/delete UI. Click a task in the list to edit it (the
  form repopulates and the submit button becomes "Save"); a "Send test
  notification" button fires a notification + sound immediately, without
  waiting on a real alarm. Saves are blocked with an inline error if the task
  list would exceed `chrome.storage.sync`'s ~8KB per-item quota. The popup
  only ever reads/writes `chrome.storage.sync`; `background.js` is solely
  responsible for scheduling.

## Manual test checklist

1. Click "Send test notification" in the popup to quickly confirm the
   notification + sound pipeline works, without waiting on a real alarm.
2. Add a task due ~11 minutes from now.
3. On `chrome://extensions`, click "Inspect views: service worker" for this
   extension and run `chrome.alarms.getAll()` in the console to confirm
   `warn:<id>` and `due:<id>` alarms were created.
4. Wait ~1 minute: a "Due in 10 minutes" notification + sound should fire.
5. Wait until due time: a "Due now" notification + sound should fire.
6. Click a task in the list to edit it — confirm the form repopulates with
   its title/due/repeat, the button reads "Save", and saving updates the
   task (and reschedules its alarms) instead of adding a new one.
7. Add a "repeat daily" task due ~2 minutes out; after it fires, confirm
   (via the popup or `chrome.storage.sync.get('tasks', console.log)` in the
   service worker console) that its due time rolled forward by 24h.
8. Delete a task and confirm its alarms are cleared (`chrome.alarms.getAll()`).
9. Add a task due a few minutes in the past, then reload the extension
   (`chrome://extensions` → reload) to trigger reconciliation: if it was
   "due" under an hour ago it should still fire; further in the past, it
   should be silently marked done with no notification.
10. If signed into Chrome sync, check the task shows up on another
    signed-in device/profile.
