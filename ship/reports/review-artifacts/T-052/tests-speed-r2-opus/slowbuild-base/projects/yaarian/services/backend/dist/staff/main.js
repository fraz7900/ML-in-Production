// T-053 K3b: the staff command, `node dist/staff/main.js`, beside the running server and with its settings, in a terminal of
// its own. It prints fixed words only: never a setting, the database's address or an error. It runs no migration.
// Exit codes: 0 left, 1 refused or cut off, 130 Ctrl-C.
const PROBLEMS = {
    needs_terminal: "This command needs a real terminal.",
    settings: "The settings are not complete or not valid (DEPLOY_ENV, STAFF_NAME such as s1, STAFF_ACCOUNT, "
        + "STAFF_ADULTS_ONLY, and the server's).",
    database_unreachable: "The database cannot be read.",
    database_older: "The database is older than this command. Start it from the same version as the server.",
    database_newer: "The database is newer than this command. Start it from the same version as the server.",
    unknown_account: "STAFF_ACCOUNT names no account, so reports about you could not be hidden.",
    account_gone: "STAFF_ACCOUNT has no living account on its phone. Set it to the account you use now.",
    failed: "The command failed.",
};
const UNSEEN_CODE = "A code was stored that nobody saw. Nobody can use it.";
const LINKED_AGAIN = "Look the handle up again in Somebody lost their phone.";
const FINAL_DECISION = {
    done: "The last decision was done.",
    not_done: "The last decision was not done.",
    code_not_made: "No code was made.",
    already_closed: `That account was closed already. Nothing was done. ${LINKED_AGAIN}`,
    closed_no_code: `The old account is closed. No code was made. ${LINKED_AGAIN}`,
    closed_code_unavailable: "The old account is closed. No code was made.",
    closed_code_lookup: "The old account is closed. No code was made. Look the handle up again.",
    closed_code_unknown: "The old account is closed. It is not known whether a code was made; nobody can see it. "
        + LINKED_AGAIN,
    code_unseen: `${UNSEEN_CODE} Make a new one from Make an invitation code.`,
    linked_code_unseen: `${UNSEEN_CODE} ${LINKED_AGAIN}`,
    closed_code_unseen: `The old account is closed. ${UNSEEN_CODE} ${LINKED_AGAIN}`,
};
class Refused extends Error {
    problem;
    constructor(problem) {
        super(problem);
        this.problem = problem;
    }
}
const say = (problem) => process.stderr.write(`${PROBLEMS[problem]}\n`);
const failed = () => { say("failed"); process.exit(1); };
process.on("uncaughtException", failed);
process.on("unhandledRejection", failed);
// Not called `run`: the lock scan follows calls by name, and the talk routes call a `run` of their own.
async function staffCommand() {
    if (!process.stdin.isTTY || !process.stdout.isTTY)
        throw new Refused("needs_terminal");
    const [{ AccountId }, { createAppPool }, { readConfig, STAFF_POOL_SIZE }, { migrationFiles }, { runMenu }, { checkReader }, { decisionsOn }, terminals] = await Promise.all([import("@yaarian/shared"), import("../app.js"), import("../config.js"),
        import("../db.js"), import("./menu.js"), import("./read.js"), import("./decisions.js"), import("./terminal.js")]);
    // STAFF_ADULTS_ONLY: whether "adults only" may be given as a reason. Off until the legal work has decided.
    const { STAFF_NAME: staff, STAFF_ACCOUNT: account, STAFF_ADULTS_ONLY: adults, DEPLOY_ENV } = process.env;
    let config;
    try {
        config = DEPLOY_ENV === undefined ? undefined : readConfig();
    }
    catch {
        config = undefined;
    }
    if (!config || !/^s[0-9]{1,3}$/.test(staff ?? "") || (account !== undefined && !AccountId.safeParse(account).success)
        || (adults !== undefined && adults !== "on")) {
        throw new Refused("settings");
    }
    const pool = createAppPool(config.DATABASE_URL, STAFF_POOL_SIZE, "yaarian_staff");
    try {
        let applied;
        let known = "ok";
        try {
            applied = (await pool.query("SELECT filename FROM schema_migrations")).rows.map((r) => r.filename);
            if (account !== undefined)
                known = await checkReader(pool, account);
        }
        catch {
            throw new Refused("database_unreachable");
        }
        const files = await migrationFiles(new URL("../../migrations/", import.meta.url));
        if (applied.some((file) => !files.includes(file)))
            throw new Refused("database_newer");
        if (files.some((file) => !applied.includes(file)))
            throw new Refused("database_older");
        if (known !== "ok")
            throw new Refused(known === "no_account" ? "unknown_account" : "account_gone");
        const terminal = terminals.openTerminal(process.stdin, process.stdout);
        let decisionState = "idle";
        let endedBySignal = false;
        try {
            await runMenu({ terminal, pool, reader: { staff: staff, ...account && { account } },
                retentionDays: config.REPORT_RETENTION_DAYS, adultsOnly: adults === "on",
                invitationRequired: config.INVITATION_REQUIRED, isInterrupted: () => terminal.gone(),
                act: decisionsOn(pool, staff),
                onDecision: (state) => { decisionState = state; } });
            return 0;
        }
        catch (error) {
            if (error instanceof terminals.Left) {
                endedBySignal = true;
                return error.why === "interrupted" ? 130 : 1;
            }
            endedBySignal = true;
            throw error;
        }
        finally {
            terminal.clear();
            if (endedBySignal && decisionState !== "idle") {
                const line = FINAL_DECISION[decisionState] ?? "It is not known whether the last decision was done. Look again in a minute.";
                terminal.print([line]);
            }
            terminal.close();
        }
    }
    finally {
        await pool.end();
    }
}
try {
    process.exit(await staffCommand());
}
catch (error) {
    say(error instanceof Refused ? error.problem : "failed");
    process.exit(1);
}
export {};
