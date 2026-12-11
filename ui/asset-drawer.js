"use strict";

const api = window.assetDrawer;
const { t, localizeDocument, initialLanguage } = window.i18n;
const search = document.getElementById("search");
const results = document.getElementById("results");
const list = document.getElementById("assets");
const empty = document.getElementById("empty");
const more = document.getElementById("more");
const feedback = document.getElementById("feedback");
const status = document.getElementById("status");
const relink = document.getElementById("relink");

let batches = 1;
let request = 0;
let searchTimer;
let rendered;
let dragging = false;
let refreshAfterDrag = false;
let missingId;
let hovered;

function showFeedback(text, id) {
  missingId = id;
  status.textContent = text;
  relink.hidden = id === undefined;
  feedback.hidden = !text;
}

function stopPreview() {
  const previous = hovered;
  hovered = undefined;
  if (!previous) return;
  clearTimeout(previous.timer);
  previous.release?.();
}

function assetCard(item) {
  const { id, name, mtime, tags } = item;
  const row = document.createElement("li");
  row.className = "asset";
  row.draggable = true;
  row.dataset.id = id;
  row.dataset.mtime = mtime;
  row.title = name;
  const thumbnail = document.createElement("span");
  thumbnail.className = "thumbnail";
  thumbnail.setAttribute("aria-hidden", "true");
  showCover(thumbnail, item);
  row.addEventListener("pointerenter", event => {
    if (event.pointerType !== "mouse" || event.buttons || dragging || searchTimer || document.hidden) return;
    stopPreview();
    const current = { row };
    hovered = current;
    current.timer = setTimeout(() => {
      if (hovered !== current || !row.isConnected || document.hidden) return;
      current.release = playHoverPreview(thumbnail, item);
    }, 140);
  });
  row.addEventListener("pointerleave", () => {
    if (hovered?.row === row) stopPreview();
  });
  const copy = document.createElement("span");
  copy.className = "asset-copy";
  const title = document.createElement("strong");
  title.textContent = name;
  copy.append(title);
  if (tags?.length) {
    const label = document.createElement("small");
    label.textContent = tags.join(" · ");
    copy.append(label);
  }
  row.append(thumbnail, copy);
  return row;
}

function updateLabels() {
  const filtering = !!search.value.trim();
  document.getElementById("results-title").textContent = t(filtering ? "drawerMatches" : "drawerRecent");
  empty.textContent = t(filtering ? "emptySearch" : "drawerEmpty");
}

async function refresh() {
  if (dragging) { refreshAfterDrag = true; return; }
  const current = ++request;
  try {
    const { items, pages } = await api.list(search.value, batches);
    if (current !== request) return;
    if (dragging) { refreshAfterDrag = true; return; }
    const snapshot = JSON.stringify(items);
    if (snapshot !== rendered) {
      stopPreview();
      rendered = snapshot;
      list.replaceChildren(...items.map(assetCard));
    }
    more.hidden = batches >= pages;
    empty.hidden = items.length > 0;
  } catch (error) {
    if (current === request && !dragging) showFeedback(error.message);
  }
}

list.addEventListener("dragstart", async event => {
  event.preventDefault();
  const row = event.target.closest(".asset");
  if (!row || dragging || searchTimer || !event.isTrusted) return;
  const id = Number(row.dataset.id);
  dragging = true;
  stopPreview();
  showFeedback("");
  try {
    if (!await api.startDrag(id)) showFeedback(t("drawerFileMissing", { name: row.title }), id);
  } catch (error) {
    showFeedback(error.message);
  } finally {
    dragging = false;
    if (refreshAfterDrag) { refreshAfterDrag = false; refresh(); }
  }
});

search.addEventListener("input", () => {
  stopPreview();
  clearTimeout(searchTimer);
  request++;
  batches = 1;
  results.scrollTop = 0;
  showFeedback("");
  updateLabels();
  searchTimer = setTimeout(() => { searchTimer = undefined; refresh(); }, 110);
});
more.addEventListener("click", () => { batches++; refresh(); });
relink.addEventListener("click", async () => {
  if (missingId === undefined) return;
  try { await api.relink(missingId); }
  catch (error) { showFeedback(error.message, missingId); }
});

const hide = () => api.hide().catch(error => showFeedback(error.message));
document.getElementById("close").addEventListener("click", hide);
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !event.isComposing) { event.preventDefault(); hide(); }
});
document.addEventListener("visibilitychange", () => { if (document.hidden) stopPreview(); });
api.onShown(() => {
  clearTimeout(searchTimer);
  searchTimer = undefined;
  showFeedback("");
  search.focus({ preventScroll: true });
  search.select();
  refresh();
});
api.onChange(refresh);
api.onCoverChange?.(cover => {
  const row = list.querySelector('.asset[data-id="' + cover.id + '"]');
  if (row?.dataset.mtime === String(cover.mtime)) showCover(row.querySelector(".thumbnail"), cover);
});
api.onLanguage(language => { localizeDocument(language); updateLabels(); });
localizeDocument(initialLanguage());
updateLabels();
