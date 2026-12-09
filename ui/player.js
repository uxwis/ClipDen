"use strict";

const api = window.preview;
const { t, localizeDocument, initialLanguage } = window.i18n;
localizeDocument(initialLanguage());
api.onLanguage?.(localizeDocument);
const player = document.getElementById("player");
const error = document.getElementById("player-error");
let item;
let release;

function stop() {
  release?.();
  release = null;
  item = null;
}

function close() {
  stop();
  api.close().catch(() => {});
}

api.onItem(current => {
  stop();
  item = current;
  player.style.removeProperty("--video-ratio");
  error.hidden = true;
  document.getElementById("error-message").textContent = t("playbackFailed");
  player.focus();
  release = useMedia(player, item, false, () => { error.hidden = false; });
});
api.onClose(stop);
document.getElementById("close-player").addEventListener("click", close);
document.getElementById("external-player").addEventListener("click", async () => {
  if (!item) return;
  try { await api.play(item.id); }
  catch (failure) { document.getElementById("error-message").textContent = failure.message; }
});
document.addEventListener("keydown", event => {
  if (event.code === "Space" || event.key === "Escape") {
    event.preventDefault();
    if (!event.repeat) close();
  }
}, true);
player.addEventListener("resize", () => {
  if (player.videoWidth && player.videoHeight) player.style.setProperty("--video-ratio", player.videoWidth / player.videoHeight);
});
document.addEventListener("visibilitychange", () => { if (document.hidden) player.pause(); });
