// Vitest transform in memory only. A fresh process runs each single fault.
const changes = {
  dot: ["A-Za-z0-9_-", "A-Za-z0-9_." + "-"],
  digits: ["A-Za-z0-9_-", "A-Za-z1-9_-"],
  lower: ["export const UploadKey = z.string()", "export const UploadKey = z.string().toLowerCase()"],
  trim: ["export const UploadKey = z.string()", "export const UploadKey = z.string().trim()"],
  coerce: ["export const FileId = opaqueId(\"fil\")", "export const FileId = z.coerce.string().pipe(opaqueId(\"fil\"))"],
  punctuation: ["opaqueId(\"fil\")", "z.string().regex(/^fil_[A-Za-z0-9_!.-]{22,64}$/)"],
  lostCase: ["opaqueId(\"fil\")", "opaqueId(\"fil\").transform(x => x.toLowerCase())"],
  last: ["[A-Za-z0-9_-]{22}", "[A-Za-z0-9_-]{21}g"]
};
const name = process.env.FAULT;
const [before, after] = changes[name];
export default {plugins:[{
  name: "one-fault", enforce: "pre",
  transform(code,id) {
    if (!id.endsWith("/packages/shared/src/files.ts")) return;
    if (code.split(before).length !== 2) throw Error("ambiguous mutation");
    console.log("PLANTED", name, id, before, "->", after);
    return code.replace(before, after);
  }
}]};
