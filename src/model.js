"use strict";

const tagging = require("../ui/tagging-preferences");
const { t, message: text, emitStatus } = require("../ui/i18n");
const { createHash } = require("node:crypto");
const { Readable } = require("node:stream");
const {
  AI_TIMEOUT_MS, appError, runAbortable, throwIfAborted, createPrompt, extractJsonFromText, validateAnalysis,
} = require("./analysis");
const { ollamaAddress } = require("./ollama-windows");

const localModel = "qwen3-vl:2b-instruct";
const legacyLocalModel = "qwen2.5vl:3b";
const localModels = [
  { id: localModel, label: "Small", size: 1.9 },
  { id: "qwen3-vl:4b-instruct", label: "Big", size: 3.3 },
];
const cloudProviders = [
  { id: "openai", label: "OpenAI", address: "https://api.openai.com/v1", model: "gpt-4.1-mini",
    keyUrl: "https://platform.openai.com/api-keys" },
  { id: "claude", label: "Anthropic Claude", address: "https://api.anthropic.com/v1", model: "claude-haiku-5-5",
    keyUrl: "https://platform.claude.com/settings/keys" },
  { id: "gemini", label: "Google Gemini", address: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-3.8-flash", keyUrl: "https://aistudio.google.com/api-keys" },
  { id: "deepseek", label: "DeepSeek", address: "https://api.deepseek.com", model: "deepseek-flash",
    keyUrl: "https://platform.deepseek.com/api_keys" },
  { id: "qwen", label: "Qwen", address: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen3-vl-plus", keyUrl: "https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key" },
  { id: "compatible", label: text("customProvider") },
];
const localTimeout = 600_000;
const localContext = 8192;
const localContextRetry = 12288;
const compactOptions = { num_ctx: 4096, num_batch: 64, num_predict: 768 };
const pullConnectMs = 12_000;
const pullIdleMs = 90_000;
const pullVerifyMs = 180_000;

function requireSelectableModel(model = localModel) {
  if (!localModels.some(entry => entry.id === model)) throw appError("BAD_MODEL", text("chooseLocalModel"));
  return model;
}

function localConfig(model, address) {
  return { endpoint: address + "/api/chat", model, key: "", local: true };
}

function ollamaError(detail, pulling) {
  if (pulling && /redirect target not allowed/i.test(detail)) {
    return appError("OLLAMA_PULL_ROUTE", text("ollamaRoute"));
  }
  if (pulling && /max retries exceeded|connection reset|i\/o timeout|TLS handshake|no such host|proxyconnect|dial tcp|unexpected EOF/i.test(detail)) {
    return appError("OLLAMA_PULL_NETWORK", text("ollamaNetwork"));
  }
  // Registry errors may include temporary signed URLs.
  const reason = detail.replace(/https?:\/\/[^\s"'<>]+/gi, t("redactedDownload")).slice(0, 300);
  return appError("OLLAMA_ERROR", text("ollamaError", { reason }));
}

async function ollamaRequest(route, { body, signal, address = ollamaAddress, timeoutMs = 10_000 } = {}) {
  return runAbortable(async abortSignal => {
    let response;
    try {
      response = await fetch(address + route, {
        redirect: "error", signal: abortSignal,
        ...(body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
    } catch {
      throw appError("OLLAMA_UNAVAILABLE", text("ollamaNoResponse"));
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.error) {
      throw ollamaError(typeof data?.error === "string" ? data.error : "HTTP " + response.status, false);
    }
    return data;
  }, { signal, timeoutMs, timeoutMessage: text("ollamaTimeout") });
}

async function listLocalModels(address, signal) {
  const data = await ollamaRequest("/api/tags", { signal, address }).catch(error => {
    if (error.code === "AI_TIMEOUT") throw appError("OLLAMA_UNAVAILABLE", text("localInventoryTimeout"), error);
    throw error;
  });
  return Array.isArray(data.models) ? data.models.map(entry => entry?.name).filter(name => typeof name === "string") : [];
}

async function ensureLocalModel(model, signal, address) {
  if (!(await listLocalModels(address, signal)).includes(model)) {
    throw appError("OLLAMA_MODEL_MISSING", text("localModelMissing"));
  }
}

async function pullLocalModel(model, address, status, signal) {
  const idle = new AbortController();
  const pullSignal = AbortSignal.any([signal, idle.signal]);
  let timer;
  let connected = false;
  let previous = "";
  let lastReport = -Infinity;
  let lastStage = "";
  let verifying = false;
  const arm = ms => {
    clearTimeout(timer);
    timer = setTimeout(() => idle.abort(), ms);
  };
  function readEvent(line) {
    if (!line.trim()) return false;
    const event = JSON.parse(line);
    if (typeof event?.error === "string") throw ollamaError(event.error, true);
    if (typeof event?.status !== "string") return false;
    if (event.status === "success") return true;
    const key = event.status + ":" + event.digest + ":" + event.completed;
    if (key === previous) return false;
    previous = key;
    verifying = /verif/i.test(event.status);
    arm(verifying ? pullVerifyMs : pullIdleMs);
    const progress = Number.isSafeInteger(event.total) && event.total > 0 &&
      Number.isSafeInteger(event.completed) && event.completed >= 0
      ? { received: Math.min(event.completed, event.total), total: event.total, unit: "file" } : undefined;
    const messageKey = progress ? "modelDownloading"
      : verifying ? "modelVerifying"
      : /manifest/i.test(event.status) && /writ/i.test(event.status) ? "modelRegistering"
      : "modelManifest";
    const stage = messageKey + ":" + (event.digest || "");
    const now = performance.now();
    if (stage !== lastStage || now - lastReport >= 250 || (progress && progress.received === progress.total)) {
      lastStage = stage;
      lastReport = now;
      emitStatus(status, messageKey, undefined, progress);
    }
    return false;
  }
  arm(pullConnectMs);
  emitStatus(status, "connectingOllama");
  try {
    const response = await fetch(address + "/api/pull", {
      method: "POST", redirect: "error", signal: pullSignal,
      headers: { "content-type": "application/json" }, body: JSON.stringify({ model, stream: true }),
    });
    connected = true;
    arm(pullIdleMs);
    if (!response.ok || !response.body) {
      const data = await response.json().catch(() => null);
      throw ollamaError(typeof data?.error === "string" ? data.error : "HTTP " + response.status, true);
    }
    let pending = "";
    const stream = Readable.fromWeb(response.body, { signal: pullSignal }).setEncoding("utf8");
    for await (const chunk of stream) {
      const lines = (pending + chunk).split("\n");
      pending = lines.pop();
      if (pending.length > 1_048_576) throw new SyntaxError("Oversized Ollama event");
      for (const line of lines) if (readEvent(line)) return;
    }
    if (readEvent(pending)) return;
    throw appError("OLLAMA_PULL_DISCONNECTED", text("pullDisconnected"));
  } catch (error) {
    throwIfAborted(signal);
    if (idle.signal.aborted) {
      if (!connected) throw appError("OLLAMA_PULL_CONNECT", text("pullConnectTimeout"), error);
      if (verifying) throw appError("OLLAMA_PULL_VERIFY", text("pullVerifyTimeout"), error);
      throw appError("OLLAMA_PULL_IDLE", text("pullIdle"), error);
    }
    if (typeof error?.code === "string" && error.code.startsWith("OLLAMA_")) throw error;
    if (!connected) throw appError("OLLAMA_PULL_CONNECT", text("pullConnectFailed"), error);
    throw appError("OLLAMA_PULL_DISCONNECTED", text("pullDisconnected"), error);
  } finally {
    clearTimeout(timer);
  }
}

async function downloadLocalModel(model = localModel, signal, address = ollamaAddress, status = () => {}) {
  requireSelectableModel(model);
  if ((await listLocalModels(address, signal)).includes(model)) return;
  await runAbortable(abortSignal => pullLocalModel(model, address, status, abortSignal), { signal });
}

function endpointFor(address) {
  let url;
  try { url = new URL(address.trim()); }
  catch { throw appError("BAD_ADDRESS", text("fullAddress")); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw appError("BAD_ADDRESS", text("httpAddress"));
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  if (!url.pathname.endsWith("/chat/completions")) {
    url.pathname = (url.pathname === "/" ? "" : url.pathname) || "/v1";
    url.pathname += "/chat/completions";
  }
  return url.href;
}

function imagePart(bytes, mime) {
  return { type: "image_url", image_url: { url: "data:" + mime + ";base64," + bytes.toString("base64") } };
}

function authorization(key) {
  return key ? { authorization: "Bearer " + key } : {};
}

function localInferenceError(status, detail = "") {
  // Keep the server's explanation, never image data or temporary signed URLs.
  const reason = detail.replace(/data:image\/[^\s"']+/gi, t("redactedImage"))
    .replace(/https?:\/\/[^\s"'<>]+/gi, t("redactedUrl")).replace(/[\x00-\x1f\x7f]+/g, " ").slice(0, 300);
  let code = "MODEL_HTTP";
  let key = "ollamaImageFailed";
  if (/exceeds the available context size|context length exceeded|input length.*context|context.*too (?:small|short)/i.test(detail)) {
    code = "MODEL_CONTEXT";
    key = "modelContext";
  } else if (/out of (?:memory|vram)|not enough.*memory|insufficient.*memory|requires more.*memory|unable to allocate|failed to allocate|cannot allocate|cudaMalloc|bad_alloc/i.test(detail)) {
    code = "OLLAMA_MEMORY";
    key = "ollamaMemory";
  } else if (/does not support (?:image|vision)|(?:image|vision).*not supported|unsupported (?:model|architecture)|unknown model architecture/i.test(detail)) {
    code = "OLLAMA_COMPATIBILITY";
    key = "ollamaCompatibility";
  } else if (/invalid image|failed to decode|unable to decode|unsupported image|image.*(?:decode|format)/i.test(detail)) {
    code = "OLLAMA_IMAGE";
    key = "ollamaDecode";
  } else if (/runner.*(?:exit|terminat|crash|stopp)|cuda|cublas|ggml|rocm|hip(?:Error| error)|vulkan|device (?:lost|removed)/i.test(detail)) {
    code = "OLLAMA_RUNNER";
    key = "ollamaRunner";
  }
  const error = appError(code, text(reason ? "ollamaErrorDetail" : "ollamaErrorLogs", { message: text(key), status, reason }));
  error.status = status;
  return error;
}

function canReduceLoad(error) {
  return ["MODEL_CONTEXT", "OLLAMA_MEMORY", "OLLAMA_RUNNER"].includes(error.code) ||
    (error.code === "MODEL_HTTP" && error.status === 500);
}

async function request(config, prompt, images, mime, { signal, timeoutMs = AI_TIMEOUT_MS, numCtx = localContext,
  inferenceOptions = {} } = {}) {
  return runAbortable(async abortSignal => {
    const message = config.local
      ? { role: "user", content: prompt, images: images.map(image => image.toString("base64")) }
      : { role: "user", content: [{ type: "text", text: prompt }, ...images.map(image => imagePart(image, mime))] };
    const body = { model: config.model, messages: [message] };
    if (config.local) Object.assign(body, {
      stream: false, truncate: false, options: { num_ctx: numCtx, ...inferenceOptions },
    });
    let response;
    try {
      response = await fetch(config.endpoint, {
        method: "POST", redirect: "error", signal: abortSignal,
        headers: {
          "content-type": "application/json",
          ...authorization(config.key),
        },
        body: JSON.stringify(body),
      });
    } catch {
      throw appError("NETWORK", config.local ? text("localConnection")
        : text("cloudConnection"));
    }
    if (!response.ok) {
      const status = response.status;
      let detail = "";
      if (config.local) {
        const data = await response.json().catch(() => null);
        if (typeof data?.error === "string") detail = data.error;
      } else {
        await response.body?.cancel().catch(() => {});
      }
      if (status === 401 || status === 403) throw appError("AUTH", text("serviceAuth"));
      if (status === 429) throw appError("BUSY", text("serviceBusy"));
      if (status === 404) throw appError("NOT_FOUND", text("serviceNotFound"));
      if (config.local) throw localInferenceError(status, detail);
      const error = appError("MODEL_HTTP", text("serviceImageRequest", { status }));
      error.status = status;
      throw error;
    }
    const data = await response.json().catch(() => null);
    if (config.local && typeof data?.error === "string") throw localInferenceError(response.status, data.error);
    const reply = config.local ? data?.message?.content : data?.choices?.[0]?.message?.content;
    const answer = typeof reply === "string" ? reply
      : Array.isArray(reply) ? reply.map(part => typeof part?.text === "string" ? part.text : "").join("") : "";
    if (!answer.trim()) throw appError("AI_RESULT_INVALID", text("emptyModelReply"));
    return answer;
  }, { signal, timeoutMs, timeoutMessage: text("modelTimeout") });
}

async function analyze(config, frames, name, { signal, timeoutMs = config.local ? localTimeout : AI_TIMEOUT_MS,
  prepareCompactFrames, taggingPreferences } = {}) {
  const preferences = tagging.normalize(taggingPreferences);
  // One deadline covers every recovery attempt and stops subsequent frame requests.
  return runAbortable(async abortSignal => {
    const options = { signal: abortSignal, timeoutMs: 0 };
    const read = async (images, prompt, inferenceOptions, frameCount = images.length) => validateAnalysis(extractJsonFromText(
      await request(config, prompt, images, "image/jpeg", { ...options, inferenceOptions })), preferences, frameCount);
    const prompt = createPrompt(frames.length, name, preferences);
    try {
      return await read(frames, prompt);
    } catch (error) {
      if (!config.local || !canReduceLoad(error)) throw error;
      if (error.code === "MODEL_CONTEXT") {
        try { return await read(frames, prompt, { num_ctx: localContextRetry }); }
        catch (expanded) { if (!canReduceLoad(expanded)) throw expanded; }
      }
    }
    throwIfAborted(abortSignal);
    const compact = prepareCompactFrames ? await prepareCompactFrames(abortSignal) : frames;
    if (compact.length !== frames.length) throw appError("MEDIA_INVALID", text("incompleteSample"));
    const videoPredictionLimit = preferences.detail === tagging.mostDetailed ? 1536 : compactOptions.num_predict;
    let inference = { ...compactOptions };
    try {
      return await read(compact, prompt, { ...inference, num_predict: videoPredictionLimit });
    } catch (error) {
      if (!canReduceLoad(error)) throw error;
      if (compact.length === 1 && error.code === "MODEL_CONTEXT") throw error;
      if (compact.length === 1) inference.num_gpu = 0;
    }

    // Independent requests keep all sampled moments while bounding image/context memory.
    const notes = [];
    for (const [index, frame] of compact.entries()) {
      throwIfAborted(abortSignal);
      const prompt = createPrompt(1, name, preferences, { frameIndex: index + 1, totalFrames: compact.length });
      try { notes.push(await read([frame], prompt, inference)); }
      catch (error) {
        if (!canReduceLoad(error) || error.code === "MODEL_CONTEXT" || inference.num_gpu === 0) throw error;
        // Change only this request's backend; leave the user's Ollama settings intact.
        inference = { ...inference, num_gpu: 0 };
        notes.push(await read([frame], prompt, inference));
      }
    }
    if (notes.length === 1) return notes[0];
    // Bound the text-only synthesis too; long per-frame replies must not exhaust 4K context.
    const observations = notes.map(note => ({ summary: note.summary.slice(0, 180), tags: note.tags.slice(0, 6) }));
    const synthesis = createPrompt(notes.length, name, preferences, { frameNotes: observations });
    return read([], synthesis, {
      ...inference,
      num_ctx: notes.length > 6 ? localContext : inference.num_ctx,
      num_predict: videoPredictionLimit,
    }, notes.length);
  }, { signal, timeoutMs, timeoutMessage: text("modelTimeout") });
}

function testImage(config, image, options) {
  return request(config, "请列出图中彩色形状的三种颜色，不包含背景色。", [image], "image/png", options);
}

async function listModels(config, signal) {
  return runAbortable(async abortSignal => {
    const url = config.endpoint.replace(/\/chat\/completions$/, "/models");
    let response;
    try {
      response = await fetch(url, { headers: authorization(config.key), redirect: "error", signal: abortSignal });
    } catch {
      throw appError("NETWORK", text("checkApiBase"));
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 401 || response.status === 403) {
        throw appError("AUTH", text("checkApiKey"));
      }
      throw appError("MODEL_LIST", text("readModelsFailed"));
    }
    const data = await response.json().catch(() => null);
    if (!Array.isArray(data?.data)) {
      throw appError("MODEL_LIST", text("invalidModelsList"));
    }
    return data.data;
  }, { signal, timeoutMs: 12_000, timeoutMessage: text("readModelsTimeout") });
}

function imageCapability(entry) {
  const id = entry.id.toLowerCase();
  if (/embed|rerank|moderation|whisper|transcri|(?:^|[-/])tts|realtime|dall-e|gpt-image|(?:^|[-/])imagen|diffusion|(?:[-/])image(?:[-/]|$)|audio-preview|sora/.test(id)) {
    return -1;
  }
  const modalities = entry.input_modalities ?? entry.architecture?.input_modalities;
  const vision = entry.capabilities?.vision ?? entry.capabilities?.image_input ?? entry.supports_vision;
  if (Array.isArray(modalities)) return modalities.some(value => /^(image|vision)$/i.test(value)) ? 2 : -1;
  if (typeof vision === "boolean") return vision ? 2 : -1;
  return /gpt-(4o|4\.1|4\.5|5)|gemini.*(flash|pro)|claude-(3|sonnet|haiku|opus)|qwen.*(vl|omni|3\.5)|(?:^|[-/])vision(?:[-/]|$)|doubao.*(vision|seed)|glm-4(?:\.\d+)?v|llava|pixtral|internvl|minicpm-v|mimo-vl/.test(id)
    && !/codex|computer-use|robotics/.test(id) ? 1 : 0;
}

function createModelSettings(library, safeStorage, resolveLocalAddress = async () => ollamaAddress) {
  let verified;
  const stored = () => library.setting("vision", null);
  const source = () => library.setting("visionSource", stored() ? "cloud" : "local");
  const configured = () => source() === "local" ? library.setting("visionSource", null) === "local" : !!stored();
  // Early local profiles enabled the old default without recording a model ID.
  const selectedLocal = () => library.setting("localVisionModel",
    library.setting("visionSource", null) === "local" ? legacyLocalModel : localModel);
  const presetEndpoint = provider => provider.address + "/chat/completions";
  const providerOf = config => config?.provider ||
    cloudProviders.find(provider => provider.address && presetEndpoint(provider) === config?.endpoint)?.id || "compatible";
  const cloudProfile = id => {
    const current = stored();
    return current && providerOf(current) === id ? current : library.setting("visionProvider." + id, null);
  };
  const publicCloud = config => config ? {
    provider: providerOf(config), address: config.address, model: config.model, hasKey: !!config.encrypted,
  } : null;
  const fingerprint = config => createHash("sha256")
    .update(JSON.stringify([config.provider, config.endpoint, config.key])).digest("hex");
  const decrypt = async encrypted => {
    if (!encrypted) return "";
    try {
      return (await safeStorage.decryptStringAsync(Buffer.from(encrypted, "base64"))).result;
    } catch {
      throw appError("KEY_UNAVAILABLE", text("unreadableKey"));
    }
  };

  async function normalize(input) {
    const provider = cloudProviders.find(entry => entry.id === (input?.provider ?? "compatible"));
    if (!provider) throw appError("BAD_PROVIDER", text("chooseProvider"));
    const address = provider.address || String(input?.address || "").trim();
    const endpoint = provider.address ? presetEndpoint(provider) : endpointFor(address);
    const previous = cloudProfile(provider.id);
    const key = String(input?.key || "").trim();
    const effectiveKey = key || (!input?.clearKey && previous?.endpoint === endpoint ? await decrypt(previous.encrypted) : "");
    if (provider.address && !effectiveKey) throw appError("KEY_REQUIRED", text("keyRequired"));
    return {
      address, endpoint, provider: provider.id, model: provider.model, key: effectiveKey,
    };
  }

  async function resolve(config, image, { verify = false, signal } = {}) {
    if (config.model) {
      await testImage(config, image, { signal, timeoutMs: 45_000 });
      return config;
    }
    const old = cloudProfile(config.provider);
    const previous = old?.endpoint === config.endpoint ? old.model : "";
    let models;
    try { models = await listModels(config, signal); }
    catch (error) {
      if (!previous || error.code !== "MODEL_LIST") throw error;
      models = [{ id: previous }];
    }
    const candidates = models.filter(entry => typeof entry?.id === "string" && entry.id.trim())
      .map(entry => ({
        id: entry.id, capability: entry.id === previous ? 3 : imageCapability(entry),
        fast: /mini|flash|haiku|light|small/i.test(entry.id),
      }))
      .filter(entry => entry.capability >= 0)
      .sort((a, b) => b.capability - a.capability || Number(b.fast) - Number(a.fast));
    if (previous && !candidates.some(entry => entry.id === previous)) {
      candidates.push({ id: previous, capability: 0 });
    }
    let lastError;
    for (const candidate of candidates.slice(0, 3)) {
      const selected = { ...config, model: candidate.id };
      if (!verify && candidate.capability > 0) return selected;
      try {
        const reply = await testImage(selected, image, { signal, timeoutMs: 18_000 });
        const matchesLogo = /青|cyan|turquoise|aqua|teal/i.test(reply) && /蓝|blue|azure/i.test(reply) && /绿|green/i.test(reply);
        if (candidate.capability > 0 || matchesLogo) return selected;
        lastError = appError("NO_VISION", text("imageTestFailed"));
      } catch (error) {
        if (!["NOT_FOUND", "AI_RESULT_INVALID"].includes(error.code) &&
            ![400, 415, 422].includes(error.status)) throw error;
        lastError = error;
      }
    }
    throw lastError || appError("NO_VISION", text("noVisionModel"));
  }

  return {
    source,
    selectedLocal,
    cloudSettings: () => publicCloud(stored()),
    cloudProfiles: () => Object.fromEntries(cloudProviders.map(({ id }) => [id, publicCloud(cloudProfile(id))])),
    publicSettings() {
      if (!configured()) return null;
      return source() === "local" ? { model: selectedLocal() } : publicCloud(stored());
    },
    async load() {
      if (!configured()) return null;
      if (source() === "local") {
        const model = selectedLocal();
        if (model !== legacyLocalModel) requireSelectableModel(model);
        const address = await resolveLocalAddress();
        const config = localConfig(model, address);
        await ensureLocalModel(config.model, undefined, address);
        return config;
      }
      const config = stored();
      if (!config) return null;
      return { endpoint: config.endpoint, model: config.model, key: await decrypt(config.encrypted) };
    },
    async save(input, image, signal, runtime) {
      if (input?.source === "local") {
        const model = requireSelectableModel(input.model);
        const address = runtime?.address || await resolveLocalAddress(signal);
        const config = localConfig(model, address);
        await ensureLocalModel(config.model, signal, address);
        throwIfAborted(signal);
        if (runtime) library.saveSetting("localOllamaManaged", runtime.managed);
        library.saveSetting("localVisionModel", config.model);
        library.saveSetting("visionSource", "local");
        return config.model;
      }
      const config = await normalize(input);
      const selected = verified?.fingerprint === fingerprint(config) ? { ...config, model: verified.model }
        : await resolve(config, image);
      const { address, endpoint, model, key } = selected;
      let encrypted = "";
      if (key) {
        try { encrypted = (await safeStorage.encryptStringAsync(key)).toString("base64"); }
        catch { throw appError("KEY_UNAVAILABLE", text("encryptFailed")); }
      }
      const saved = { address, endpoint, model, encrypted, provider: config.provider };
      const old = stored();
      if (old && providerOf(old) !== config.provider) library.saveSetting("visionProvider." + providerOf(old), old);
      library.saveSetting("vision", saved);
      library.saveSetting("visionSource", "cloud");
      return model;
    },
    async test(input, image, signal) {
      if (input?.source === "local") {
        const model = requireSelectableModel(input.model);
        const address = await resolveLocalAddress(signal);
        const config = localConfig(model, address);
        await ensureLocalModel(config.model, signal, address);
        await testImage(config, image, { signal, timeoutMs: localTimeout });
        return config.model;
      }
      verified = null;
      const config = await normalize(input);
      const { model } = await resolve(config, image, { verify: true, signal });
      verified = { fingerprint: fingerprint(config), model };
      return model;
    },
  };
}

module.exports = { analyze, createModelSettings, downloadLocalModel, listLocalModels, localModel, localModels, cloudProviders };
