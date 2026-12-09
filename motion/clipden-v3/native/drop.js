"use strict";

const target = document.querySelector("#target");
const receipt = document.querySelector("#receipt");
const clip = target.querySelector(".clip");
const box = target.querySelector(".box");
let session;
let motion;
let entrance;
let flight;

function fly(point) {
  const destinationX = box.offsetLeft + clip.offsetLeft + clip.offsetWidth / 2;
  const destinationY = box.offsetTop + clip.offsetTop + clip.offsetHeight / 2;
  const x = point.x - destinationX;
  const y = point.y - destinationY;
  const height = Math.min(47, Math.max(14, Math.min(point.y, destinationY) - 18));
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
  try {
    const [result] = await Promise.all([window.tagger.drop(files, current), land(files, point, current)]);
    if (current !== session) return;
    target.classList.toggle("accepted", result.added > 0);
    receipt.textContent = result.added ? "+" + result.added : "0";
    receipt.setAttribute("aria-label", "已入队 " + result.added + " 个。" + dropNotes(result));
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
  entrance?.cancel();
  flight?.cancel();
  target.className = position.left ? "target left" : "target";
  target.classList.toggle("motion-off", !motion);
  target.dataset.phase = "shown";
  receipt.hidden = true;
  resetHover();
  if (motion) {
    const dx = position.left ? -10 : 10;
    entrance = box.animate([
      { opacity: 0, transform: `translate(${dx}px, 6px) scale(.86)` },
      { opacity: 1, transform: "translate(0, 0) scale(1)" },
    ], { duration: 280, easing: "cubic-bezier(.22,.75,.3,1)" });
  }
});

window.tagger.onBoxDismiss(current => {
  if (current !== session || target.dataset.phase !== "shown") return;
  target.dataset.phase = "dismissed";
  resetHover();
});
