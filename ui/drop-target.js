"use strict";

// Native dragenter can fire again when the pointer crosses children of a target.
function installDropTarget(target, onHover, onDrop) {
  let depth = 0;
  const isFileDrag = event => Array.from(event.dataTransfer?.types || []).includes("Files");
  function accept(event) {
    event.preventDefault();
    const files = isFileDrag(event);
    if (event.dataTransfer) event.dataTransfer.dropEffect = files ? "copy" : "none";
    return files;
  }
  target.addEventListener("dragenter", event => {
    if (accept(event) && ++depth === 1) onHover(true);
  });
  target.addEventListener("dragover", event => {
    // The floating window can reset after Chromium has already sent dragenter.
    if (accept(event) && !depth) {
      depth = 1;
      onHover(true);
    }
  });
  target.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (!depth) onHover(false);
  });
  target.addEventListener("drop", event => {
    event.preventDefault();
    depth = 0;
    onHover(false);
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length) onDrop(files, { x: event.clientX, y: event.clientY });
  });
  return () => { depth = 0; onHover(false); };
}

function dropNotes(result) {
  const { t } = window.i18n;
  return [
    result.duplicate && t("dropDuplicate", { n: result.duplicate }),
    result.unsupported && t("dropUnsupported", { n: result.unsupported }),
    result.unavailable && t("dropUnavailable", { n: result.unavailable }),
    result.busy && t("dropBusy", { n: result.busy }),
  ].filter(Boolean).join(" · ");
}
