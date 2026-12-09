"use strict";

const { t, localizeDocument, initialLanguage } = window.i18n;
localizeDocument(initialLanguage());
const target = document.querySelector("#target");
const receipt = document.querySelector("#receipt");
const clip = target.querySelector(".clip");
const box = target.querySelector(".box");
let session;
let motion;
let entrance;
let flight;
let accepted;

function localizeReceipt() {
  if (!accepted) return;
  receipt.setAttribute("aria-label", [t("addedToQueue", { n: accepted.added }), dropNotes(accepted)].filter(Boolean).join(" "));
}

window.tagger.onLanguage?.(language => {
  localizeDocument(language);
  localizeReceipt();
});

function fly(point) {
  // Start the flight at the pointer and land inside the stationary box.
  const bounds = clip.getBoundingClientRect();
  const destinationX = bounds.x + bounds.width / 2;
  const destinationY = bounds.y + bounds.height / 2;
  const x = point.x - destinationX;
  const y = point.y - destinationY;
  // Keep the arc inside the display even when the release is far from the box.
  const height = Math.min(96, Math.max(0, Math.min(point.y, destinationY) - 24),
    Math.max(30, Math.hypot(x, y) * .16));
  const direction = x > 0 ? -1 : 1;
  const keyframes = Array.from({ length: 19 }, (_, index) => {
    const progress = index / 18;
    const remaining = 1 - progress;
    const dx = x * remaining;
    const dy = y * remaining - 4 * height * progress * remaining + 14 * progress;
    const angle = direction * (-14 + 38 * progress) * remaining;
    const scale = 1.06 - .51 * progress ** 2;
    return {
      transform: `translate(${dx}px, ${dy}px) rotate(${angle}deg) scale(${scale})`,
      opacity: Math.min(1, remaining / .12),
    };
  });
  return clip.animate(keyframes, { duration: 500, easing: "cubic-bezier(.3,.06,.62,1)", fill: "both" });
}

async function land(files, point, current) {
  if (motion) {
    target.classList.toggle("stack", files.length > 1);
    flight = fly(point);
    await flight.finished.catch(() => {});
  }
  if (current === session && target.dataset.phase === "working") target.dataset.phase = "landed";
}

const resetHover = installDropTarget(target, hovering => {
  const ready = hovering && target.dataset.phase === "shown";
  target.classList.toggle("hover", ready);
  if (session !== undefined) window.tagger.boxHover(session, ready);
}, async (files, point) => {
  if (target.dataset.phase !== "shown") return;
  const current = session;
  target.dataset.phase = "working";
  entrance?.finish();
  try {
    const [result] = await Promise.all([window.tagger.drop(files, current), land(files, point, current)]);
    if (current !== session) return;
    target.classList.toggle("accepted", result.added > 0);
    receipt.textContent = result.added ? "+" + result.added : "0";
    accepted = result;
    localizeReceipt();
  } catch (error) {
    if (current !== session) return;
    flight?.cancel();
    receipt.textContent = "!";
    receipt.setAttribute("aria-label", error.message);
  }
  target.dataset.phase = "received";
  receipt.hidden = false;
});

window.tagger.onBoxReset(position => {
  session = position.session;
  motion = position.motion;
  accepted = null;
  target.dataset.phase = "idle";
  receipt.hidden = true;
  entrance?.cancel();
  flight?.cancel();
  entrance = flight = undefined;
  target.className = position.left ? "target left" : "target";
  target.style.setProperty("--box-x", position.x + "px");
  target.style.setProperty("--box-y", position.y + "px");
  target.classList.toggle("motion-off", !motion);
  resetHover();
  // Leave a frame for the old artwork and receipt to clear before native show.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (session === position.session) window.tagger.boxReady(session);
  }));
});

window.tagger.onBoxShow(current => {
  if (current !== session || target.dataset.phase !== "idle") return;
  target.dataset.phase = "shown";
  resetHover();
  if (motion) {
    entrance = box.animate([
      { opacity: 0 },
      { opacity: 1 },
    ], { duration: 280, easing: "cubic-bezier(.22,.75,.3,1)" });
  }
});

window.tagger.onBoxDismiss(current => {
  if (current !== session || target.dataset.phase !== "shown") return;
  target.dataset.phase = "dismissed";
  resetHover();
});
