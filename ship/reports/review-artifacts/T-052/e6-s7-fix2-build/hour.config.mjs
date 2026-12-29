// Every deadline of the job read one hour early (S7_HOUR=+1) or late (S7_HOUR=-1); no file under src/ is changed.
const from = 'export const eraseLineSql = "(SELECT line FROM erase_line WHERE id = 1)";';
const shift = process.env.S7_HOUR;
const planted = { name: "s7-hour", enforce: "pre", transform(code, id) {
  if (!id.split("?")[0].endsWith("/services/backend/src/safety/erase/ended.ts")) return undefined;
  if (code.split(from).length !== 2) throw new Error("the place was not found once");
  console.log(`planted: deadlines ${shift} hour`);
  let text = code.replace(from, () => `export const eraseLineSql = "(SELECT line + interval '${shift} hour' FROM erase_line WHERE id = 1)";`);
  // The job also asks the database clock, which alone would stop an early erase: it is moved with the line.
  if (shift === "+1") {
    if (text.split("interval '48 hours')").length !== 3) throw new Error("the two clock places were not found");
    text = text.replaceAll("interval '48 hours')", "interval '47 hours')");
  }
  return { code: text, map: null };
} };
export default { root: process.cwd(), plugins: [planted], test: { testTimeout: 15_000, hookTimeout: 15_000 } };
