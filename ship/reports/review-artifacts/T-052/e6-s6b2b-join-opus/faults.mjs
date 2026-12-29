// F-T-052-2210..2214 review: the planted faults. Each pattern must fit exactly once, in the TypeScript text (vitest) and
// in the text tsx makes of it (a started process).
const filesOn = /if\s*\(values\.FILES\s*===\s*"on"\)/g;
const LOOP = "src/safety/erase/loop.test.ts";
const WIRING = "src/safety/erase/app-wiring.test.ts";
const SWITCH = "src/files-switch.test.ts";
export const FAULTS = {
  none: { tests: [LOOP, WIRING, SWITCH] },
  allRefusedAgain: { tests: [LOOP, WIRING], file: "config.ts", from: filesOn,
    to: 'if (erasing === "all") throw Object.assign(new Error("erasing_all_not_built"), { startupCode: "erasing_all_not_built" }); if (values.FILES === "on")' },
  allRefusedByProgram: { tests: [WIRING], file: "index.ts", from: /const app\s*=\s*buildApp\(/g,
    to: 'if (config.ERASING === "all") throw new Error("no"); const app = buildApp(' },
  allGetsNoLoop: { tests: [WIRING], file: "app.ts", from: /options\.maintenance\s*\?\s*createEraseLoop\(/g,
    to: 'options.maintenance && config.ERASING !== "all" ? createEraseLoop(' },
  wrongWordIsAll: { tests: [LOOP], file: "config.ts", from: /z\.enum\(\["off",\s*"chats",\s*"all"\]\)\.optional\(\)/g,
    to: 'z.enum(["off", "chats", "all"]).catch("all").optional()' },
  filesStart: { tests: [SWITCH], file: "config.ts", from: filesOn, to: "if (Math.random() > 2)" },
  filesCodesSwapped: { tests: [SWITCH], file: "config.ts", from: /"files_limit_setting_required"\s*:\s*"files_not_built"/g,
    to: '"files_not_built" : "files_limit_setting_required"' },
  filesCodesUnlisted: { tests: [SWITCH], file: "index.ts", from: /"files_limit_setting_required",\s*"files_not_built",/g, to: "" },
  filesStartWithAll: { tests: [SWITCH, LOOP, WIRING], file: "config.ts", from: filesOn,
    to: 'if (values.FILES === "on" && erasing !== "all")' },
};
export function plant(id, path, code) {
  const { file, from, to } = FAULTS[id];
  if (!file || !path.split("?")[0].endsWith(`/services/backend/src/${file}`)) return undefined;
  const places = [...code.matchAll(from)].length;
  if (places !== 1) throw new Error(`fault ${id}: ${places} places`);
  return code.replace(from, () => to);
}
