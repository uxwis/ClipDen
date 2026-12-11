"use strict";

function installRelinkDialog({ api, t, formatBytes, motionEnabled, onStatus, onLinked }) {
  const get = id => document.getElementById("relink-" + id);
  const dialog = get("dialog");
  const list = get("results");
  const confirm = get("confirm");
  const browse = get("browse");
  const deepen = get("deepen");
  const close = get("close");
  const art = get("art");
  const status = get("status");
  const errorText = get("error");
  let item;
  let sequence = 0;
  let activeRequest;
  let animationDelay;
  let slow = false;
  let finished = false;
  let resumeOnShow = false;
  let candidates = [];
  let selected;
  let limited = false;
  let incomplete = false;
  let fullSearch = false;
  let busy = false;

  function cancelSearch() {
    clearTimeout(animationDelay);
    slow = false;
    if (activeRequest !== undefined) {
      const request = activeRequest;
      activeRequest = undefined;
      api.cancelRelinkSearch(request).catch(() => {});
    }
  }

  function updateStatus() {
    const n = candidates.length;
    const searching = activeRequest !== undefined;
    let key;
    if (busy) key = "relinkChecking";
    else if (searching) key = n ? "relinkProgress" : "relinkSearching";
    else if (n) key = limited ? "relinkLimited" : "relinkCount";
    else if (finished) key = incomplete ? "relinkQuickEmpty" : "relinkEmpty";
    const label = key ? t(key, { n }) : "";
    if (status.textContent !== label) status.textContent = label;
    if (item) onStatus(item.id, label);
    art.hidden = n > 0 || !key;
    art.dataset.state = finished && !busy && !n ? "empty" : slow && searching && !n ? "searching" : "waiting";
    window.ClipDenEmpty.setMotion(art, motionEnabled());
    list.hidden = !n;
    deepen.hidden = !finished || !incomplete;
    deepen.disabled = busy;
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
    limited = snapshot.limited;
    incomplete = snapshot.incomplete === true;
    const rows = document.createDocumentFragment();
    let current;
    for (const [index, file] of candidates.entries()) {
      const row = document.createElement("div");
      row.className = "relink-option";
      row.id = "relink-option-" + index;
      row.dataset.path = file.path;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      const size = field("relink-size", formatBytes(file.size));
      size.title = file.size.toLocaleString(document.documentElement.lang) + " B";
      row.append(field("relink-name", file.name), size, field("relink-path", file.path));
      if (file.path === selected) current = row;
      rows.append(row);
    }
    list.replaceChildren(rows);
    select(current);
    updateStatus();
  }

  async function search(expanded = fullSearch) {
    const request = ++sequence;
    fullSearch = expanded;
    activeRequest = request;
    finished = false;
    animationDelay = setTimeout(() => {
      slow = true;
      updateStatus();
    }, 220);
    updateStatus();
    try {
      const result = await api.searchRelink(item.id, request, expanded);
      if (activeRequest !== request || !dialog.open) return;
      activeRequest = undefined;
      clearTimeout(animationDelay);
      slow = false;
      finished = true;
      render(result);
    } catch (error) {
      if (activeRequest !== request || !dialog.open) return;
      activeRequest = undefined;
      clearTimeout(animationDelay);
      slow = false;
      updateStatus();
      errorText.textContent = error.message;
      onStatus(item.id, error.message);
    }
  }

  async function commit(manual) {
    if (busy || (!manual && !selected)) return;
    const resume = activeRequest !== undefined;
    cancelSearch();
    busy = true;
    confirm.disabled = browse.disabled = close.disabled = true;
    errorText.textContent = "";
    updateStatus();
    try {
      const linked = manual ? await api.relink(item.id) : await api.relink(item.id, selected);
      if (linked) {
        onStatus(item.id, "");
        dialog.close();
        onLinked();
      } else if (!manual) errorText.textContent = t("relinkFailed");
    } catch (error) {
      errorText.textContent = error.message;
    } finally {
      busy = false;
      browse.disabled = close.disabled = false;
      confirm.disabled = !selected;
      if (dialog.open) {
        resumeOnShow = resume && document.hidden;
        if (resume && !resumeOnShow) search(fullSearch);
        else updateStatus();
        (manual ? browse : list).focus();
      }
    }
  }

  list.addEventListener("click", event => {
    const row = !busy && event.target.closest('[role="option"]');
    if (row) {
      select(row);
      list.focus();
    }
  });
  list.addEventListener("dblclick", event => {
    const row = !busy && event.target.closest('[role="option"]');
    if (row) { select(row); commit(false); }
  });
  dialog.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (!busy) dialog.close();
      return;
    }
    if (busy || event.target !== list) return;
    if (event.key === "Enter") {
      event.preventDefault();
      commit(false);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const options = [...list.children];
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
  document.addEventListener("visibilitychange", () => {
    if (!dialog.open || busy) return;
    if (document.hidden) {
      resumeOnShow = activeRequest !== undefined;
      cancelSearch();
      updateStatus();
    } else if (resumeOnShow) {
      resumeOnShow = false;
      search();
    }
  });
  confirm.addEventListener("click", () => commit(false));
  deepen.addEventListener("click", () => {
    errorText.textContent = "";
    search(true);
  });
  browse.addEventListener("click", () => commit(true));
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    cancelSearch();
    if (item && !finished) onStatus(item.id, "");
    item = undefined;
    candidates = [];
    list.replaceChildren();
    document.getElementById("relink-open")?.focus({ preventScroll: true });
  });

  return function openRelink(video) {
    if (dialog.open) return;
    cancelSearch();
    item = video;
    selected = undefined;
    finished = false;
    fullSearch = false;
    resumeOnShow = false;
    errorText.textContent = "";
    art.innerHTML = window.ClipDenEmpty.illustration("relink-search");
    get("original").textContent = video.name + " · " + formatBytes(video.size);
    get("original").title = video.path;
    render({ candidates: [], limited: false });
    dialog.showModal();
    search();
  };
}
