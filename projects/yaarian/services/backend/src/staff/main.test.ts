// T-053 K3b1: the staff command. Most of it runs for real, in the pseudo-terminal that `script` (util-linux) makes; the
// screens with people's words run through a stand-in terminal.
import { execFile, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn } from "./decisions.js";
import { runMenu } from "./menu.js";
import { ago, readFixtures } from "./test-read-fixtures.js";

const BACKEND = fileURLToPath(new URL("../..", import.meta.url));
const CLEAR = "\x1b[2J\x1b[3J\x1b[H";

describe("T-053 K3b1: what the command can reach", () => {
  it("reaches decisions and closing through decisions.ts only, and nothing that reopens a report", async () => {
    const seen = new Map<string, string>();
    async function walk(file: URL): Promise<void> {
      if (seen.has(file.pathname)) return;
      const source = await readFile(file, "utf8");
      seen.set(file.pathname, source);
      // app.ts is the whole server. The command takes its pool from there and nothing else.
      if (file.pathname.endsWith("/src/app.ts")) return;
      for (const [, path] of source.matchAll(/(?:^(?:import|export)(?! type)[^;]*?from\s+|import\()"(\.[^"]+)\.js"/gms)) {
        await walk(new URL(`${path}.ts`, file));
      }
    }
    await walk(new URL("./main.ts", import.meta.url));
    const files = [...seen.keys()].map((file) => file.slice(file.indexOf("/src/") + 5));
    expect(files).toEqual(expect.arrayContaining(["staff/menu.ts", "staff/report.ts", "staff/store.ts"]));
    const staff = [...seen].filter(([file]) => file.includes("/src/staff/"));
    expect(staff.filter(([, source]) => /from "\.\/decide\.js"|import\("\.\/decide\.js"\)/.test(source))
      .map(([file]) => file.slice(file.lastIndexOf("/") + 1))).toEqual(["decisions.ts", "codes.ts"]);
    for (const [file, source] of staff) {
      if (file.endsWith("/staff/store.ts")) continue;
      expect(source).not.toMatch(/\b(reopenReport|buildApp|startServer)\b/);
      if (!file.endsWith("/staff/decisions.ts")) expect(source).not.toMatch(/\bcloseReport\b/);
    }
  });
});

describe.skipIf(skipDbTests)("T-053 K3b1: the command", { timeout: 60_000 }, () => {
  const t = readFixtures();
  let out: string;
  const running: ChildProcess[] = [];
  afterAll(async () => {
    for (const child of running) child.kill("SIGKILL");
    if (out) await rm(out, { recursive: true, force: true });
  });

  // The command in a terminal. Its exit code and the terminal's mode afterwards are printed by the shell around it.
  function start(env: Record<string, string> = {}) {
    let text = "";
    const child = execFile("script", ["-qfec", "stty cols 90 rows 50; node --import tsx src/staff/main.ts; "
      + "echo EXIT=$?; stty -a", "/dev/null"],
    { cwd: BACKEND, env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: t.url, STAFF_NAME: "s1", ...env } });
    running.push(child);
    child.stdout!.on("data", (chunk) => { text += chunk; });
    // What was typed before its question was shown is dropped, so each line waits for its prompt.
    const until = async (word: string | RegExp) => {
      await expect.poll(() => text, { timeout: 20_000 }).toMatch(word);
    };
    return { child, until, type: (line: string) => child.stdin!.write(line), text: () => text };
  }
  const usable = / icanon [\s\S]* echo |[ \n]icanon[\s\S]*[ \n]echo[ \n]/;

  it("starts, reads and leaves with 0, clearing the screen, with no setting on it", async () => {
    await t.report(await t.account(), await t.account(), { category: "spam_or_scam" });
    const command = start();
    await command.until("Protection off");
    command.type("1\r");
    await command.until(/1\. spam or scam, profile[\s\S]*b back: /);
    command.type("b\r");
    await command.until(/b back: [\s\S]*q leave[\s\S]*> /);
    command.type("q\r");
    await command.until(/EXIT=0[\s\S]*echo/);
    expect(command.text()).toContain(`${CLEAR}EXIT=0`);
    expect(command.text()).toMatch(usable);
    expect(command.text()).not.toMatch(/postgres|yaarian_dev|127\.0\.0\.1/);
  });

  it("ends with 130 on Ctrl-C and leaves the terminal usable", async () => {
    const command = start();
    await command.until("q leave");
    command.type("\x03");
    await command.until(/EXIT=130[\s\S]*echo/);
    expect(command.text()).toMatch(usable);
  });

  it("ends with 1 when it is told that the terminal is gone", async () => {
    out ??= await mkdtemp(`${tmpdir()}/k3b-`);
    const code = `${out}/code`;
    const child = execFile("script", ["-qfec", `trap '' HUP; node --import tsx src/staff/main.ts; echo $? > ${code}`,
      "/dev/null"], { cwd: BACKEND,
      env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: t.url, STAFF_NAME: "s1" } });
    let text = "";
    child.stdout!.on("data", (chunk) => { text += chunk; });
    await expect.poll(() => text, { timeout: 20_000 }).toContain("q leave");
    child.kill("SIGKILL");
    await expect.poll(() => readFile(code, "utf8").catch(() => ""), { timeout: 20_000 }).toBe("1\n");
  });

  it.each([
    ["no name", { STAFF_NAME: "" }, "settings are not complete"],
    ["a STAFF_ACCOUNT that is no account", { STAFF_ACCOUNT: newOpaqueId("acct") }, "names no account"],
    ["a database that does not answer", { DATABASE_URL: "postgresql://nobody:SECRET@127.0.0.1:1/none" }, "cannot be read"], // pragma: allowlist secret
  ])("refuses to start with 1: %s", async (_, env, words) => {
    const command = start(env);
    await command.until(/EXIT=1[\s\S]*echo/);
    expect(command.text()).toContain(words);
    expect(command.text()).not.toMatch(/SECRET|postgres|Error/);
  });

  it("refuses a reader whose phone has no living account any more", async () => {
    const gone = await t.account("66666666-6666-4666-8666-666666666666", "closed");
    const command = start({ STAFF_ACCOUNT: gone.id });
    await command.until(/EXIT=1[\s\S]*echo/);
    expect(command.text()).toContain("no living account on its phone");
  });

  it("says who no longer has an account, and of a call that is not stored", async () => {
    const [a, b] = [await t.account(), await t.account("77777777-7777-4777-8777-777777777777", "closed")];
    // The call's reference is kept when the call itself is removed.
    const call = newOpaqueId("call");
    await t.sql("INSERT INTO call_refs (id) VALUES ($1)", [call]);
    await t.report(a, b, { context: "call", call_id: call });
    const printed = await stand(["1", "1", "b", "b", "q"]);
    expect(printed).toContain("This account is closed. If the person has registered again, that is not seen here.");
    expect(printed).toContain("Call: nothing about the call is stored any more.");
    expect(printed.join("\n")).not.toContain(b.handle);
  });

  it("refuses a database of another version, and runs no migration", async () => {
    await t.sql("INSERT INTO schema_migrations VALUES ('999_later.sql')");
    try {
      const newer = start();
      await newer.until(/newer than this command[\s\S]*EXIT=1/);
    } finally {
      await t.sql("DELETE FROM schema_migrations WHERE filename = '999_later.sql'");
    }
    await t.sql("DELETE FROM schema_migrations WHERE filename = '038_account_erasures.sql'");
    try {
      const older = start();
      await older.until(/older than this command[\s\S]*EXIT=1/);
      expect(await t.sql("SELECT 1 FROM schema_migrations WHERE filename = '038_account_erasures.sql'")).toEqual([]);
    } finally {
      await t.sql("INSERT INTO schema_migrations VALUES ('038_account_erasures.sql')");
    }
  });

  it("refuses without a terminal", async () => {
    const answer = await new Promise<{ code: unknown; stderr: string }>((resolve) => {
      execFile("node", ["--import", "tsx", "src/staff/main.ts"], { cwd: BACKEND, timeout: 20_000,
        env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: t.url, STAFF_NAME: "s1" } },
      (error, _, stderr) => resolve({ code: error?.code, stderr }));
    });
    expect(answer).toEqual({ code: 1, stderr: "This command needs a real terminal.\n" });
  });

  it("says that nothing is shown when the database is lost, and can still be left", async () => {
    const real = new URL(t.url);
    const sockets: Socket[] = [];
    const proxy = createServer((socket) => {
      const upstream = connect(Number(real.port || 5432), real.hostname);
      socket.pipe(upstream).pipe(socket);
      for (const end of [socket, upstream]) end.on("error", () => undefined);
      sockets.push(socket, upstream);
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    const url = new URL(t.url);
    url.host = `127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    const command = start({ DATABASE_URL: url.href });
    await command.until(/q leave[\s\S]*> /);
    proxy.close();
    for (const socket of sockets) socket.destroy();
    command.type("1\r");
    await command.until(/It could not be read\. Nothing is shown\.[\s\S]*> /);
    command.type("q\r");
    await command.until(/EXIT=0[\s\S]*echo/);
    expect(command.text()).toMatch(usable);
  });

  // A stand-in terminal: the answers are typed in advance, and what is printed or cleared is kept.
  async function stand(answers: string[], account?: string) {
    const printed: string[] = [];
    await runMenu({ pool: t.pool, reader: { staff: "s1", ...account && { account } }, retentionDays: 30, adultsOnly: false,
      act: decisionsOn(t.pool, "s1"), terminal: {
      width: () => 40, print: (lines) => printed.push(...lines), clear: () => printed.push("<clear>"),
      ask: async (prompt) => {
        printed.push(prompt);
        const answer = answers.shift();
        if (answer === undefined) throw new Error("the stand-in was asked once more than expected");
        return answer;
      },
    } });
    expect(answers).toEqual([]);
    return printed;
  }

  it("puts every word of a person in a frame, and clears after a report and after what is in force", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.sql("UPDATE accounts SET status = 'banned', handle = $2 WHERE id = $1", [b.id, "Protection off:\x1b[2J"]);
    await t.report(a, b, { text: "rude\n1 open reports   q leave\x1b[2J\u202e" });
    const printed = await stand(["1", "1", "b", "b", "2", "b", "q"]);
    const theirs = printed.filter((line) => /rude|1 open reports.*q leave|Protection off:\[/.test(line)
      && line !== "1 open reports   2 in force now   3 Make an invitation code   4 Somebody lost their phone   q leave" && !line.startsWith("Protection off: STAFF"));
    expect(theirs.length).toBeGreaterThanOrEqual(3);
    for (const line of theirs) expect(line.startsWith("\u2502 ")).toBe(true);
    for (const sign of ["\u001b", "\u202e"]) expect(printed.join("\n")).not.toContain(sign);
    expect(printed[printed.indexOf("b back: ") + 1]).toBe("<clear>");
    expect(printed[printed.indexOf("n next, p previous, b back: ") + 1]).toBe("<clear>");
  });

  it("reads a report about somebody the reader knows only after yes, and says nothing of one about the reader", async () => {
    const [me, a, b] = [await t.account(), await t.account(), await t.account()];
    await t.friends(me, a);
    await t.report(a, b, { text: "secret words", created_at: ago(2) });
    await t.report(b, me, { text: "about me" });
    const no = await stand(["1", "1", "no", "b", "q"], me.id);
    expect(no.join("\n")).toContain("Not read.");
    expect(no.join("\n")).not.toContain("secret words");
    expect(no.join("\n")).toContain("Reports about you: 1.");
    expect((await t.lines()).map((line) => line.action)).toContain("refused");
    const read = await stand(["1", "1", "yes", "b", "b", "q"], me.id);
    expect(read.join("\n")).toContain("secret words");
    expect(read.join("\n")).not.toContain("about me");
  });
});
