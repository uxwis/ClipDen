"use strict";

const assert = require("node:assert/strict");
const { createHash, generateKeyPairSync } = require("node:crypto");
const { test } = require("node:test");
const { authenticateManifest, installerName, signManifest } = require("../src/update-manifest");

test("Windows update signatures bind the release version, installer digest and length", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const metadata = { version: "0.3.24", size: 7, sha512: createHash("sha512").update("ClipDen").digest("base64") };
  const signed = signManifest(metadata, privateKey);
  assert.deepEqual(authenticateManifest(JSON.stringify(signed), publicKey), metadata);
  assert.equal(installerName(metadata.version), "ClipDen-0.3.24-x64-Setup.exe");
  for (const change of [
    { version: "0.3.25" },
    { version: "../installer" },
    { size: 8 },
    { sha512: Buffer.alloc(64).toString("base64") },
    { signature: undefined },
  ]) {
    assert.throws(() => authenticateManifest(JSON.stringify({ ...signed, ...change }), publicKey));
  }
  assert.throws(() => authenticateManifest(JSON.stringify(signed), generateKeyPairSync("ed25519").publicKey));
});
