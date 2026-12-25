// Shared by the preload of the runner, the hook of the server process and the jest transform. E2E_FAULT names one.
const fs = require("node:fs");
const path = require("node:path");
const LOG = path.join(__dirname, "../logs/e2e-loaded.log");
const FAULTS = {
  none: {},
  // The server's half.
  "server-never-again": { file: "services/backend/src/auth/delete-account.ts", from: "    if (!done) throw error;\n", to: "    throw error;\n" },
  "server-end-never-tries": { file: "services/backend/src/rooms/media.ts", from: "if (record?.attempts === 0) {", to: "if (record?.attempts === -1) {" },
  "server-old-app-refused": { file: "services/backend/src/client-version.ts", from: "  \"DELETE /v1/account\",\n", to: "" },
  // The app's half.
  "app-no-second-question": { file: "apps/mobile/src/session/authController.ts",
    from: "if (mayAskAgain && this.rejectionHeld) return await this.askDeletion(session, false);", to: "" },
  "app-401-ends-the-doubt": { file: "apps/mobile/src/session/authController.ts",
    from: "if (this.view.deletion === \"unknown\") return this.deleteAccount();", to: "" },
};
const name = process.env.E2E_FAULT ?? "none";
if (!FAULTS[name]) throw new Error(`no fault ${name}`);
exports.name = name;
exports.side = name.startsWith("app-") ? "app" : "server";
exports.plant = (file, source) => {
  const fault = FAULTS[name];
  if (!fault.file || !file.endsWith(`/projects/yaarian/${fault.file}`)) return source;
  if (source.split(fault.from).length !== 2) throw new Error(`fault ${name} does not fit`);
  fs.appendFileSync(LOG, `LOADED ${name} ${fault.file} pid ${process.pid}\n`);
  return source.replace(fault.from, () => fault.to);
};
