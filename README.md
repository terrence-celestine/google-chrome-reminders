# google-chrome-reminders

A Chrome extension (Manifest V3) that reminds you to do specific tasks at a
specific date/time — notifying you 10 minutes before, and again when it's
due. Tasks can optionally repeat daily. Tasks are stored in
`chrome.storage.sync`, so they follow you across signed-in Chrome installs.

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
  alarms against storage on install/startup.
- `offscreen.html`/`offscreen.js` — plays the alert sound (`sounds/alert.mp3`)
  from an offscreen document, since service workers can't use `Audio()`.
- `popup/` — the add/edit/delete UI. It only ever reads/writes
  `chrome.storage.sync`; `background.js` is solely responsible for scheduling.

## Manual test checklist

1. Add a task due ~11 minutes from now.
2. On `chrome://extensions`, click "Inspect views: service worker" for this
   extension and run `chrome.alarms.getAll()` in the console to confirm
   `warn:<id>` and `due:<id>` alarms were created.
3. Wait ~1 minute: a "Due in 10 minutes" notification + sound should fire.
4. Wait until due time: a "Due now" notification + sound should fire.
5. Add a "repeat daily" task due ~2 minutes out; after it fires, confirm
   (via the popup or `chrome.storage.sync.get('tasks', console.log)` in the
   service worker console) that its due time rolled forward by 24h.
6. Delete a task and confirm its alarms are cleared (`chrome.alarms.getAll()`).
7. If signed into Chrome sync, check the task shows up on another
   signed-in device/profile.
