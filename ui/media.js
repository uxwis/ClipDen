"use strict";

const compatibleOnly = new Set();

function showCover(surface, item) {
  if (!item.cover || surface.querySelector("img")) return;
  const image = document.createElement("img");
  const placeholder = surface.querySelector("svg");
  image.alt = "";
  image.draggable = false;
  image.loading = "lazy";
  image.addEventListener("error", () => {
    image.remove();
    placeholder?.removeAttribute("hidden");
  }, { once: true });
  placeholder?.setAttribute("hidden", "");
  image.src = "tagger://thumb/" + item.id + "?v=" + item.updated_at;
  surface.prepend(image);
}

function playHoverPreview(surface, item) {
  const video = document.createElement("video");
  video.className = "hover-video";
  video.muted = true;
  video.playsInline = true;
  video.draggable = false;
  video.setAttribute("aria-hidden", "true");
  video.addEventListener("playing", () => video.classList.add("playing"));
  surface.append(video);
  const release = useMedia(video, item, true, () => video.classList.remove("playing"));
  return () => {
    release();
    video.remove();
  };
}

function useMedia(video, item, hover, failed) {
  const key = item.id + ":" + item.mtime;
  let compatible = /\.(avi|mov)$/i.test(item.name) || compatibleOnly.has(key);
  let active = true;

  function start() {
    const mode = compatible ? (hover ? "preview" : "compatible") : "video";
    const url = "tagger://" + mode + "/" + item.id;
    video.loop = hover && !compatible;
    video.src = url;
    video.play().catch(error => {
      if (active && video.src === url && error.name === "NotSupportedError") retry();
    });
  }

  function retry() {
    if (!active) return;
    if (compatible) { failed(); return; }
    compatible = true;
    compatibleOnly.add(key);
    start();
  }

  const onError = () => { if (video.error?.code > 1) retry(); };
  const onMetadata = () => {
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA && !video.videoWidth) retry();
  };
  const onEnd = () => { if (hover && active && compatible) start(); };
  video.addEventListener("error", onError);
  video.addEventListener("loadedmetadata", onMetadata);
  video.addEventListener("ended", onEnd);
  start();
  return () => {
    active = false;
    video.removeEventListener("error", onError);
    video.removeEventListener("loadedmetadata", onMetadata);
    video.removeEventListener("ended", onEnd);
    video.pause();
    video.removeAttribute("src");
    video.load();
  };
}

