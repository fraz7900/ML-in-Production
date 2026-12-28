// Reads the package built from the head into build-head. Which contract shapes take a key or a file id, and what a real header does.
import http from "node:http";
import * as shared from "./build-head/index.js";

const { UploadKey, FileId, UPLOAD_KEY_HEADER, newOpaqueId } = shared;
const ALPHABET = /^[A-Za-z0-9_-]{22}$/;
const keys = Array.from({ length: 2000 }, () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url"));
console.log("keys made as the comment says, refused:", keys.filter((key) => !UploadKey.safeParse(key).success).length, "of", keys.length);

const schemas = Object.entries(shared).filter(([, value]) => typeof value?.safeParse === "function");
const takes = (samples) => schemas.filter(([, schema]) => samples.some((s) => schema.safeParse(s).success)).map(([name]) => name);
console.log("schemas:", schemas.length);
console.log("take a key:", takes(keys));
console.log("take a file id:", takes(Array.from({ length: 200 }, () => newOpaqueId("fil"))));
const prefixes = ["fil", "acct", "freq", "fshp", "msg", "call", "rpt", "evt", "cp", "treq", "yr1", "cr1", "a", ""];
const shortest = prefixes.map((prefix) => `${prefix}_${"A".repeat(22)}`);
console.log("shortest ids taken as a key:", shortest.filter((id) => UploadKey.safeParse(id).success));

let odd = 0;
for (let code = 0; code <= 0xffff; code += 1) {
  const c = String.fromCharCode(code);
  for (const s of [c + "A".repeat(21), "A".repeat(21) + c]) if (UploadKey.safeParse(s).success !== ALPHABET.test(s) || (UploadKey.safeParse(s).success && !/[A-Za-z0-9_-]/.test(c))) odd += 1;
}
console.log("single characters outside the alphabet that pass at the start or the end:", odd);

const seen = [];
const server = http.createServer((request, response) => { seen.push(request.headers[UPLOAD_KEY_HEADER]); response.end(); });
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const send = (name, value) => new Promise((done, fail) => {
  http.request({ port: server.address().port, host: "127.0.0.1", headers: { [name]: value }, agent: false }, (r) => r.resume().on("end", done)).on("error", fail).end();
});
for (const key of keys.slice(0, 200)) await send("Yaarian-Upload-Key", key);
console.log("keys that came through a real header unchanged:", seen.filter((v, i) => v === keys[i]).length, "of 200");
seen.length = 0;
await send(UPLOAD_KEY_HEADER, [keys[0], keys[1]]);
console.log("header sent twice arrives as", typeof seen[0], "of length", seen[0].length, "taken:", UploadKey.safeParse(seen[0]).success);
server.close();
console.log("file id refused as key, key refused as file id:", !UploadKey.safeParse(newOpaqueId("fil")).success, !FileId.safeParse(keys[0]).success);
