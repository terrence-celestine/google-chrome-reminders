// Offscreen document: the only context that can play audio when the popup
// isn't open, since the background service worker has no DOM/Audio() access.

chrome.runtime.onMessage.addListener((message) => {
  if (message.type !== 'PLAY_ALERT') return;
  const audio = new Audio('sounds/alert.mp3');
  audio.play().catch((err) => console.error('Failed to play alert sound', err));
});
