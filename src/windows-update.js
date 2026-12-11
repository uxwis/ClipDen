"use strict";

const { createPublicKey } = require("node:crypto");
const { stat } = require("node:fs/promises");
const { NsisUpdater, Provider } = require("electron-updater");
const { authenticateManifest, installerDigest, installerName } = require("./update-manifest");
const releaseConfig = require("./update-config.json");

function updateUrl(value) {
  const url = new URL(value);
  const local = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if (url.username || url.password || (url.protocol !== "https:" && !local)) {
    throw new Error("ClipDen updates require HTTPS");
  }
  return url;
}

async function readManifest(response) {
  if (!response.ok || !response.body) throw new Error(`Update manifest returned HTTP ${response.status}`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 16 * 1024) throw new Error("Update manifest is too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size).toString("utf8");
}

function createWindowsUpdate({ request, onStatus, config = releaseConfig }) {
  const publicKey = createPublicKey(config.publicKey);
  if (publicKey.asymmetricKeyType !== "ed25519") throw new Error("Expected a ClipDen Ed25519 public key");
  const manifestUrl = updateUrl(config.manifestUrl);
  const shutdown = new AbortController();

  class SignedReleaseProvider extends Provider {
    constructor(_options, _updater, runtimeOptions) {
      super({ ...runtimeOptions, isUseMultipleRangeRequest: false });
    }

    async getLatestVersion() {
      const response = await request(manifestUrl.href, {
        cache: "no-store",
        signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(20000)]),
      });
      const metadata = authenticateManifest(await readManifest(response), publicKey);
      const { version, sha512, size } = metadata;
      const base = updateUrl(config.installerBaseUrl.replace("{version}", version));
      const url = new URL(installerName(version), base).href;
      return { version, files: [{ url, sha512, size }] };
    }

    resolveFiles(info) {
      return info.files.map(file => ({ url: new URL(file.url), info: file }));
    }
  }

  const updater = new NsisUpdater({ provider: "custom", updateProvider: SignedReleaseProvider });
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.disableWebInstaller = true;
  let state = { phase: "idle" };
  let pending;
  let downloadToken;
  let downloaded;

  function publish(phase, details) {
    state = { phase, ...details };
    onStatus(state);
  }

  updater.on("download-progress", ({ percent }) => {
    if (state.phase !== "downloading" || shutdown.signal.aborted || !Number.isFinite(percent)) return;
    const progress = Math.floor(Math.max(0, Math.min(100, percent)));
    if (progress !== state.progress) publish("downloading", { version: state.version, progress });
  });

  function check() {
    if (pending || downloaded || shutdown.signal.aborted) return state;
    publish("checking");
    pending = (async () => {
      const update = await updater.checkForUpdates();
      shutdown.signal.throwIfAborted();
      if (!update?.isUpdateAvailable) {
        publish("current");
        return;
      }
      const { version, files: [file] } = update.updateInfo;
      publish("downloading", { version, progress: 0 });
      downloadToken = update.cancellationToken;
      const [installer] = await updater.downloadUpdate(downloadToken);
      if ((await stat(installer)).size !== file.size) throw new Error("ClipDen installer size does not match the signed manifest");
      shutdown.signal.throwIfAborted();
      downloaded = { installer, version, sha512: file.sha512, size: file.size };
      publish("ready", { version });
    })().catch(() => {
      if (!shutdown.signal.aborted) publish("error");
    }).finally(() => {
      pending = undefined;
      downloadToken = undefined;
    });
    return state;
  }

  return {
    status: () => state,
    check,
    prepareInstall() {
      if (state.phase !== "ready") return false;
      publish("installing", { version: downloaded.version });
      return true;
    },
    async verifyInstaller() {
      const { size, sha512 } = await installerDigest(downloaded.installer);
      if (size !== downloaded.size || sha512 !== downloaded.sha512) {
        throw new Error("Downloaded ClipDen installer failed verification");
      }
    },
    install: () => updater.quitAndInstall(true, true),
    stop() {
      shutdown.abort();
      downloadToken?.cancel();
      return pending;
    },
  };
}

module.exports = { createWindowsUpdate };
