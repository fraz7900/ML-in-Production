// T-053 K3b: the staff command, `node dist/staff/main.js`, beside the running server and with its settings, in a terminal of
// its own. It prints fixed words only: never a setting, the database's address or an error. It runs no migration.
// Exit codes: 0 left, 1 refused or cut off, 130 Ctrl-C.
const PROBLEMS = {
  needs_terminal: "This command needs a real terminal.",
  settings: "The settings are not complete or not valid (DEPLOY_ENV, STAFF_NAME such as s1, STAFF_ACCOUNT, and the server's).",
  database_unreachable: "The database cannot be read.",
  database_older: "The database is older than this command. Start it from the same version as the server.",
  database_newer: "The database is newer than this command. Start it from the same version as the server.",
  unknown_account: "STAFF_ACCOUNT names no account, so reports about you could not be hidden.",
  failed: "The command failed.",
};
class Refused extends Error {
  constructor(readonly problem: keyof typeof PROBLEMS) { super(problem); }
}
const say = (problem: keyof typeof PROBLEMS) => process.stderr.write(`${PROBLEMS[problem]}\n`);
const failed = () => { say("failed"); process.exit(1); };
process.on("uncaughtException", failed);
process.on("unhandledRejection", failed);

async function run(): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Refused("needs_terminal");
  const [{ AccountId }, { createAppPool }, { readConfig }, { migrationFiles }, { runMenu }, { checkReader }, terminals] =
    await Promise.all([import("@yaarian/shared"), import("../app.js"), import("../config.js"), import("../db.js"),
      import("./menu.js"), import("./read.js"), import("./terminal.js")]);
  const { STAFF_NAME: staff, STAFF_ACCOUNT: account, DEPLOY_ENV } = process.env;
  let config;
  try {
    config = DEPLOY_ENV === undefined ? undefined : readConfig();
  } catch {
    config = undefined;
  }
  if (!config || !/^s[0-9]{1,3}$/.test(staff ?? "") || (account !== undefined && !AccountId.safeParse(account).success)) {
    throw new Refused("settings");
  }
  const pool = createAppPool(config.DATABASE_URL, 2, "yaarian_staff");
  try {
    let applied: string[];
    let known = false;
    try {
      applied = (await pool.query<{ filename: string }>("SELECT filename FROM schema_migrations")).rows.map((r) => r.filename);
      known = account === undefined || await checkReader(pool, account);
    } catch {
      throw new Refused("database_unreachable");
    }
    const files = await migrationFiles(new URL("../../migrations/", import.meta.url));
    if (applied.some((file) => !files.includes(file))) throw new Refused("database_newer");
    if (files.some((file) => !applied.includes(file))) throw new Refused("database_older");
    if (!known) throw new Refused("unknown_account");

    const terminal = terminals.openTerminal(process.stdin, process.stdout);
    try {
      await runMenu({ terminal, pool, reader: { staff: staff!, ...account && { account } },
        retentionDays: config.REPORT_RETENTION_DAYS });
      return 0;
    } catch (error) {
      if (error instanceof terminals.Left) return error.why === "interrupted" ? 130 : 1;
      throw error;
    } finally {
      terminal.clear();
      terminal.close();
    }
  } finally {
    await pool.end();
  }
}

try {
  process.exit(await run());
} catch (error) {
  say(error instanceof Refused ? error.problem : "failed");
  process.exit(1);
}
