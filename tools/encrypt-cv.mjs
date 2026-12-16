// Encrypts the CV for docs/cv.html. Keep the plaintext sources OUT of this repo.
// Usage: CV_PASSWORD=... node tools/encrypt-cv.mjs <dir with section.html, cv.svg, cv.pdf>
// section.html is the <section class="cv-document"> markup with {{SVG}} and {{PDF}} where the file URLs go.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { webcrypto as crypto } from "node:crypto";

export const ITERATIONS = 2_000_000; // must match docs/assets/cv-lock.js

const dir = process.argv[2];
const password = process.env.CV_PASSWORD;
if (!dir || !password) throw new Error("Usage: CV_PASSWORD=... node tools/encrypt-cv.mjs <source dir>");

const payload = JSON.stringify({
  html: readFileSync(join(dir, "section.html"), "utf8"),
  svg: readFileSync(join(dir, "cv.svg"), "utf8"),
  pdf: readFileSync(join(dir, "cv.pdf")).toString("base64"),
});

const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
const key = await crypto.subtle.deriveKey(
  { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
  base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
);
const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(payload)));

// Self-check: the file must round-trip before it is written.
const back = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data));
if (back !== payload) throw new Error("round-trip failed");

const out = new URL("../docs/assets/cv/cv.enc", import.meta.url);
writeFileSync(out, Buffer.concat([salt, iv, data]));
console.log("wrote", out.pathname, salt.length + iv.length + data.length, "bytes");
