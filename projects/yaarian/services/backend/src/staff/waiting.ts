// T-051 H9a: what the alarm job asks, `node dist/staff/waiting.js`, beside the running server and with its settings. It
// says one line and ends: 0 no urgent report waits unopened, 1 some do (the line of counts on stdout), 2 it could not
// look (one fixed word on stderr). This file is only the command and always runs; the looking is urgent.ts. Nothing is
// imported above the guards below, so that they stand before any other module is loaded.
const HARD_LIMIT_MS = 8_000; // the whole process: 2.5 s to connect, 2.5 s to look, 0.5 s to close, and a slow start
const CLOSE_LIMIT_MS = 500;
const SAY_LIMIT_MS = 1_000;
const LAST_WORD_LIMIT_MS = 500; // with the two above, under 10 s in the worst case

type Answer = Parameters<typeof leave>;

// Whatever ends the process without `leave` has not looked.
process.exitCode = 2;
// Node's own printer of warnings (the driver warns of an SSL mode in several lines). Nothing of ours listens here.
process.removeAllListeners("warning");
let left = false;
let lastSaid = false;
const failed = () => leave("look_failed", 2);
process.on("uncaughtException", failed);
process.on("unhandledRejection", failed);
const notWritten = () => lastWord("line_not_written");
const silent = () => process.exit(2);
process.stdout.on("error", notWritten);
process.stderr.on("error", silent);
setTimeout(failed, HARD_LIMIT_MS);

// The one way out: one line, on one stream. 0 and 1 only once the line is written; `exit`, so that no socket holds on.
function leave(text: string, code: 0 | 1 | 2): void {
  if (left) return;
  left = true;
  if (code === 2) return lastWord(text);
  setTimeout(notWritten, SAY_LIMIT_MS);
  // A line that arrives after it was given up stays an exit 2.
  process.stdout.write(`${text}\n`, (error) => error ? notWritten() : lastSaid || process.exit(code));
}

// The one word on stderr, and 2; a stream that takes nothing ends without it.
function lastWord(word: string): void {
  if (lastSaid) return;
  lastSaid = true;
  setTimeout(silent, LAST_WORD_LIMIT_MS);
  process.stderr.write(`${word}\n`, silent);
}

async function look(): Promise<void> {
  if (process.argv.length > 2) return leave("usage", 2);
  const [{ AccountId }, { Pool }, { readConfig }, { urgentWaiting }] = await Promise.all([import("@yaarian/shared"),
    import("pg"), import("../config.js"), import("./urgent.js")]);
  const { DEPLOY_ENV, STAFF_ACCOUNT: account } = process.env;
  let config;
  try {
    config = DEPLOY_ENV === undefined ? undefined : readConfig();
  } catch {
    config = undefined;
  }
  if (!config || (account !== undefined && !AccountId.safeParse(account).success)) return leave("settings_invalid", 2);
  const pool = new Pool({ connectionString: config.DATABASE_URL, max: 1, connectionTimeoutMillis: 2_500 });
  // As createAppPool (F-T-053-256): a cut connection must not end the process in a raw error.
  pool.on("connect", (client) => client.on("error", () => undefined));
  pool.on("error", () => undefined);
  const answer = await urgentWaiting(pool, account).then(({ line, code }): Answer => [line, code],
    (error: unknown): Answer => [error instanceof Error && error.message === "staff_account_unknown"
      ? "unknown_account" : "look_failed", 2]);
  // Closed before the line is said. A goodbye that is never answered changes nothing.
  await Promise.race([pool.end().catch(() => undefined),
    new Promise((resolve) => { setTimeout(resolve, CLOSE_LIMIT_MS); })]);
  leave(...answer);
}

look().catch(failed);
