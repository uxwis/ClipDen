"use strict";

const { randomBytes } = require("node:crypto");
const { lookup } = require("node:dns/promises");
const { createServer } = require("node:http");
const { BlockList, connect } = require("node:net");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");

const registry = "registry.ollama.ai";
const modelCdn = "dd20bb891979d25aebc8bec07b2b3bbc.r2.cloudflarestorage.com";
const modelHosts = new Set([registry, modelCdn, "ollama.com", "ollama.ai", "registry.ollama.com"]);

async function hasModelFakeIp() {
  return Promise.race([
    lookup(modelCdn, { all: true }).then(addresses =>
      addresses.some(({ address }) => /^198\.(?:18|19)\./.test(address)), () => false),
    delay(1500, false, { ref: false }),
  ]);
}

async function probeModelNetwork(request, model) {
  const [name, tag] = model.split(":");
  const base = "https://" + registry + "/v2/library/" + encodeURIComponent(name);
  const start = performance.now();
  let manifest;
  let registryResult;
  try {
    const response = await request(base + "/manifests/" + encodeURIComponent(tag), {
      signal: AbortSignal.timeout(8000), cache: "no-store", credentials: "omit",
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error("HTTP " + response.status);
    }
    manifest = await response.json();
    registryResult = { id: "registry", reachable: true, ms: Math.round(performance.now() - start) };
  } catch {
    registryResult = { id: "registry", reachable: false };
  }
  const cdnResult = { id: "cdn", reachable: null };
  const blobs = Array.isArray(manifest?.layers) ? manifest.layers : [];
  const blob = blobs.find(layer => /^sha256:[a-f0-9]{64}$/.test(layer?.digest) && layer.size > 1_000_000);
  if (blob) {
    const start = performance.now();
    try {
      const response = await request(base + "/blobs/" + blob.digest, {
        headers: { range: "bytes=0-0" }, signal: AbortSignal.timeout(8000),
        cache: "no-store", credentials: "omit",
      });
      cdnResult.reachable = response.status === 206 &&
        response.headers.get("content-range") === "bytes 0-0/" + blob.size;
      await response.body?.cancel().catch(() => {});
      if (cdnResult.reachable) cdnResult.ms = Math.round(performance.now() - start);
    } catch {
      cdnResult.reachable = false;
    }
  }
  return [registryResult, cdnResult];
}

const blocked = new BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["192.88.99.0", 24], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(ip, bits);
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [ip, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) {
  blocked.addSubnet(ip, bits, "ipv6");
}

function modelAddressAllowed({ address, family }) {
  // 198.18/15 is intentionally supported for allowlisted names through a Fake-IP tunnel.
  if (family === 4) return !blocked.check(address);
  return family === 6 && globalV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

function systemProxyUrl(rules) {
  const schemes = { PROXY: "http", HTTPS: "https", SOCKS5: "socks5" };
  for (const rule of rules.split(";")) {
    const [type, host] = rule.trim().split(/\s+/);
    if (type === "DIRECT") break;
    if (!schemes[type] || !/^[^\s/?#@]+:\d+$/.test(host || "")) continue;
    try {
      const url = new URL(schemes[type] + "://" + host);
      if (url.hostname && !url.username && !url.password && !url.search && !url.hash &&
          (!url.pathname || url.pathname === "/")) return url.href;
    } catch {}
  }
  return "";
}

async function startModelProxy({ resolve = lookup, dial = connect } = {}) {
  const password = randomBytes(24).toString("hex");
  const auth = "Basic " + Buffer.from("clipden:" + password).toString("base64");
  const clients = new Set();
  const proxy = createServer((_request, response) => response.writeHead(405).end());
  proxy.maxConnections = 40;
  proxy.on("connection", socket => {
    clients.add(socket);
    socket.once("close", () => clients.delete(socket));
    socket.on("error", () => socket.destroy());
  });
  proxy.on("connect", async (request, client, head) => {
    const host = /^([a-z0-9.-]+):443$/i.exec(request.url)?.[1].toLowerCase();
    if (request.headers["proxy-authorization"] !== auth || !modelHosts.has(host)) {
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    client.setTimeout(30_000, () => client.destroy());
    try {
      const addresses = await resolve(host, { all: true });
      const target = addresses.find(modelAddressAllowed);
      if (client.destroyed) return;
      if (!target) throw new Error("No allowed model server address");
      // Pin the resolved IP. Ollama still negotiates TLS with the original hostname.
      const upstream = dial({ host: target.address, family: target.family, port: 443 });
      client.once("close", () => upstream.destroy());
      upstream.once("close", () => client.destroy());
      upstream.on("error", () => upstream.destroy());
      upstream.once("connect", () => {
        client.setTimeout(0);
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        client.pipe(upstream).pipe(client);
      });
    } catch {
      if (!client.destroyed) client.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
    }
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  return {
    url: "http://clipden:" + password + "@127.0.0.1:" + proxy.address().port,
    close() {
      proxy.close();
      for (const socket of clients) socket.destroy();
    },
  };
}

module.exports = { modelCdn, hasModelFakeIp, probeModelNetwork, systemProxyUrl, startModelProxy };
