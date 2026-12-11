"use strict";

const { createPublicKey, generateKeyPairSync } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { authenticateManifest, installerDigest, installerName, manifestName, signManifest } = require("../src/update-manifest");
const { version } = require("../package.json");

const root = path.resolve(__dirname, "..");
const configFile = path.join(root, "src", "update-config.json");
const privateKeyFile = process.env.CLIPDEN_UPDATE_KEY_FILE || path.join(root, ".clipden-update-key.pem");

async function main() {
  const config = JSON.parse(await fs.readFile(configFile, "utf8"));
  if (process.argv[2] === "key") {
    if (config.publicKey) throw new Error("The release public key is already configured. Keep using its matching private key.");
    let privateKey = await fs.readFile(privateKeyFile, "utf8").catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!privateKey) {
      ({ privateKey } = generateKeyPairSync("ed25519", { privateKeyEncoding: { type: "pkcs8", format: "pem" } }));
      await fs.writeFile(privateKeyFile, privateKey, { mode: 0o600, flag: "wx" });
    }
    const key = createPublicKey(privateKey);
    if (key.asymmetricKeyType !== "ed25519") throw new Error("Expected an Ed25519 signing key");
    const publicKey = key.export({ type: "spki", format: "pem" });
    await fs.writeFile(configFile, JSON.stringify({ ...config, publicKey }, null, 2) + "\n");
    console.log("Created the release key and configured its public key in src/update-config.json.");
    return;
  }

  if (process.argv[2] !== "sign") throw new Error("Expected the key or sign command.");
  const privateKey = await fs.readFile(privateKeyFile, "utf8");
  if (createPublicKey(privateKey).export({ type: "spki", format: "pem" }) !== config.publicKey) {
    throw new Error("The signing key does not match the public key embedded in ClipDen.");
  }
  const output = path.join(root, "dist", version);
  const { sha512, size } = await installerDigest(path.join(output, installerName(version)));
  const contents = JSON.stringify(signManifest({ version, sha512, size }, privateKey), null, 2) + "\n";
  authenticateManifest(contents, config.publicKey);
  const temporary = path.join(output, `${manifestName}.${process.pid}.tmp`);
  try {
    await fs.writeFile(temporary, contents, { flag: "wx" });
    await fs.rename(temporary, path.join(output, manifestName));
  } finally {
    await fs.rm(temporary, { force: true });
  }
  console.log(`Signed dist/${version}/${manifestName}`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
