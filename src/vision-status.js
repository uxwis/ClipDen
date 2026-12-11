"use strict";

const { t } = require("../ui/i18n");

function visionStatus({ configured, ready, error, downloading, paused }) {
  if (configured && paused && !downloading) return { state: "paused", label: t("taggingPaused"), message: "" };
  if (configured && ready) return { state: "ready", label: t("queued"), message: "" };
  if (downloading) return {
    state: "downloading", label: t("waitingForDownload"), message: t("downloadingHint"),
  };
  if (error) return {
    state: "unavailable", label: t("waitingForReady"), message: t("unavailableHint", { reason: error }),
  };
  if (!configured) return {
    state: "unconfigured", label: t("waitingForSetup"), message: t("setupHint"),
  };
  return { state: "checking", label: t("waitingForCheck"), message: t("checkingHint") };
}

module.exports = { visionStatus };
