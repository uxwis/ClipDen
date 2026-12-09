"use strict";

function installRelinkDialog({ api, t, formatBytes, onLinked }) {
  const get = id => document.getElementById("relink-" + id);
  const dialog = get("dialog");
  const query = get("query");
  const list = get("results");
  const confirm = get("confirm");
  const browse = get("browse");
  const close = get("close");
  let item;
  let timer;
  let sequence = 0;
  let activeRequest;
  let candidates = [];
  let selected;
  let truncated = false;
  let busy = false;

  function cancelSearch() {
    clearTimeout(timer);
    timer = undefined;
    if (activeRequest !== undefined) {
      const request = activeRequest;
      activeRequest = undefined;
      api.cancelRelinkSearch(request).catch(() => {});
    }
  }

  function updateStatus() {
    const n = candidates.length;
    let key;
    if (busy) key = "relinkChecking";
    else if (!query.value.trim()) key = "relinkNoQuery";
    else if (truncated) key = "relinkLimited";
    else if (activeRequest !== undefined || timer !== undefined) key = n ? "relinkProgress" : "relinkSearching";
    else key = n ? "relinkCount" : "relinkEmpty";
    get("status").textContent = t(key, { n });
  }

  function select(row) {
    list.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected", "false");
    selected = row?.dataset.path;
    confirm.disabled = busy || !selected;
    if (row) {
      row.setAttribute("aria-selected", "true");
      list.setAttribute("aria-activedescendant", row.id);
    } else {
      list.removeAttribute("aria-activedescendant");
    }
  }

  function field(css, value) {
    const span = document.createElement("span");
    span.className = css;
    span.textContent = value;
    return span;
  }

  function render(snapshot) {
    candidates = snapshot.candidates;
    truncated = snapshot.truncated;
    const rows = document.createDocumentFragment();
    let current;
    for (const [index, file] of candidates.entries()) {
      const row = document.createElement("div");
      const eligible = file.size === item.size;
      row.className = "relink-option";
      row.id = "relink-option-" + index;
      row.dataset.path = file.path;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      row.setAttribute("aria-disabled", String(!eligible));
      const size = field("relink-size", formatBytes(file.size));
      size.title = file.size.toLocaleString(document.documentElement.lang) + " B";
      row.append(field("relink-name", file.name), size, field("relink-path", file.path));
      if (!eligible) row.append(field("relink-mismatch", t("relinkSizeMismatch")));
      if (eligible && file.path === selected) current = row;
      rows.append(row);
    }
    list.replaceChildren(rows);
    select(current);
    updateStatus();
  }

  async function search() {
    timer = undefined;
    const request = ++sequence;
    activeRequest = request;
    updateStatus();
    try {
      const result = await api.searchRelink(item.id, query.value.trim(), request);
      if (activeRequest !== request || !dialog.open) return;
      activeRequest = undefined;
      render(result);
    } catch (error) {
      if (activeRequest !== request || !dialog.open) return;
      activeRequest = undefined;
      get("status").textContent = candidates.length ? t("relinkCount", { n: candidates.length }) : "";
      get("error").textContent = error.message;
    }
  }

  function startSearch(immediate) {
    cancelSearch();
    get("error").textContent = "";
    if (query.value.trim() && !immediate) timer = setTimeout(search, 180);
    render({ candidates: [], truncated: false });
    if (query.value.trim() && immediate) search();
  }

  async function commit(manual) {
    if (busy || (!manual && !selected)) return;
    const resume = activeRequest !== undefined || timer !== undefined;
    cancelSearch();
    busy = true;
    confirm.disabled = browse.disabled = close.disabled = query.disabled = true;
    get("error").textContent = "";
    updateStatus();
    try {
      const linked = manual ? await api.relink(item.id) : await api.relink(item.id, selected);
      if (linked) {
        dialog.close();
        onLinked();
      } else if (!manual) get("error").textContent = t("relinkFailed");
    } catch (error) {
      get("error").textContent = error.message;
    } finally {
      busy = false;
      browse.disabled = close.disabled = query.disabled = false;
      confirm.disabled = !selected;
      if (dialog.open) {
        if (resume) search();
        else updateStatus();
        (manual ? browse : list).focus();
      }
    }
  }

  function eligibleRow(event) {
    return !busy && event.target.closest('[role="option"][aria-disabled="false"]');
  }
  list.addEventListener("click", event => {
    const row = eligibleRow(event);
    if (row) {
      select(row);
      list.focus();
    }
  });
  list.addEventListener("dblclick", event => {
    const row = eligibleRow(event);
    if (row) { select(row); commit(false); }
  });
  dialog.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (!busy) dialog.close();
      return;
    }
    if (busy || (event.target !== query && event.target !== list)) return;
    if (event.key === "Enter" && event.target === list) {
      event.preventDefault();
      commit(false);
      return;
    }
    const inList = event.target === list;
    if (!["ArrowDown", "ArrowUp"].includes(event.key) && !(inList && ["Home", "End"].includes(event.key))) return;
    event.preventDefault();
    const options = [...list.querySelectorAll('[aria-disabled="false"]')];
    if (!options.length) return;
    const last = options.length - 1;
    const index = options.findIndex(row => row.dataset.path === selected);
    let next;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else if (event.key === "ArrowDown") next = Math.min(last, index + 1);
    else next = index < 0 ? last : Math.max(0, index - 1);
    select(options[next]);
    list.focus();
    options[next].scrollIntoView({ block: "nearest" });
  });
  api.onRelinkResults?.(snapshot => {
    if (dialog.open && snapshot.id === item?.id && snapshot.requestId === activeRequest) render(snapshot);
  });
  query.addEventListener("input", () => startSearch(false));
  document.addEventListener("visibilitychange", () => {
    if (!dialog.open || busy) return;
    if (document.hidden) cancelSearch();
    else if (query.value.trim()) search();
  });
  confirm.addEventListener("click", () => commit(false));
  browse.addEventListener("click", () => commit(true));
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    cancelSearch();
    item = undefined;
    candidates = [];
    list.replaceChildren();
    document.getElementById("relink-open")?.focus({ preventScroll: true });
  });

  return function openRelink(video) {
    item = video;
    selected = undefined;
    const dot = video.name.lastIndexOf(".");
    query.value = dot > 0 ? video.name.slice(0, dot) : video.name;
    get("original").textContent = video.name + " · " + formatBytes(video.size);
    get("original").title = video.path;
    dialog.showModal();
    query.focus();
    query.select();
    startSearch(true);
  };
}
