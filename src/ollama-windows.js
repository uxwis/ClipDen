"use strict";

const { execFile, spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const { createReadStream, createWriteStream } = require("node:fs");
const { mkdir, mkdtemp, readdir, rename, rm, stat } = require("node:fs/promises");
const { createServer } = require("node:net");
const path = require("node:path");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { setTimeout: delay } = require("node:timers/promises");
const { promisify } = require("node:util");
const { appError, throwIfAborted } = require("./analysis");
const { message: text, emitStatus } = require("../ui/i18n");
const { modelCdn, systemProxyUrl, startModelProxy } = require("./ollama-network");
const { createRuntimeLog } = require("./runtime-log");

const exec = promisify(execFile);
const runtimeVersion = "0.40.15";
const archiveUrl = "https://github.com/ollama/ollama/releases/download/v" + runtimeVersion + "/ollama-windows-amd64.zip";
const archiveHash = "9ca74a7ab66ec86870b1eecac7df160df08dc4e3a291ab5d2d59bcf9310221c6";
const archiveSize = 1614941966;
const runtimeSources = [
  { id: "github", label: text("githubSource"), url: archiveUrl },
  { id: "gh-proxy", label: "GH-Proxy", url: "https://gh-proxy.com/" + archiveUrl },
];
const downloadIdleMs = 45_000;
const ollamaAddress = "http://127.0.0.1:11434";

async function versionAt(address, signal) {
  throwIfAborted(signal);
  try {
    const response = await fetch(address + "/api/version", {
      redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]),
    });
    if (response.ok) {
      const data = await response.json();
      if (typeof data?.version === "string" && data.version) return data.version;
    }
  } catch {
    throwIfAborted(signal);
  }
  return "";
}

const isFile = file => stat(file).then(entry => entry.isFile(), () => false);

async function findOllama() {
  const local = process.env.LOCALAPPDATA;
  const directories = [
    ...(local ? [path.join(local, "Programs", "Ollama"), path.join(local, "Ollama")] : []),
    ...(process.env.PATH || "").split(path.delimiter).filter(directory => path.isAbsolute(directory)),
  ];
  for (const directory of directories) {
    const executable = path.join(directory, "ollama.exe");
    if (await isFile(executable)) return executable;
  }
  return null;
}

async function probeRuntimeSource(source, request, signal) {
  throwIfAborted(signal);
  const start = performance.now();
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  for (const method of ["HEAD", "GET"]) {
    try {
      const response = await request(source.url, {
        method, headers: method === "GET" ? { range: "bytes=0-7" } : {},
        signal: deadline, cache: "no-store", credentials: "omit",
      });
      const reachable = method === "HEAD"
        ? response.status === 200 && Number(response.headers.get("content-length")) === archiveSize
        : response.status === 206 && response.headers.get("content-range") === "bytes 0-7/" + archiveSize;
      await response.body?.cancel().catch(() => {});
      throwIfAborted(signal);
      if (reachable) return { id: source.id, reachable: true, ms: Math.round(performance.now() - start) };
    } catch {
      throwIfAborted(signal);
      if (deadline.aborted) break;
    }
  }
  return { id: source.id, reachable: false };
}

async function downloadArchive(archive, source, signal, status, request) {
  const idle = new AbortController();
  let deadline = setTimeout(() => idle.abort(), 12_000);
  const downloadSignal = AbortSignal.any([signal, idle.signal]);
  const sourceName = { source: source.label };
  const report = () => emitStatus(status, "downloadingRuntime", sourceName, { received, total });
  let received = 0;
  let total = null;
  let lastUpdate = -Infinity;
  let reported = 0;
  try {
    throwIfAborted(signal);
    emitStatus(status, "connectingSource", sourceName);
    const response = await request(source.url, { signal: downloadSignal, cache: "no-store", credentials: "omit" });
    clearTimeout(deadline);
    deadline = setTimeout(() => idle.abort(), downloadIdleMs);
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw appError("OLLAMA_DOWNLOAD_HTTP", text("runtimeHttp", { ...sourceName, status: response.status }));
    }
    const length = Number(response.headers.get("content-length"));
    const encoding = response.headers.get("content-encoding")?.toLowerCase();
    if ((!encoding || encoding === "identity") && Number.isSafeInteger(length) && length > 0) total = length;
    report();
    const meter = new Transform({
      transform(chunk, _encoding, done) {
        deadline.refresh();
        received += chunk.length;
        if (received > archiveSize) return done(appError("OLLAMA_DOWNLOAD_INCOMPLETE", text("runtimeSizeMismatch")));
        const now = performance.now();
        if (now - lastUpdate >= 250) {
          lastUpdate = now;
          reported = received;
          report();
        }
        done(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(archive, { flags: "wx" }),
      { signal: downloadSignal });
    if (!received || (total !== null && received !== total)) {
      throw appError("OLLAMA_DOWNLOAD_INCOMPLETE", text("runtimeIncomplete"));
    }
    if (reported !== received) report();
  } catch (error) {
    throwIfAborted(signal);
    if (idle.signal.aborted) {
      throw appError("OLLAMA_DOWNLOAD_TIMEOUT", text("runtimeTimeout", sourceName), error);
    }
    if (typeof error?.code === "string" && error.code.startsWith("OLLAMA_DOWNLOAD_")) throw error;
    if (error?.code === "ENOSPC") throw appError("OLLAMA_DOWNLOAD_DISK", text("runtimeDisk"), error);
    throw appError("OLLAMA_DOWNLOAD", text("runtimeDownloadFailed", sourceName), error);
  } finally {
    clearTimeout(deadline);
  }
}

async function provisionRuntime(root, target, signal, status, request) {
  await mkdir(root, { recursive: true });
  const staging = await mkdtemp(path.join(root, "stage-"));
  const archive = path.join(staging, "runtime.zip");
  const unpacked = path.join(staging, "runtime");
  try {
    emitStatus(status, "checkingRuntimeSources");
    const candidates = await Promise.all(runtimeSources.map(async source => {
      const probe = await probeRuntimeSource(source, request, signal);
      return { source, latency: probe.reachable ? probe.ms : Number.MAX_SAFE_INTEGER };
    }));
    // Some proxies reject HEAD and byte ranges but still serve a full download.
    // Stable sorting keeps those candidates as fallbacks, in the original order.
    candidates.sort((a, b) => a.latency - b.latency);
    let failure;
    for (const { source } of candidates) {
      try {
        await downloadArchive(archive, source, signal, status, request);
        emitStatus(status, "runtimeVerifying");
        const hash = createHash("sha256");
        for await (const chunk of createReadStream(archive, { signal })) hash.update(chunk);
        if (hash.digest("hex") !== archiveHash) {
          throw appError("OLLAMA_ARCHIVE_HASH", text("runtimeChecksum", { source: source.label }));
        }
        failure = null;
        break;
      } catch (error) {
        throwIfAborted(signal);
        if (error.code === "OLLAMA_DOWNLOAD_DISK") throw error;
        failure = error;
        await rm(archive, { force: true });
      }
    }
    if (failure) throw failure;
    if (await isFile(path.join(target, "ollama.exe"))) return;
    emitStatus(status, "runtimeExtracting");
    const tar = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
    await mkdir(unpacked);
    try {
      await exec(tar, ["-xf", archive, "-C", unpacked], { signal, windowsHide: true, timeout: 300_000 });
      throwIfAborted(signal);
      if (!await isFile(path.join(unpacked, "ollama.exe"))) throw new Error("Missing Ollama CLI");
      await rename(unpacked, target);
    } catch (error) {
      throwIfAborted(signal);
      throw appError("OLLAMA_EXTRACT", text("runtimeExtractFailed"), error);
    }
  } finally {
    // Only remove the temporary directory created under the dedicated runtime root.
    if (path.dirname(staging) === path.resolve(root)) {
      await rm(staging, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
  }
}

async function availablePort() {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}

function supportsProxy(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) return false;
  const [, major, minor, patch] = match.map(Number);
  return major > 0 || minor > 40 || (minor === 40 && patch >= 8);
}

function createOllamaRuntime({ directory, request = fetch, resolveProxy = async () => "" }) {
  const root = path.resolve(directory, "ollama");
  const target = path.join(root, "runtime-" + runtimeVersion);
  const cached = path.join(target, "ollama.exe");
  const logs = path.resolve(directory, "logs");
  const owned = new Map();
  const starting = new Map();
  const lifetime = new AbortController();

  async function launch(executable, managed, signal, status) {
    emitStatus(status, "runtimeStarting");
    const port = await availablePort();
    const address = "http://127.0.0.1:" + port;
    const env = { ...process.env, OLLAMA_HOST: "127.0.0.1:" + port, OLLAMA_NO_CLOUD: "1",
      OLLAMA_NUM_PARALLEL: "1", OLLAMA_MAX_LOADED_MODELS: "1" };
    let proxy;
    let instance;
    try {
      if (managed) {
        env.OLLAMA_MODELS = path.join(root, "models");
        const rules = await resolveProxy("https://" + modelCdn + "/").catch(() => "");
        let proxyUrl = env.HTTPS_PROXY || env.https_proxy || systemProxyUrl(rules);
        if (!proxyUrl) {
          proxy = await startModelProxy();
          proxyUrl = proxy.url;
        }
        env.HTTPS_PROXY = proxyUrl;
        env.NO_PROXY = "localhost,127.0.0.1";
      }
      throwIfAborted(signal);
      const log = createRuntimeLog(path.join(logs, managed ? "ollama-managed.log" : "ollama-installed.log"));
      const child = spawn(executable, ["serve"], {
        cwd: path.dirname(executable), env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", chunk => log.write("stdout", chunk));
      child.stderr.on("data", chunk => log.write("stderr", chunk));
      instance = { address, managed, child };
      instance.closed = new Promise(resolve => {
        child.once("close", (code, signal) => {
          log.write("ClipDen", Buffer.from("Ollama exited: code=" + code + ", signal=" + signal + "\n"));
          log.close();
          instance.exited = true;
          proxy?.close();
          if (owned.get(managed) === instance) owned.delete(managed);
          resolve();
        });
        child.on("error", error => { instance.error = error; });
      });
      const deadline = Date.now() + 45_000;
      while (Date.now() < deadline && !instance.exited && !instance.error) {
        const version = await versionAt(address, signal);
        if (version && !instance.exited && !instance.error) {
          log.write("ClipDen", Buffer.from("Ollama version=" + version + ", managed=" + managed + ", address=" + address + "\n"));
          instance.version = version;
          owned.set(managed, instance);
          return instance;
        }
        await Promise.race([instance.closed, delay(400, undefined, { signal })]);
      }
      throw appError("OLLAMA_START", text("runtimeStartFailed"), instance.error);
    } catch (error) {
      if (instance) {
        instance.child.kill();
        await instance.closed;
      } else {
        proxy?.close();
      }
      throwIfAborted(signal);
      throw error;
    }
  }

  function start(executable, managed, signal, status) {
    if (owned.has(managed)) return owned.get(managed);
    if (!starting.has(managed)) {
      const pending = launch(executable, managed, signal, status).finally(() => starting.delete(managed));
      starting.set(managed, pending);
    }
    return starting.get(managed);
  }

  return {
    async logDirectory(managed) {
      const instance = await this.inspect(managed);
      if (instance && !instance.child && process.env.LOCALAPPDATA) {
        const external = path.join(process.env.LOCALAPPDATA, "Ollama");
        if (await stat(external).then(entry => entry.isDirectory(), () => false)) return external;
      }
      await mkdir(logs, { recursive: true });
      return logs;
    },
    async inspect(managed) {
      const ready = owned.get(managed) || owned.get(!managed);
      if (ready) return ready;
      const version = await versionAt(ollamaAddress, lifetime.signal);
      return version ? { address: ollamaAddress, version, managed: false } : null;
    },
    async hasManagedData() {
      const blobs = await readdir(path.join(root, "models", "blobs")).catch(() => []);
      return owned.has(true) || blobs.length > 0;
    },
    testSources() {
      return Promise.all(runtimeSources.map(source => probeRuntimeSource(source, request, lifetime.signal)));
    },
    async reconnect(instance, options) {
      if (await versionAt(instance.address, options.signal)) return instance;
      if (owned.get(instance.managed) === instance) {
        instance.child.kill();
        await instance.closed;
      }
      return this.prepare({ ...options, managed: instance.managed, reuseInstalled: instance.managed });
    },
    async prepare({ signal: callerSignal, status = () => {}, managed = false,
      download = false, installedVersion = "", reuseInstalled = false } = {}) {
      const signal = callerSignal ? AbortSignal.any([callerSignal, lifetime.signal]) : lifetime.signal;
      throwIfAborted(signal);
      if (owned.has(managed)) return owned.get(managed);
      if (!managed) {
        const version = await versionAt(ollamaAddress, signal);
        if (version) return { address: ollamaAddress, version, managed: false };
      }
      if (process.platform !== "win32" || process.arch !== "x64") {
        throw appError("OLLAMA_PLATFORM", text("runtimePlatform"));
      }
      const installed = await findOllama();
      if (!managed && installed) return start(installed, false, signal, status);
      let executable = await isFile(cached) ? cached : null;
      if (!executable && (reuseInstalled || supportsProxy(installedVersion))) executable = installed;
      if (!executable) {
        if (!download) {
          throw appError("OLLAMA_MISSING", text("runtimeMissing"));
        }
        try {
          await provisionRuntime(root, target, signal, status, request);
        } catch (error) {
          throwIfAborted(signal);
          throw error;
        }
        executable = cached;
      }
      return start(executable, true, signal, status);
    },
    async stop() {
      lifetime.abort();
      await Promise.allSettled(starting.values());
      await Promise.all([...owned.values()].map(instance => {
        instance.child.kill();
        return instance.closed;
      }));
    },
  };
}

module.exports = { ollamaAddress, createOllamaRuntime, runtimeSources, runtimeVersion };
