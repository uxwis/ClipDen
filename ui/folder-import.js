"use strict";

function installFolderImport({ api, byId, t, node, run, notify, canPresent, beforeOpen, onAdded, usesCloud }) {
  const dialog = byId("folder-import-dialog");
  const menu = byId("app-menu");
  const logo = byId("app-menu-trigger");
  const groups = byId("folder-import-groups");
  const subfolders = byId("folder-import-subfolders");
  const confirm = byId("confirm-folder-import");
  const dismiss = byId("dismiss-folder-import");
  const isWorking = phase => ["scan", "checking", "committing"].includes(phase);
  const order = { scan: 0, checking: 1, ready: 2, committing: 3, done: 4, failed: 4 };
  let status;
  let counts;
  let revision = 0;
  let groupList;
  let picking = false;
  let finishedId;
  const excluded = new Set();
  const options = () => ({ includeSubfolders: subfolders.checked, excluded: [...excluded] });

  const art = byId("folder-import-art");
  art.innerHTML = window.ClipDenEmpty.illustration("folder-import");

  function show() {
    if (dialog.open) return;
    beforeOpen();
    dialog.showModal();
    render();
  }

  function setStatus(next) {
    const previous = status;
    if (next && next.id === finishedId) return;
    if (next?.id === previous?.id && order[next?.phase] < order[previous?.phase]) return;
    if (["done", "failed"].includes(next?.phase)) {
      finishedId = next.id;
      status = null;
      if (dialog.open) dialog.close();
      render();
      const totals = next.result;
      const receipt = next.phase === "failed" ? [t("folderImportError")] : [];
      if (totals?.added) receipt.push(t("imported", { n: totals.added }));
      if (totals?.linked) receipt.push(t("importLocationsAdded", { n: totals.linked }));
      if (totals?.duplicate) receipt.push(t("dropDuplicate", { n: totals.duplicate }));
      const unavailable = next.skipped + (totals?.unavailable || 0);
      if (unavailable) receipt.push(t("dropUnavailable", { n: unavailable }));
      notify(receipt.join(" · ") || t("noNewVideos"));
      if (totals?.added) onAdded();
      run(() => api.dismissFolderImport(next.id));
      return;
    }
    status = next;
    if (next?.id !== previous?.id) {
      excluded.clear();
      subfolders.checked = true;
      revision++;
      if (next) art.firstElementChild.setCurrentTime(0);
    }
    if (next?.phase === "ready" && (previous?.id !== next.id || previous?.phase !== "ready")) {
      counts = next.counts;
      groupList = null;
    }
    render();
    if (next?.phase === "ready" && isWorking(previous?.phase) && !dialog.open) {
      if (canPresent()) show();
      else notify(t("importReady"));
    }
  }

  function renderReview() {
    const totals = byId("folder-import-counts");
    totals.replaceChildren(...[
      ["importCountNew", counts.added],
      ["importCountDuplicate", counts.duplicate],
      ["importCountUnreadable", status.skipped],
    ].map(([label, value]) => {
      const box = node("div", "import-tally");
      box.append(node("strong", "", value.toLocaleString(document.documentElement.lang)), node("span", "", t(label)));
      return box;
    }));
    byId("folder-import-root").textContent = status.root;
    byId("folder-import-root").title = status.root;
    if (groupList !== status.groups) {
      groupList = status.groups;
      const ignored = byId("folder-import-issues");
      ignored.hidden = !status.issues.length;
      ignored.open = false;
      ignored.querySelector("ul").replaceChildren(...status.issues.map(file => node("li", "", file)));
      groups.replaceChildren();
      const options = document.createDocumentFragment();
      for (const group of groupList) {
        const label = node("label");
        const check = node("input");
        check.type = "checkbox";
        check.checked = !excluded.has(group.name);
        check.dataset.group = group.name;
        label.append(check, node("span", "", group.name || t("importRootGroup")), node("span", "", group.count));
        options.append(label);
      }
      groups.append(options);
    }
    const rootGroup = groups.querySelector('input[data-group=""]');
    if (rootGroup) rootGroup.nextElementSibling.textContent = t("importRootGroup");
    for (const element of groups.querySelectorAll("input")) element.disabled = !subfolders.checked && !!element.dataset.group;
    confirm.hidden = !counts.added && !counts.linked;
    confirm.textContent = t(counts.added ? "confirmFolderImport" : "confirmSourcesImport", { n: counts.added });
    byId("folder-import-cloud").hidden = !counts.added || !usesCloud();
  }

  function render() {
    const phase = status?.phase;
    const working = isWorking(phase);
    const ready = phase === "ready";
    const label = t(working ? "importInProgress" : ready ? "importReady" : "importFolder");
    byId("import-menu-label").textContent = label;
    logo.dataset.importPhase = working ? "working" : ready ? "ready" : "";
    logo.title = phase ? t("appMenu") + " · " + label : t("appMenu");
    logo.setAttribute("aria-label", logo.title);
    byId("folder-import-title").textContent = t(ready ? "importReady" : "importFolder");
    byId("folder-import-progress").hidden = !working;
    byId("folder-import-review").hidden = !ready;
    byId("background-folder-import").hidden = !working;
    dismiss.hidden = phase === "committing";
    dismiss.textContent = t(working ? "cancelScan" : "cancel");
    confirm.hidden = true;
    if (working) {
      const message = phase === "scan" ? t("scanningImport", { n: status.found })
        : phase === "checking" ? t("checkingImport", { n: status.checked, total: status.toCheck })
          : t("savingImport", { n: status.result.added });
      byId("folder-import-message").textContent = message;
      const path = byId("folder-import-path");
      path.textContent = phase === "committing" ? status.root : status.current;
      path.title = path.textContent;
      const meter = byId("folder-import-meter");
      if (phase === "checking" && status.toCheck) {
        meter.max = status.toCheck;
        meter.value = status.checked;
      } else meter.removeAttribute("value");
    } else if (ready) {
      renderReview();
    }
  }

  async function updateSelection() {
    const request = ++revision;
    confirm.disabled = true;
    try {
      const next = await api.previewFolderImport(status.id, options());
      if (!next || request !== revision) return;
      counts = next;
      renderReview();
    } finally {
      if (request === revision) confirm.disabled = false;
    }
  }

  const close = () => dialog.close();
  function chooseFolder() {
    if (status) { show(); return; }
    if (picking) return;
    picking = true;
    run(async () => {
      try {
        const selected = await api.chooseImportFolder();
        if (selected) {
          setStatus(selected);
          if (status) show();
        }
      } finally { picking = false; }
    });
  }
  byId("import-trigger").addEventListener("click", () => { menu.hidePopover(); chooseFolder(); });
  byId("close-folder-import").addEventListener("click", close);
  byId("background-folder-import").addEventListener("click", close);
  subfolders.addEventListener("change", () => run(updateSelection));
  groups.addEventListener("change", event => {
    const input = event.target;
    if (!input.matches("input[data-group]")) return;
    if (input.checked) excluded.delete(input.dataset.group);
    else excluded.add(input.dataset.group);
    run(updateSelection);
  });
  dismiss.addEventListener("click", () => run(async () => {
    if (status) await api.dismissFolderImport(status.id);
    close();
  }));
  confirm.addEventListener("click", () => run(async () => {
    if (confirm.disabled || !status) return;
    confirm.disabled = true;
    try {
      if (status.phase === "ready") setStatus(await api.commitFolderImport(status.id, options()));
    } finally { confirm.disabled = false; }
  }));
  if (api.onFolderImportStatus) {
    api.onFolderImportStatus(setStatus);
    api.folderImportStatus().then(value => { if (!status) setStatus(value); }).catch(() => {});
  }
  return { chooseFolder, render, open: () => dialog.open };
}
