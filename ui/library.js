"use strict";

const api = window.tagger;
const { t, format, message, localizeDocument, initialLanguage } = window.i18n;
const tagging = window.tagging;
localizeDocument(initialLanguage());
const byId = id => document.getElementById(id);
const workspace = byId("workspace");
const viewSwitch = byId("view-switch");
const search = byId("search");
const tagContent = byId("tag-content");
const tagMosaic = byId("tag-mosaic");
const videoContent = byId("video-content");
const grid = byId("grid");
const pendingTasks = byId("pending-tasks");
const pendingList = byId("pending-list");
const pendingTrack = byId("pending-track");
const details = byId("details");
const detailContent = byId("detail-content");
const dialog = byId("settings-dialog");
const relinkDialog = byId("relink-dialog");
let relinkStatus;
const openRelink = installRelinkDialog({
  api, t, formatBytes, motionEnabled: emptyMotionEnabled,
  onStatus: (id, label) => {
    relinkStatus = label ? { id, label } : undefined;
    const warning = byId("missing-source-status");
    if (warning && state.selected === id) warning.textContent = label || t("missingFileHint");
  },
  onLinked: () => { notify(t("relinked")); run(refresh); },
});
const form = byId("settings-form");
const state = { view: "library", query: "", tag: "", tagVideoQuery: "", returnTag: "", selected: null };
const selectedIds = new Set();
let selectionAnchor;
let removing = false;
let removalToastTimer;
let pendingRevision = 0;
let pendingFrame = 0;
let pendingDrag;
let suppressPendingClick = false;
const pendingStep = 124;
const directory = { query: "", scrollTop: 0 };
const languageSelect = byId("app-language");
const detailSlider = byId("tag-detail");
let savedTagging = tagging.defaults;
let pendingTagging;
let savingTagging = false;
let settings;
let updateState;

function renderUpdate(status = updateState) {
  updateState = status;
  const panel = byId("settings-updates");
  panel.hidden = !status;
  const restarting = status?.phase === "installing";
  const ready = status?.phase === "ready";
  byId("update-notice").hidden = !ready && !restarting;
  if (!status) return;
  const labels = {
    checking: "updateChecking", current: "updateCurrent", downloading: "updateDownloading",
    ready: "updateReady", installing: "updateInstalling", error: "updateError",
  };
  const label = labels[status.phase] ? t(labels[status.phase], status) : "";
  const action = byId("settings-update-action");
  action.textContent = t(ready || restarting ? "updateRestart" : "updateCheck");
  action.disabled = restarting || status.phase === "checking" || status.phase === "downloading";
  byId("settings-update-status").textContent = label;
  byId("update-notice-message").textContent = ready || restarting ? label : "";
  byId("update-notice-restart").disabled = restarting;
}
let refreshVersion = 0;
let refreshing = false;
let loadingMoreVersion = -1;
let videoBatches = 1;
let videoTotal = 0;
let libraryCount = null;
let detailVersion = 0;
let toastTimer;
let searchTimer;
let tagSnapshot;
let mosaicWidth = 0;
let cardLayoutFrame = 0;
let hovered;
let selectedTrigger;
let lastCardClick;
let previewOpen = false;
let clearSavedKey = false;
const visibleItems = new Map();
const cardSizes = new ResizeObserver(scheduleCardLayout);
const coverCandidates = new Set();
let coverTimer;
let hasCoverPriority = false;
const coverVisibility = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.isIntersecting && entry.target.isConnected) coverCandidates.add(entry.target);
    else coverCandidates.delete(entry.target);
  }
  scheduleVisibleCovers();
}, { root: videoContent, rootMargin: "96px 0px" });

function scheduleVisibleCovers() {
  if (coverTimer) return;
  coverTimer = setTimeout(() => {
    coverTimer = undefined;
    const ids = state.view === "library" && !document.hidden
      ? [...coverCandidates].filter(card => card.isConnected).sort((a, b) => a.offsetTop - b.offsetTop)
        .map(card => Number(card.dataset.id))
      : [];
    if (!ids.length && !hasCoverPriority) return;
    hasCoverPriority = ids.length > 0;
    api.prioritizeCovers?.(ids).catch(() => {});
  }, 60);
}

function unobserveCover(card) {
  coverVisibility.unobserve(card);
  if (coverCandidates.delete(card)) scheduleVisibleCovers();
}

function node(name, className, text) {
  const element = document.createElement(name);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function icon(name) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  const use = document.createElementNS(namespace, "use");
  use.setAttribute("href", "#i-" + name);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}

function button(text, className, handler, iconName) {
  const item = node("button", className, text);
  if (iconName) item.prepend(icon(iconName));
  item.type = "button";
  item.addEventListener("click", handler);
  return item;
}

function notify(message) {
  const toast = byId("toast");
  clearTimeout(toastTimer);
  toast.hidden = false;
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3300);
}

function removalNotice({ count, token }) {
  const toast = byId("removal-toast");
  clearTimeout(removalToastTimer);
  const undo = button(t("undo"), "undo-button", event => run(async () => {
    const control = event.currentTarget;
    control.disabled = true;
    const restored = await api.undoRemove(token);
    if (!toast.contains(control)) return;
    clearTimeout(removalToastTimer);
    toast.hidden = true;
    notify(restored ? t("restoredVideos", { n: restored }) : t("undoUnavailable"));
  }));
  const message = node("span", "", t("removedVideos", { n: count }));
  message.setAttribute("role", "status");
  toast.replaceChildren(icon("check"), message, undo);
  toast.hidden = false;
  removalToastTimer = setTimeout(() => { toast.hidden = true; }, 12_000);
}

async function removeSelected() {
  if (removing || !selectedIds.size) return;
  removing = true;
  try {
    const ids = [...selectedIds];
    const result = await api.remove(ids);
    if (!result.count) return;
    for (const id of ids) selectedIds.delete(id);
    if (!selectedIds.size) clearSelection();
    else {
      state.selected = [...selectedIds].at(-1);
      run(loadDetails);
    }
    removalNotice(result);
  } finally {
    removing = false;
  }
}

async function run(action) {
  try { return await action(); }
  catch (error) { notify(error.message); }
}

function feedback(result) {
  if (!result) return;
  const heading = result.added ? t("imported", { n: result.added }) : t("noNewVideos");
  const extra = [dropNotes(result), result.waitingForModel && result.modelStatus?.label].filter(Boolean).join(" · ");
  notify(extra ? heading + " · " + extra : heading);
  if (result.waitingForModel) run(refresh);
}

function formatDuration(value) {
  const seconds = Math.round(value);
  const minutes = Math.floor(seconds / 60);
  return String(minutes) + ":" + String(seconds % 60).padStart(2, "0");
}

function stopPreview() {
  const previous = hovered;
  hovered = null;
  if (!previous) return;
  clearTimeout(previous.timer);
  previous.release?.();
}

function libraryDialogOpen() {
  return dialog.open || relinkDialog.open || byId("folder-import-dialog").open;
}

function startPreview(item, card, surface) {
  stopPreview();
  const current = { item, card };
  hovered = current;
  if (libraryDialogOpen() || previewOpen) return;
  current.timer = setTimeout(() => {
    if (hovered !== current || !card.isConnected || document.hidden || libraryDialogOpen() || previewOpen) return;
    current.release = playHoverPreview(surface, item);
  }, 140);
}

function openPlayer(item) {
  if (!item || previewOpen || libraryDialogOpen()) return;
  stopPreview();
  previewOpen = true;
  run(async () => {
    try {
      if (await api.openPreview(item.id) === false) previewOpen = false;
    }
    catch (error) { previewOpen = false; throw error; }
  });
}

function closePlayer() {
  previewOpen = false;
  run(api.closePreview);
}

function preview(item) {
  const element = node("span", "preview");
  element.append(icon("play"));
  element.dataset.coverId = item.id;
  element.dataset.mtime = item.mtime;
  updatePreview(element, item);
  return element;
}

function updatePreview(element, item) {
  showCover(element, item);
  if (item.duration > 0) {
    const label = element.querySelector("small") || element.appendChild(node("small"));
    label.textContent = formatDuration(item.duration);
  }
}

function waitingForModel(item) {
  return item.state === "queued" && !["ready", "paused"].includes(settings?.modelStatus?.state);
}

function stateLabel(item) {
  if (item.state === "queued" && settings?.taggingPaused) return t("taggingPaused");
  if (waitingForModel(item)) return settings?.modelStatus?.label || t("waitingForSetup");
  return item.state === "done" ? "" : t(item.state);
}

function badge(item) {
  return node("span", "state " + item.state + (waitingForModel(item) ? " waiting-model" : ""), stateLabel(item));
}

function showVideoSelection(element, selected) {
  if (element.classList.contains("selected") === selected) return;
  element.classList.toggle("selected", selected);
  if (selected) element.setAttribute("aria-current", "true");
  else element.removeAttribute("aria-current");
}

function videoButton(item, className) {
  const element = button("", className, event => {
    if (!event.ctrlKey && !event.shiftKey && selectedIds.size === 1 && state.selected === item.id && !details.hidden) return;
    selectVideo(item.id, element, event);
    if (state.selected === null) { clearSelection(); return; }
    detailContent.replaceChildren();
    detailContent.scrollTop = 0;
    run(loadDetails);
  });
  element.title = item.name;
  element.setAttribute("aria-controls", "details");
  element.dataset.id = item.id;
  return element;
}

function card(item) {
  const element = videoButton(item, "card");
  const body = node("span", "card-body");
  const badges = node("span", "card-labels");
  if (item.state !== "done") badges.append(badge(item));
  else for (const tag of (item.analysis?.tags || []).slice(0, 2)) badges.append(node("span", "tag", tag));
  body.append(node("strong", "", item.name), badges);
  const surface = preview(item);
  element.append(surface, body);
  element.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse" && !event.buttons) startPreview(item, element, surface);
  });
  element.addEventListener("pointerleave", () => { if (hovered?.card === element) stopPreview(); });
  return element;
}

function scheduleCardLayout() {
  if (!cardLayoutFrame) cardLayoutFrame = requestAnimationFrame(layoutCards);
}

function layoutCards() {
  cardLayoutFrame = 0;
  const width = grid.clientWidth;
  if (!width) return;

  const gap = 12;
  const minCardWidth = 180;
  const columns = Math.max(1, Math.floor((width + gap) / (minCardWidth + gap)));
  const cardWidth = (width - gap * (columns - 1)) / columns;
  grid.style.setProperty("--card-width", cardWidth + "px");
  const cards = Array.from(grid.children);
  const heights = cards.map(element => element.getBoundingClientRect().height);
  const bottoms = Array(columns).fill(0);
  for (const [index, element] of cards.entries()) {
    const top = Math.min(...bottoms);
    const column = bottoms.indexOf(top);
    element.style.left = column * (cardWidth + gap) + "px";
    element.style.top = top + "px";
    bottoms[column] += heights[index] + gap;
  }
  grid.style.height = Math.max(0, Math.max(...bottoms) - gap) + "px";
  maybeLoadMore();
}

function renderCards(items, append = false) {
  const previous = append ? new Map() : new Map(Array.from(grid.children, element => [Number(element.dataset.id), element]));
  const previousItems = append ? null : new Map(visibleItems);
  const start = append ? grid.childElementCount : 0;
  if (!append) visibleItems.clear();
  for (const [index, item] of items.entries()) {
    const oldItem = previousItems?.get(item.id);
    // A cover event can reach the renderer before an older snapshot finishes.
    if (!item.cover && oldItem?.cover && oldItem.updated_at >= item.updated_at && sameMedia(item, oldItem)) {
      item.cover = oldItem.cover;
      item.duration ??= oldItem.duration;
      item.updated_at = oldItem.updated_at;
    }
    visibleItems.set(item.id, item);
    const old = previous.get(item.id);
    previous.delete(item.id);
    const stamp = cardStamp(item);
    const element = old?.dataset.stamp === stamp ? old : card(item);
    element.dataset.stamp = stamp;
    showVideoSelection(element, selectedIds.has(item.id));
    const wasHovered = !!old && old !== element && hovered?.card === old;
    if (old && old !== element) {
      cardSizes.unobserve(old);
      unobserveCover(old);
      old.remove();
    }
    const target = grid.children[start + index];
    if (target !== element) grid.insertBefore(element, target || null);
    if (old !== element) {
      cardSizes.observe(element);
      if (!item.cover) coverVisibility.observe(element);
    }
    if (wasHovered) startPreview(item, element, element.querySelector(".preview"));
  }
  for (const element of previous.values()) {
    if (hovered?.card === element) stopPreview();
    cardSizes.unobserve(element);
    unobserveCover(element);
    element.remove();
  }
  scheduleCardLayout();
}

function cardStamp(item) {
  return item.updated_at + ":" + item.state + ":" + item.cover + ":" + stateLabel(item);
}

function sameMedia(a, b) {
  return a.path === b.path && a.size === b.size && a.mtime === b.mtime;
}

function showUpdatedCover(cover) {
  const item = visibleItems.get(cover.id);
  if (item && sameMedia(item, cover)) {
    item.cover = cover.cover;
    item.duration ??= cover.duration;
    item.updated_at = Math.max(item.updated_at, cover.updated_at);
    const card = grid.querySelector('.card[data-id="' + item.id + '"]');
    if (card) {
      card.dataset.stamp = cardStamp(item);
      updatePreview(card.querySelector(".preview"), item);
      unobserveCover(card);
    }
  }
  const surface = detailContent.querySelector(".preview");
  if (surface?.dataset.coverId === String(cover.id) && surface.dataset.mtime === String(cover.mtime)) {
    updatePreview(surface, cover);
  }
}

function pendingScene(item) {
  const scene = node("span", "pending-scene");
  scene.setAttribute("aria-hidden", "true");
  const figure = node("span", "pending-figure");
  figure.append(icon("film"));
  if (item.state === "extracting") figure.append(node("span", "pending-scan"));
  if (item.state === "analyzing") {
    const tag = icon("tag");
    tag.classList.add("pending-stamp");
    figure.append(tag);
  }
  scene.append(figure);
  return scene;
}

function renderPending(pending) {
  pendingTasks.hidden = !pending?.total;
  if (!pending?.total) {
    pendingTrack.replaceChildren();
    return;
  }
  pendingTrack.style.width = pending.total * pendingStep - 6 + "px";
  const paused = settings?.taggingPaused;
  pendingTasks.dataset.paused = String(!!paused);
  byId("pending-pause").textContent = t(paused ? "resumeTagging" : "pauseTagging");
  byId("pending-count").textContent = t("taskCount", { n: pending.total });
  const previous = new Map(Array.from(pendingTrack.children, element => [Number(element.dataset.id), element]));
  for (const [index, item] of pending.items.entries()) {
    const element = previous.get(item.id) || videoButton(item, "pending-item");
    previous.delete(item.id);
    const queued = item.state === "queued";
    const waiting = waitingForModel(item);
    element.dataset.waitingModel = String(waiting);
    const position = pending.offset + index + 1 - pending.active;
    if (element.dataset.state !== item.state) {
      element.dataset.state = item.state;
      const marker = node("span", "pending-position");
      marker.setAttribute("aria-hidden", "true");
      element.replaceChildren(marker, pendingScene(item), node("span", "pending-name"), badge(item));
    }
    const label = stateLabel(item);
    element.querySelector(".state").textContent = label;
    element.querySelector(".state").classList.toggle("waiting-model", waiting);
    element.title = item.name + " · " + label;
    element.setAttribute("aria-label", t(queued && !waiting ? "pendingPosition" : "pendingItem", { name: item.name, label, position }));
    element.querySelector(".pending-name").textContent = item.name;
    element.querySelector(".pending-position").textContent = queued && !waiting ? String(position).padStart(2, "0") : "";
    element.style.setProperty("--step", index);
    element.style.left = (pending.offset + index) * pendingStep + "px";
    updateSelection(element);
    if (pendingTrack.children[index] !== element) pendingTrack.insertBefore(element, pendingTrack.children[index] || null);
  }
  for (const element of previous.values()) element.remove();
}

function pendingViewport() {
  return {
    offset: Math.max(0, Math.floor(pendingList.scrollLeft / pendingStep) - 3),
    limit: Math.ceil((pendingList.clientWidth || videoContent.clientWidth) / pendingStep) + 8,
  };
}

function schedulePending() {
  if (pendingFrame || pendingTasks.hidden) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = 0;
    if (state.view !== "library" || state.tag || !api.pendingWindow) return;
    const revision = ++pendingRevision;
    run(async () => {
      const pending = await api.pendingWindow(pendingViewport());
      if (revision === pendingRevision && state.view === "library" && !state.tag) renderPending(pending);
    });
  });
}

async function playExternal(id) {
  await run(() => api.play(id));
  await run(loadDetails);
}

function videoQuery() {
  return state.tag ? state.tagVideoQuery : state.query;
}

function resetVideoFeed() {
  videoBatches = 1;
  videoTotal = 0;
  videoContent.scrollTop = 0;
}

function maybeLoadMore() {
  if (state.view !== "library" || refreshing || searchTimer || cardLayoutFrame || loadingMoreVersion === refreshVersion ||
      grid.childElementCount >= videoTotal) return;
  const remaining = videoContent.scrollHeight - videoContent.scrollTop - videoContent.clientHeight;
  if (remaining < 480) run(loadMoreVideos);
}

async function loadMoreVideos() {
  const current = refreshVersion;
  loadingMoreVersion = current;
  try {
    const view = await api.snapshot({ query: videoQuery(), tag: state.tag, page: videoBatches });
    if (current !== refreshVersion) return;
    const lastId = Number(grid.lastElementChild?.dataset.id);
    if (view.total !== videoTotal || view.offset !== grid.childElementCount || view.items[0]?.id >= lastId) {
      await refresh();
      return;
    }
    renderCards(view.items, true);
    videoBatches++;
  } finally {
    if (loadingMoreVersion === current) loadingMoreVersion = -1;
  }
}

function selectView(view, { tag = "", returnTag = "" } = {}) {
  const previousView = state.view;
  const previousTag = state.tag;
  const origin = state.returnTag;
  if (view === "tags" && previousView === "tags") return;
  if (previousView === "tags") directory.scrollTop = tagContent.scrollTop;
  clearTimeout(searchTimer);
  searchTimer = undefined;
  Object.assign(state, { view, tag, tagVideoQuery: "", returnTag });
  stopPreview();
  clearSelection();
  showView();
  resetVideoFeed();
  if (view === "tags") {
    renderTagDirectory();
    if (tagMosaic.clientWidth !== mosaicWidth) layoutTagTiles();
    tagContent.scrollTop = directory.scrollTop;
    if (origin) {
      const target = !tagMosaic.hidden && Array.from(tagMosaic.children).find(button => button.dataset.tag === origin);
      (target || viewSwitch).focus({ preventScroll: true });
    }
  } else {
    if (tag) byId("page-title").focus({ preventScroll: true });
    else if (previousTag) viewSwitch.focus({ preventScroll: true });
  }
  run(refresh);
}

function showView() {
  const browsingTags = state.view === "tags";
  videoContent.hidden = browsingTags;
  scheduleVisibleCovers();
  tagContent.hidden = !browsingTags;
  search.value = browsingTags ? directory.query : videoQuery();
  search.placeholder = browsingTags ? t("searchTags") : t("searchVideos");
  search.setAttribute("aria-label", browsingTags ? t("searchTags") : t("searchVideosOrTags"));
  const label = browsingTags ? t("tags") : t("videos");
  viewSwitch.title = t(browsingTags ? "switchVideos" : "switchTags");
  viewSwitch.setAttribute("aria-label", t("viewSwitch", { view: label, action: viewSwitch.title }));
  byId("view-label").textContent = label;
  byId("page-title").textContent = state.tag;
  byId("page-title").hidden = !state.tag;
  pendingTasks.hidden = browsingTags || !!state.tag || !pendingTrack.childElementCount;
  byId("clear-tag").hidden = !state.tag;
  byId("back-to-tags").hidden = !state.returnTag;
}

function renderTagEntries(entries) {
  const children = Array.from(tagMosaic.children);
  const language = document.documentElement.lang;
  if (tagMosaic.dataset.language === language && children.length === entries.length && entries.every(({ tag, n }, index) =>
    children[index].dataset.tag === tag && Number(children[index].dataset.count) === n)) return;
  tagMosaic.dataset.language = language;

  const focused = tagMosaic.contains(document.activeElement) ? document.activeElement.dataset.tag : null;
  const existing = new Map(children.map(entry => [entry.dataset.tag, entry]));
  const fragment = document.createDocumentFragment();
  for (const { tag, n } of entries) {
    let entry = existing.get(tag);
    if (!entry) {
      entry = button("", "tag-tile", () => selectView("library", { tag, returnTag: tag }));
      entry.dataset.tag = tag;
      entry.title = tag;
      const label = node("span", "tag-tile-label");
      label.append(node("span", "tag-name", tag), node("span", "tag-frequency"));
      const shape = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      shape.classList.add("tag-shape");
      shape.setAttribute("aria-hidden", "true");
      shape.append(document.createElementNS(shape.namespaceURI, "path"));
      entry.append(shape, label);
    }
    entry.dataset.count = n;
    entry.querySelector(".tag-frequency").textContent = n;
    entry.setAttribute("aria-label", t("tagTile", { tag, n }));
    fragment.append(entry);
  }
  tagMosaic.replaceChildren(fragment);
  layoutTagTiles();
  if (focused) {
    const target = existing.get(focused);
    (target?.isConnected ? target : search).focus({ preventScroll: true });
  }
}

function layoutTagTiles() {
  const width = tagMosaic.clientWidth;
  if (!width || !tagMosaic.childElementCount) return;
  mosaicWidth = width;
  const entries = Array.from(tagMosaic.children, entry => ({ tag: entry.dataset.tag, n: Number(entry.dataset.count) }));
  const layout = layoutTagMosaic(width, entries);
  byId("tag-overview").classList.toggle("mosaic-wide", layout.wide);
  tagMosaic.style.height = layout.height + "px";
  const contours = byId("tag-contour-lines");
  contours.setAttribute("d", layout.contours);
  contours.ownerSVGElement.style.height = layout.contourHeight + "px";
  contours.ownerSVGElement.style.width = layout.contourWidth + "px";
  for (const [index, tile] of layout.tiles.entries()) {
    const button = tagMosaic.children[index];
    Object.assign(button.style, {
      left: tile.left + "px", top: tile.top + "px",
      width: tile.width + "px", height: tile.height + "px",
      clipPath: 'path("' + tile.path + '")',
    });
    button.querySelector("path").setAttribute("d", tile.path);
    const label = button.querySelector(".tag-tile-label");
    Object.assign(label.style, {
      left: tile.label.x + "px", top: tile.label.y + "px", width: tile.label.width + "px",
    });
    label.style.setProperty("--tag-name-size", tile.label.nameSize + "px");
    label.style.setProperty("--tag-count-size", tile.label.countSize + "px");
    label.style.setProperty("--tag-name-lines", tile.label.lines);
  }
}

function renderTagDirectory() {
  if (!tagSnapshot) return;
  const { tags, counts, taggedVideoCount } = tagSnapshot;
  const query = directory.query.trim().toLowerCase();
  const matches = query ? tags.filter(({ tag }) => tag.toLowerCase().includes(query)) : tags;

  byId("tag-stats").hidden = !tags.length;
  byId("tag-count").textContent = tags.length;
  byId("tag-coverage").textContent = taggedVideoCount + " / " + counts.total;
  byId("tag-overview").classList.toggle("with-mosaic", matches.length > 0);
  byId("tag-match-count").hidden = !query;
  byId("tag-match-count").textContent = t("matchCount", { n: matches.length });
  byId("tag-empty").hidden = matches.length > 0;
  if (!matches.length) renderEmptyState("tag-empty", { filtered: !!query, tags: true, total: counts.total });

  tagMosaic.hidden = !matches.length;
  renderTagEntries(matches);
  showNotice();
}

function clearEmptySearch() {
  if (state.view === "tags") {
    directory.query = "";
    search.value = "";
    renderTagDirectory();
  } else {
    if (state.tag) state.tagVideoQuery = "";
    else state.query = "";
    search.value = "";
    run(refresh);
  }
  search.focus();
}

function showAllVideos() {
  state.query = "";
  selectView("library");
  viewSwitch.focus({ preventScroll: true });
}

function renderEmptyState(id, { filtered = false, tags = false, total = 0 } = {}) {
  const status = settings?.modelStatus?.state || "unconfigured";
  const setup = status === "unconfigured";
  const preparing = status === "downloading" || status === "checking";
  const unavailable = status === "unavailable";
  const chooseFolder = () => importer.chooseFolder();
  const configure = () => run(showSettings);
  const action = (label, handler, iconName) => ({ label, handler, iconName });
  let scene, title, message, primary, secondary;
  if (filtered) {
    scene = "search";
    title = t("emptySearch");
    message = tags ? t("emptyTagSearch") : t("emptyVideoSearch");
    primary = state.tag && !videoQuery().trim()
      ? action(t("allVideos"), showAllVideos, "film") : action(t("clearSearch"), clearEmptySearch, "retry");
    if (state.tag && videoQuery().trim()) secondary = action(t("allVideos"), showAllVideos);
  } else if (setup || preparing || unavailable) {
    scene = preparing ? "preparing" : unavailable ? "reconnect" : "setup";
    title = preparing ? t("emptyPreparing") : unavailable ? t("emptyUnavailable") : t("emptySetup");
    message = preparing ? t("emptyPreparingHint")
      : unavailable ? t("emptyUnavailableHint") : t("emptySetupHint");
    primary = action(status === "downloading" ? t("viewProgress") : unavailable ? t("checkModel") : t("setUpModel"), configure, status === "downloading" ? "download" : "brain");
    secondary = total ? action(t("viewVideos"), showAllVideos, "box") : action(t("importFolder"), chooseFolder, "folder");
  } else if (tags) {
    scene = "tags";
    title = t("emptyTags");
    message = total ? t("emptyTagsPending") : t("emptyTagsHint");
    primary = total ? action(t("viewVideos"), showAllVideos, "film") : action(t("importFolder"), chooseFolder, "folder");
  } else {
    scene = "import";
    title = t("emptyLibrary");
    message = t("emptyLibraryHint");
    primary = action(t("importFolder"), chooseFolder, "folder");
  }

  const root = byId(id);
  // Queue updates should not restart the illustration or replace a focused action.
  const key = JSON.stringify({ scene, title, message, primary: primary.label, secondary: secondary?.label });
  if (root.dataset.content === key) return;
  root.dataset.content = key;
  root.dataset.scene = scene;
  byId(id + "-art").innerHTML = window.ClipDenEmpty.illustration(scene);
  byId(id + "-title").textContent = title;
  byId(id + "-message").textContent = message;
  const actions = byId(id + "-actions");
  const hadFocus = actions.contains(document.activeElement);
  actions.replaceChildren(button(primary.label, "primary", primary.handler, primary.iconName));
  if (secondary) actions.append(button(secondary.label, "secondary", secondary.handler, secondary.iconName));
  if (hadFocus) actions.firstElementChild.focus({ preventScroll: true });
  window.ClipDenEmpty.setMotion(root, emptyMotionEnabled());
}

function selectVideo(id, trigger, event) {
  const siblings = event?.shiftKey ? (trigger?.matches(".pending-item") ? pendingTrack : grid).children : [];
  const order = Array.from(siblings, entry => Number(entry.dataset.id));
  const start = order.indexOf(selectionAnchor);
  const end = order.indexOf(id);
  if (event?.shiftKey && start >= 0 && end >= 0) {
    if (!event.ctrlKey) selectedIds.clear();
    for (const entry of order.slice(Math.min(start, end), Math.max(start, end) + 1)) selectedIds.add(entry);
  } else {
    if (!event?.ctrlKey || id === null) selectedIds.clear();
    if (id !== null) {
      if (event?.ctrlKey && selectedIds.has(id)) selectedIds.delete(id);
      else selectedIds.add(id);
    }
    selectionAnchor = id;
  }
  state.selected = selectedIds.has(id) ? id : ([...selectedIds].at(-1) ?? null);
  selectedTrigger = trigger;
  for (const entry of workspace.querySelectorAll(".card, .pending-item")) {
    updateSelection(entry);
  }
}

function updateSelection(entry) {
  showVideoSelection(entry, selectedIds.has(Number(entry.dataset.id)));
}

function clearSelection() {
  selectVideo(null);
  detailVersion++;
  details.hidden = true;
  detailContent.replaceChildren();
}

function dismissDetails() {
  const restoreFocus = details.contains(document.activeElement);
  const trigger = selectedTrigger?.isConnected ? selectedTrigger : workspace.querySelector(".card.selected, .pending-item.selected");
  clearSelection();
  if (restoreFocus) trigger?.focus({ preventScroll: true });
}

async function loadDetails(knownItem) {
  const current = ++detailVersion;
  if (state.selected === null) return;
  if (selectedIds.size > 1) {
    detailContent.replaceChildren(node("h2", "", t("selectedVideos", { n: selectedIds.size })),
      button(t("remove"), "secondary", () => run(removeSelected), "trash"));
    details.hidden = false;
    return;
  }
  const item = knownItem?.id === state.selected ? knownItem : await api.details(state.selected);
  if (current !== detailVersion) return;
  if (!item) { clearSelection(); return; }
  const opening = details.hidden;
  detailContent.replaceChildren(preview(item), node("h2", "", item.name));
  if (item.state !== "done") detailContent.append(badge(item));
  const active = ["extracting", "analyzing"].includes(item.state);
  const actions = node("div", "detail-actions");
  if (waitingForModel(item)) {
    detailContent.append(node("p", "warning", settings.modelStatus.message));
    actions.append(button(t("setUpVision"), "primary", () => run(showSettings), "brain"));
  }
  if (item.available) {
    if (relinkStatus?.id === item.id) relinkStatus = undefined;
    actions.append(button(t("revealFile"), "secondary", () => run(async () => {
      try { await api.reveal(item.id); } finally { await loadDetails(); }
    }), "folder"));
  } else {
    const warning = node("p", "warning", relinkStatus?.id === item.id ? relinkStatus.label : t("missingFileHint"));
    warning.id = "missing-source-status";
    detailContent.append(warning);
    if (!active) {
      const trigger = button(t("relink"), "primary", () => {
        stopPreview();
        openRelink(item);
      }, "link");
      trigger.id = "relink-open";
      trigger.setAttribute("aria-haspopup", "dialog");
      actions.append(trigger);
    }
  }
  if (item.locations?.length > 1) {
    detailContent.append(node("h3", "", t("fileLocations")));
    const locations = node("ul", "source-locations");
    for (const source of item.locations) {
      const row = node("li");
      row.append(node("code", "", source.path), node("span", "", t(source.available ? "sourceOnline" :
        source.changed ? "sourceChangedStatus" : "sourceOffline")));
      if (source.available) {
        const open = button("", "icon-button", () => run(() => api.reveal(item.id, source.path)), "folder");
        open.title = t("revealFile");
        open.setAttribute("aria-label", open.title);
        row.append(open);
      }
      locations.append(row);
    }
    detailContent.append(locations);
  }
  if (item.error) detailContent.append(node("p", "warning", item.error));
  if (active || item.state === "queued") {
    actions.append(button(t("cancel"), "secondary", () => run(() => api.cancel(item.id)), "close"));
  } else {
    if (item.available && ["failed", "canceled", "interrupted"].includes(item.state)) {
      actions.append(button(t("retry"), "secondary", () => run(() => api.retry(item.id)), "retry"));
    }
  }
  actions.append(button(t("remove"), "secondary", () => run(removeSelected), "trash"));
  detailContent.append(actions);
  if (item.analysis) {
    detailContent.append(node("h3", "", t("aiSummary")), node("p", "description", item.analysis.summary), node("h3", "", t("tags")));
    const tags = node("div", "detail-tags");
    for (const tag of item.analysis.tags) {
      tags.append(button(tag, "tag", () => selectView("library", { tag, returnTag: state.returnTag })));
    }
    detailContent.append(tags);
  }
  details.hidden = false;
  if (opening) detailContent.scrollTop = 0;
}

function showNotice() {
  const status = settings?.modelStatus;
  const tagHero = state.view === "tags" && tagSnapshot && !tagSnapshot.tags.length && !directory.query.trim();
  byId("model-notice").hidden = !status || ["ready", "paused"].includes(status.state) || libraryCount === 0 || tagHero;
  byId("model-notice-title").textContent = status?.state === "downloading" ? t("noticeDownloading")
    : status?.state === "unavailable" ? t("noticeUnavailable") : status?.state === "checking" ? t("noticeChecking") : t("noticeSetup");
  byId("model-notice-message").textContent = status?.state === "unconfigured"
    ? t("noticeSetupHint") : status?.message || "";
  byId("model-settings-trigger").querySelector("span").textContent = status?.state === "downloading" ? t("downloadProgress") : t("setUpVision");
  byId("model-setup-hint").hidden = !!settings?.vision;
  const message = settings?.gestureError || "";
  const notice = byId("notice-message");
  notice.hidden = !settings || !message;
  notice.textContent = message;
}

const reducedEmptyMotion = matchMedia("(prefers-reduced-motion: reduce)");
function emptyMotionEnabled() {
  // Match the app's explicit motion setting in every view. The system preference
  // is a fallback only when the app has not supplied its own preference.
  return settings?.previewMotion ?? settings?.interfaceMotion ?? !reducedEmptyMotion.matches;
}
reducedEmptyMotion.addEventListener("change", () => {
  document.documentElement.classList.toggle("motion-on", emptyMotionEnabled());
  window.ClipDenEmpty.setMotion(document, emptyMotionEnabled());
});

function applyMotionSetting(enabled) {
  document.documentElement.classList.toggle("motion-off", !enabled);
  document.documentElement.classList.toggle("motion-on", emptyMotionEnabled());
  window.ClipDenEmpty.setMotion(document, emptyMotionEnabled());
}

async function refresh() {
  const current = ++refreshVersion;
  const pendingCurrent = ++pendingRevision;
  refreshing = true;
  const browsingTags = state.view === "tags";
  const options = browsingTags ? { tagDirectory: true } : {
    query: videoQuery(), tag: state.tag, batches: videoBatches, pending: state.tag ? undefined : pendingViewport(),
  };
  const [view, config] = await Promise.all([api.snapshot(options), api.settings()]).finally(() => {
    if (current === refreshVersion) refreshing = false;
  });
  if (current !== refreshVersion) return;
  settings = config;
  if (!updateState) renderUpdate(config.updateStatus);
  libraryCount = view.counts.total;
  applyMotionSetting(settings.interfaceMotion);
  showNotice();
  if (browsingTags) {
    tagSnapshot = view;
    renderTagDirectory();
    return;
  }
  videoBatches = Math.min(videoBatches, view.pages);
  videoTotal = view.total;
  byId("results-count").textContent = t("videoCount", { n: view.total });
  byId("empty").hidden = !!view.total;
  const filtered = !!(videoQuery().trim() || state.tag);
  if (!view.total) renderEmptyState("empty", { filtered, total: libraryCount });
  renderCards(view.items);
  if (pendingCurrent === pendingRevision) renderPending(view.pending);
  else schedulePending();
  await loadDetails();
}

function modelInput() {
  const source = byId("model-source").value;
  if (source === "local") return { source, model: byId("local-model-select").value };
  return {
    source, provider: byId("cloud-provider").value, address: byId("model-address").value,
    key: byId("model-key").value, clearKey: clearSavedKey,
  };
}

function showCloudProvider() {
  const provider = settings.cloudProviders.find(entry => entry.id === byId("cloud-provider").value);
  const profile = settings.cloudProfiles[provider.id];
  const address = byId("model-address");
  address.value = provider.address || profile?.address || "";
  address.readOnly = !!provider.address;
  address.disabled = !!provider.address || byId("model-source").value === "local";
  byId("model-address-field").hidden = !!provider.address;
  byId("model-key").value = "";
  byId("get-api-key").hidden = !provider.keyUrl;
  clearSavedKey = false;
  byId("clear-key").hidden = !profile?.hasKey || !!provider.address;
  renderCloudCopy(provider);
}

function renderCloudCopy(provider) {
  const profile = settings.cloudProfiles[provider.id];
  byId("model-key").placeholder = t(clearSavedKey ? "keyClearing" : profile?.hasKey ? "savedKey"
    : provider.address ? "enterKey" : "optionalKey");
  byId("cloud-model-hint").textContent = provider.model ? t("selectedModel", { model: provider.model }) : t("discoverModel");
  byId("clear-key").textContent = t(clearSavedKey ? "keepKey" : "clearKey");
}

function showModelSource() {
  const local = byId("model-source").value === "local";
  byId("cloud-model-settings").hidden = local;
  byId("local-model-settings").hidden = !local;
  byId("model-address").disabled = local || byId("model-address-field").hidden;
  byId("model-key").disabled = local;
  byId("save-settings").hidden = local;
  byId("test-model").hidden = local;
  byId("cloud-key-actions").hidden = local;
  byId("use-local-model").hidden = !local;
  if (local) {
    refreshLocalInventory();
  }
}

function updateDetailSlider() {
  const min = Number(detailSlider.min);
  const max = Number(detailSlider.max);
  const fill = (detailSlider.valueAsNumber - min) / (max - min) * 100;
  detailSlider.style.setProperty("--tag-detail-fill", `${fill}%`);
  detailSlider.setAttribute("aria-valuetext", t("detail" + detailSlider.value));
}

function showTaggingPreferences(preferences) {
  languageSelect.value = preferences.language;
  detailSlider.value = preferences.detail;
  updateDetailSlider();
}

function renderLanguage(language) {
  localizeDocument(language);
  renderUpdate();
  importer.render();
  showView();
  updateDetailSlider();
  if (dialog.open) {
    const provider = byId("cloud-provider");
    for (const entry of settings.cloudProviders) {
      const option = Array.from(provider.options).find(option => option.value === entry.id);
      if (option) option.textContent = format(entry.label);
    }
    renderCloudCopy(settings.cloudProviders.find(entry => entry.id === provider.value));
    renderLocalModels();
    if (localDownloadStatus && downloadingModel) showLocalDownload(...localDownloadStatus);
    setSettingsMessage(settingsMessage);
  }
  run(refresh);
}

async function saveTaggingPreferences() {
  pendingTagging = { language: languageSelect.value, detail: Number(detailSlider.value) };
  if (savingTagging) return;
  savingTagging = true;
  const status = byId("tagging-message");
  try {
    while (pendingTagging) {
      const requested = pendingTagging;
      pendingTagging = null;
      status.textContent = "";
      const previousLanguage = savedTagging.language;
      try {
        savedTagging = await api.saveTagging(requested);
      } catch (error) {
        if (!pendingTagging) showTaggingPreferences(savedTagging);
        status.textContent = t("saveTaggingFailed", { reason: error.message });
        continue;
      }
      if (savedTagging.language !== previousLanguage) renderLanguage(savedTagging.language);
    }
  } finally {
    savingTagging = false;
  }
}

function renderDrawerSettings({ drawerEnabled, drawerShortcut, drawerShortcutAvailable }) {
  const shortcutUnavailable = drawerEnabled && !drawerShortcutAvailable;
  const toggle = byId("drawer-toggle");
  toggle.checked = drawerEnabled;
  toggle.setAttribute("aria-describedby", shortcutUnavailable ? "drawer-shortcut-unavailable" : "drawer-shortcut-hint");
  byId("drawer-shortcut").textContent = drawerShortcut || "";
  byId("drawer-shortcut-hint").hidden = shortcutUnavailable || !drawerShortcut;
  byId("drawer-shortcut-unavailable").hidden = !shortcutUnavailable;
}

async function showSettings() {
  stopPreview();
  const config = await api.settings();
  if (libraryDialogOpen()) return;
  settings = config;
  if (!updateState) renderUpdate(config.updateStatus);
  if (!savingTagging) {
    savedTagging = tagging.normalize(settings.tagging);
    showTaggingPreferences(savedTagging);
    byId("tagging-message").textContent = "";
  }
  showNotice();
  byId("model-source").value = settings.modelSource;
  const cloudProvider = byId("cloud-provider");
  cloudProvider.replaceChildren(...settings.cloudProviders.map(choice => new Option(format(choice.label), choice.id)));
  cloudProvider.value = settings.cloudVision?.provider || "openai";
  showCloudProvider();
  localInventory = null;
  lastLocalModel = settings.localModel;
  byId("settings-version").textContent = settings.appVersion ? `v${settings.appVersion}` : "";
  renderDrawerSettings(settings);
  byId("drawer-action-message").hidden = true;
  byId("gesture-toggle").checked = settings.gesture;
  byId("gesture-message").textContent = settings.gestureError || "";
  byId("gesture-message").hidden = !settings.gestureError;
  applyMotionSetting(settings.interfaceMotion);
  setSettingsMessage("");
  showModelSource();
  dialog.showModal();
  dialog.querySelector(".settings-body").scrollTop = 0;
  byId("model-source").focus({ preventScroll: true });
}

let updatingSettings = false;
let downloadingModel = false;
let localInventory;
let checkingLocalInventory = false;
let inventoryRequest = 0;
let lastLocalModel;
let localDownloadStatus;
let settingsMessage = "";

function setSettingsMessage(value) {
  settingsMessage = value;
  byId("settings-message").textContent = format(value);
}

async function openDiagnosticLogs() {
  try {
    await api.openLocalLogs();
    setSettingsMessage(message("logsOpened"));
  } catch (error) { setSettingsMessage(error.message); }
}

function renderLocalModels() {
  const select = byId("local-model-select");
  const entries = settings.localModels.map(entry => {
    const label = entry.size ? t("modelSize", { model: entry.label, size: entry.size }) : entry.label;
    const installed = localInventory?.installed.includes(entry.id);
    return new Option(installed ? t("downloadedModel", { model: label }) : label, entry.id);
  });
  select.replaceChildren(...entries);
  select.value = lastLocalModel;
  if (!select.value) select.selectedIndex = 0;
  lastLocalModel = select.value;
  const installed = localInventory?.installed.includes(lastLocalModel);
  const active = installed && settings.modelSource === "local" && settings.vision?.model === lastLocalModel;
  const checking = checkingLocalInventory && !installed;
  const action = byId("use-local-model");
  action.querySelector("span").textContent = checking ? t("checkingOllama")
    : active ? t("activeModel") : installed ? t("enableModel") : t("downloadAndEnable");
  action.querySelector("use").setAttribute("href", installed ? "#i-check" : "#i-download");
  action.disabled = checking || active || updatingSettings;
}

async function refreshLocalInventory() {
  const request = ++inventoryRequest;
  checkingLocalInventory = true;
  renderLocalModels();
  const inventory = await api.localModelInventory().catch(() => null);
  if (request !== inventoryRequest) return;
  checkingLocalInventory = false;
  localInventory = inventory;
  if (dialog.open && byId("model-source").value === "local") renderLocalModels();
}

function formatBytes(bytes) {
  const units = ["B", "KB", "MB", "GB"];
  let unit = 0;
  while (bytes >= 1000 && unit < units.length - 1) {
    bytes /= 1000;
    unit++;
  }
  return bytes.toFixed(unit ? 1 : 0) + " " + units[unit];
}

function showLocalDownload(message, progress) {
  localDownloadStatus = [message, progress];
  const copy = format(message);
  const status = byId("local-download-status");
  if (status.textContent !== copy) status.textContent = copy;
  byId("local-download-progress").hidden = false;
  const bar = byId("local-download-bar");
  const detail = byId("local-download-detail");
  detail.hidden = !progress;
  if (progress?.total > 0) {
    const { received, total } = progress;
    bar.max = total;
    bar.value = Math.min(received, total);
    const percent = Math.floor(bar.position * 100);
    const readout = percent + "% · " + formatBytes(received) + " / " + formatBytes(total);
    detail.textContent = progress.unit === "file" ? t("currentFile", { progress: readout }) : readout;
  } else {
    bar.removeAttribute("value");
    detail.textContent = progress ? t("downloaded", { size: formatBytes(progress.received) }) : "";
  }
}

async function editSettings(action, success, { close = false, download = false } = {}) {
  if (updatingSettings || !form.reportValidity()) return;
  updatingSettings = true;
  downloadingModel = !!download;
  const busyControls = ["model-source", "cloud-provider", "test-model", "save-settings", "local-model-select"];
  for (const id of busyControls) byId(id).disabled = true;
  if (download) {
    renderLocalModels();
    byId("cancel-local-model").disabled = false;
    byId("local-download-model").textContent = download;
    setSettingsMessage("");
    showLocalDownload(message("checkingOllama"));
    byId("cancel-local-model").focus();
  } else {
    setSettingsMessage(message("checkingVision"));
  }
  try {
    const model = await action(modelInput());
    if (download && !model) return;
    const status = model ? message("modelActionResult", { result: message(success), model: download || model }) : message(success);
    setSettingsMessage(status);
    if (close) { dialog.close(); await refresh(); notify(format(status)); }
    if (download) { await refresh(); refreshLocalInventory(); }
  } catch (error) {
    setSettingsMessage(error.message);
  } finally {
    updatingSettings = false;
    downloadingModel = false;
    if (download) {
      byId("local-download-progress").hidden = true;
      renderLocalModels();
    }
    for (const id of busyControls) byId(id).disabled = false;
  }
}

installDropTarget(document.body, hovering => {
  if (hovering) stopPreview();
  document.body.classList.toggle("dragging", hovering);
},
  files => { if (!libraryDialogOpen()) run(async () => { feedback(await api.drop(files)); }); });

const importer = installFolderImport({ api, byId, t, node, run, notify,
  canPresent: () => document.hasFocus() && !document.hidden && !libraryDialogOpen() && !previewOpen,
  beforeOpen: stopPreview,
  usesCloud: () => settings?.modelSource === "cloud" && !!settings?.vision,
  onAdded: () => { if (state.view !== "library" || state.tag || state.query) showAllVideos(); } });

byId("settings-trigger").addEventListener("click", () => {
  byId("app-menu").hidePopover();
  byId("app-menu-trigger").focus({ preventScroll: true });
  run(showSettings);
});
byId("model-settings-trigger").addEventListener("click", () => run(showSettings));
byId("close-details").addEventListener("click", dismissDetails);
document.addEventListener("click", event => {
  if (relinkDialog.open || relinkDialog.contains(event.target)) return;
  // Opening the panel can move the card before the second click of a double-click.
  if (!event.ctrlKey && !event.shiftKey && selectedIds.size === 1 && event.detail === 2 &&
      lastCardClick !== undefined && lastCardClick === state.selected) {
    event.stopPropagation();
    playExternal(lastCardClick);
    lastCardClick = undefined;
    return;
  }
  const video = event.target.closest(".card, .pending-item");
  lastCardClick = event.detail === 1 && video?.matches(".card") ? Number(video.dataset.id) : undefined;
  if (state.selected !== null && !video &&
      !event.target.closest("#details, #settings-dialog, #app-menu, #app-menu-trigger, #model-settings-trigger, #removal-toast, #pending-tasks")) clearSelection();
}, true);
document.addEventListener("keydown", event => {
  if (relinkDialog.open || importer.open()) return;
  if (event.key === "Delete" && !dialog.open && !previewOpen && state.view === "library" && selectedIds.size &&
      !event.isComposing && !event.target.closest?.("input, textarea, select, [contenteditable]")) {
    event.preventDefault();
    if (!event.repeat) run(removeSelected);
    return;
  }
  if (dialog.open && event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && event.code === "KeyL") {
    event.preventDefault();
    if (!event.repeat) run(openDiagnosticLogs);
    return;
  }
  if (event.key === "Escape" && !dialog.open && !previewOpen && state.selected !== null) {
    event.preventDefault();
    dismissDetails();
    return;
  }
  if (!dialog.open && !previewOpen && event.ctrlKey && event.key.toLowerCase() === "o") {
    event.preventDefault();
    run(async () => feedback(await api.choose()));
  }
  if (event.code !== "Space" || dialog.open) return;
  if (previewOpen) {
    event.preventDefault();
    if (!event.repeat) closePlayer();
    return;
  }
  if (state.view === "tags") return;
  if (event.target.closest?.("input, textarea, select, [contenteditable], button:not(.card)")) return;
  const focused = event.target.closest?.(".card");
  const item = hovered?.item || visibleItems.get(Number(focused?.dataset.id)) || visibleItems.get(state.selected);
  if (!item) return;
  event.preventDefault();
  if (!event.repeat) openPlayer(item);
}, true);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopPreview();
  scheduleVisibleCovers();
});
viewSwitch.addEventListener("click", () => selectView(state.view === "tags" ? "library" : "tags"));
byId("back-to-tags").addEventListener("click", () => selectView("tags"));
byId("clear-tag").addEventListener("click", () => selectView("library"));
videoContent.addEventListener("scroll", maybeLoadMore, { passive: true });
pendingList.addEventListener("scroll", schedulePending, { passive: true });
new ResizeObserver(schedulePending).observe(pendingList);
byId("pending-pause").addEventListener("click", () => run(() => api.pauseTagging(!settings?.taggingPaused)));
pendingList.addEventListener("pointerdown", event => {
  if (event.button !== 0 || event.pointerType !== "mouse" || !event.target.closest("#pending-track")) return;
  pendingDrag = { id: event.pointerId, x: event.clientX, left: pendingList.scrollLeft };
});
pendingList.addEventListener("pointermove", event => {
  if (pendingDrag?.id !== event.pointerId) return;
  if (!event.buttons) { endPendingDrag(); return; }
  const distance = event.clientX - pendingDrag.x;
  if (!suppressPendingClick && Math.abs(distance) < 5) return;
  if (!suppressPendingClick) {
    suppressPendingClick = true;
    pendingList.setPointerCapture(event.pointerId);
    pendingList.classList.add("dragging-queue");
  }
  pendingList.scrollLeft = pendingDrag.left - distance;
});
function endPendingDrag() {
  pendingDrag = undefined;
  pendingList.classList.remove("dragging-queue");
  if (suppressPendingClick) setTimeout(() => { suppressPendingClick = false; }, 0);
}
pendingList.addEventListener("pointerup", endPendingDrag);
pendingList.addEventListener("pointercancel", endPendingDrag);
pendingList.addEventListener("lostpointercapture", endPendingDrag);
pendingList.addEventListener("click", event => {
  if (suppressPendingClick) { event.preventDefault(); event.stopPropagation(); }
}, true);
search.addEventListener("input", () => {
  if (state.view === "tags") {
    directory.query = search.value;
    tagContent.scrollTop = 0;
    renderTagDirectory();
    return;
  }
  clearTimeout(searchTimer);
  clearSelection();
  if (state.tag) state.tagVideoQuery = search.value;
  else state.query = search.value;
  refreshVersion++;
  resetVideoFeed();
  searchTimer = setTimeout(() => {
    searchTimer = undefined;
    run(refresh);
  }, 110);
});
byId("update-notice-restart").addEventListener("click", () => run(api.installUpdate));
byId("settings-update-action").addEventListener("click", () => {
  run(updateState?.phase === "ready" ? api.installUpdate : api.checkUpdates);
});
api.onUpdateStatus(renderUpdate);
byId("close-settings").addEventListener("click", () => { if (!updatingSettings) dialog.close(); });
dialog.addEventListener("cancel", event => { if (updatingSettings) event.preventDefault(); });
dialog.addEventListener("close", () => { byId("model-key").value = ""; });
languageSelect.addEventListener("change", () => run(saveTaggingPreferences));
detailSlider.addEventListener("input", updateDetailSlider);
detailSlider.addEventListener("change", () => run(saveTaggingPreferences));
byId("clear-key").addEventListener("click", () => {
  clearSavedKey = !clearSavedKey;
  byId("model-key").value = "";
  renderCloudCopy(settings.cloudProviders.find(entry => entry.id === byId("cloud-provider").value));
});
byId("test-model").addEventListener("click", () => editSettings(api.testModel, "modelConnected"));
byId("model-source").addEventListener("change", () => {
  showModelSource();
  setSettingsMessage("");
});
byId("cloud-provider").addEventListener("change", () => {
  showCloudProvider();
  setSettingsMessage("");
});
byId("get-api-key").addEventListener("click", () => run(() => api.openProviderKey(byId("cloud-provider").value)));
byId("local-model-select").addEventListener("change", () => {
  lastLocalModel = byId("local-model-select").value;
  renderLocalModels();
  setSettingsMessage("");
});
byId("use-local-model").addEventListener("click", () => {
  const entry = settings.localModels.find(model => model.id === byId("local-model-select").value);
  if (!entry) return;
  editSettings(() => api.downloadLocalModel(entry.id), "modelEnabled", { download: entry.label });
});
api.onLocalModelStatus(({ message, progress }) => {
  if (downloadingModel && !byId("cancel-local-model").disabled) showLocalDownload(message, progress);
});
byId("cancel-local-model").addEventListener("click", () => {
  const button = byId("cancel-local-model");
  button.disabled = true;
  showLocalDownload(message("cancelingDownload"));
  run(async () => {
    try { await api.cancelLocalDownload(); }
    catch (error) { button.disabled = false; throw error; }
  });
});
form.addEventListener("submit", event => {
  event.preventDefault();
  if (byId("model-source").value === "cloud") editSettings(api.saveModel, "modelSaved", { close: true });
});
byId("drawer-toggle").addEventListener("change", async event => {
  const toggle = event.currentTarget;
  const enabled = toggle.checked;
  const status = byId("drawer-action-message");
  toggle.disabled = true;
  status.hidden = true;
  try {
    renderDrawerSettings(await api.setDrawerEnabled(enabled));
  } catch (error) {
    toggle.checked = !enabled;
    status.textContent = error.message;
    status.hidden = false;
  } finally {
    toggle.disabled = false;
  }
});
byId("gesture-toggle").addEventListener("change", async event => {
  const toggle = event.currentTarget;
  toggle.disabled = true;
  try {
    await api.gesture(toggle.checked);
    byId("gesture-message").textContent = "";
  }
  catch (error) { byId("gesture-message").textContent = error.message; }
  finally {
    byId("gesture-message").hidden = !byId("gesture-message").textContent;
    await run(refresh);
    toggle.checked = settings.gesture;
    toggle.disabled = false;
  }
});
byId("user-feedback").addEventListener("click", () => run(() => api.openFeedback()));
api.onChange(() => run(refresh));
api.onCoverChange?.(showUpdatedCover);
api.onShowRelink?.(id => run(async () => {
  const item = await api.details(id);
  if (item && !item.available && !relinkDialog.open) {
    stopPreview();
    openRelink(item);
    if (state.selected === id) await loadDetails(item);
  }
}));
api.onPreviewClosed(() => { previewOpen = false; });
api.onConfigError(() => run(refresh));
api.onModelSetupNeeded(() => run(async () => {
  selectView("library");
  await refresh();
  if (!libraryDialogOpen()) {
    const target = byId("model-notice").hidden ? byId("empty-actions").firstElementChild : byId("model-settings-trigger");
    target?.focus({ preventScroll: true });
  }
}));
window.addEventListener("focus", () => run(loadDetails));
new ResizeObserver(() => {
  if (tagMosaic.clientWidth !== mosaicWidth) layoutTagTiles();
}).observe(tagMosaic);
cardSizes.observe(grid);
cardSizes.observe(videoContent);
showView();
run(refresh);
