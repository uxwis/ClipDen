"use strict";

const { createHash, sign, verify } = require("node:crypto");
const { createReadStream } = require("node:fs");

const manifestName = "clipden-update-x64.json";
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function installerName(version) {
  if (typeof version !== "string" || !versionPattern.test(version) || version.length > 40) {
    throw new Error("Invalid ClipDen release version");
  }
  return `ClipDen-${version}-x64-Setup.exe`;
}

function signatureInput({ version, size, sha512 }) {
  installerName(version);
  if (!Number.isSafeInteger(size) || size < 1 || typeof sha512 !== "string" ||
      !/^[A-Za-z0-9+/]{86}==$/.test(sha512)) {
    throw new Error("Invalid ClipDen update metadata");
  }
  return Buffer.from(JSON.stringify(["clipden-windows-x64-v1", version, size, sha512]));
}

function signManifest(metadata, privateKey) {
  return { ...metadata, signature: sign(null, signatureInput(metadata), privateKey).toString("base64") };
}

function authenticateManifest(contents, publicKey) {
  const { version, size, sha512, signature } = JSON.parse(contents);
  const metadata = { version, size, sha512 };
  if (typeof signature !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !verify(null, signatureInput(metadata), publicKey, Buffer.from(signature, "base64"))) {
    throw new Error("Invalid ClipDen update signature");
  }
  return metadata;
}

async function installerDigest(file) {
  const hash = createHash("sha512");
  let size = 0;
  for await (const chunk of createReadStream(file)) {
    size += chunk.length;
    hash.update(chunk);
  }
  return { sha512: hash.digest("base64"), size };
}

module.exports = { manifestName, installerName, signManifest, authenticateManifest, installerDigest };
