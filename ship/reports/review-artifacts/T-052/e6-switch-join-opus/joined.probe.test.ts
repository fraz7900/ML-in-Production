// Opus review of the switch-join: the mode `all` beside the file store's tables, sessions and the small clean of main.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { runSmallCleanOnce } from "../../projects/yaarian/services/backend/src/auth/small-clean.js";
import { eraseChatStep } from "../../projects/yaarian/services/backend/src/safety/erase/chat-step.js";
import { eraseConsentStep } from "../../projects/yaarian/services/backend/src/safety/erase/consent-step.js";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.js";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.js";
import { lastStepWorld } from "../../projects/yaarian/services/backend/src/safety/erase/test-last-step.js";

const BACKEND = fileURLToPath(new URL("../../projects/yaarian/services/backend", import.meta.url));

describe("the mode all beside main's newer tables", () => {
  const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
  const { sql, friends, remove } = world;

  const report = async (command: "check" | "dry-run", erasing: "off" | "all" = "all") => {
    const lines: string[] = [];
    const code = await runEraseCommand(world.pool, [command], (line) => lines.push(line), { erasing });
    return { code, text: lines.join("\n") };
  };
  const turn = async (mode: "off" | "chats" | "all") => {
    const words: string[] = [];
    const [{ era }] = await sql<{ era: string }>("SELECT era FROM consent_era") as [{ era: string }];
    const loop = createEraseLoop({ pool: world.pool, mode, consentEra: Number(era), warn: (word) => words.push(word) });
    await loop.tick();
    await loop.close();
    return words;
  };
  const clean = async () => {
    const words: string[] = [];
    await runSmallCleanOnce(world.pool, (word) => words.push(word));
    return words;
  };
  const addFile = (id: string, owner: string) => sql(`WITH b AS (INSERT INTO file_bytes VALUES ($1, '\\x61'))
    INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $2, 'trial', $1, 'd', 1)`, [id, owner]);
  const addDay = (owner: string) => sql(`INSERT INTO file_days
    VALUES ($1, 'trial', (statement_timestamp() AT TIME ZONE 'UTC')::date, 1)`, [owner]);
  const marks = async (id: string) => (await sql<{ profile: boolean; done: boolean }>(
    "SELECT profile_erased_at IS NOT NULL AS profile, erased_at IS NOT NULL AS done FROM accounts WHERE id = $1", [id]))[0];
  const files = async () => (await sql<{ id: string }>(
    "SELECT f.id FROM files f JOIN file_bytes b ON b.file_id = f.id ORDER BY 1")).map(({ id }) => id);
  // Every row of every table that names this person, as text.
  async function everything(id: string) {
    const found: Record<string, unknown> = {};
    for (const { name } of await sql<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = current_schema() ORDER BY 1")) {
      const rows = await sql(`SELECT t::text AS row FROM ${name} t WHERE strpos(t::text, $1) > 0 ORDER BY 1`, [id]);
      if (rows.length) found[name] = rows;
    }
    return found;
  }

  beforeAll(async () => {
    for (const table of ["files", "file_days"]) {
      await sql(`ALTER TABLE ${table} DROP CONSTRAINT ${table}_kind`);
      await sql(`ALTER TABLE ${table} ADD CONSTRAINT ${table}_kind CHECK (kind = 'trial')`);
    }
  });

  it("neither deletes nor stamps past a file, a day counter or a session, and leaves everybody else alone", async () => {
    const [gone, friend] = await world.two();
    const [near, far] = await world.two();
    await friends(gone, friend);
    await friends(near, far);
    for (const [id, who] of [["file_gone", gone], ["file_near", near]] as const) {
      await addFile(id, who.accountId);
      await addDay(who.accountId);
    }
    await remove(gone);
    // The friend requests of the four end long ago for the deleted person only.
    await sql(`UPDATE friend_requests SET created_at = created_at - interval '900 hours',
      expires_at = expires_at - interval '900 hours' WHERE sender = $1 OR recipient = $1`, [gone.accountId]);
    const bystanders = async () => [await everything(near.accountId), await everything(far.accountId)];
    const before = await bystanders();
    expect(Object.keys(before[0]!)).toEqual(expect.arrayContaining(["accounts", "files", "file_days", "sessions",
      "friendships", "consents", "calls", "messages", "friend_requests"]));

    // `off` and `chats` touch nothing but the ended chat.
    await turn("off");
    expect((await sql("SELECT 1 FROM friendships WHERE chat_erased_at IS NOT NULL")).length).toBe(0);
    await turn("chats");
    expect((await sql("SELECT 1 FROM friendships WHERE chat_erased_at IS NOT NULL")).length).toBe(1);
    expect(await marks(gone.accountId)).toEqual({ profile: false, done: false });

    await clean(); // the receipt's hash goes: only files, a counter and later a session are left
    for (let i = 0; i < 3; i++) await turn("all");
    expect(await marks(gone.accountId)).toEqual({ profile: true, done: false });
    expect(Object.keys(await everything(gone.accountId)).sort())
      .toEqual(["account_erasures", "accounts", "file_days", "files"]);
    expect(await files()).toEqual(["file_gone", "file_near"]);
    let dry = await report("dry-run");
    expect(dry.text).toContain("kind=finished accounts=0 after_the_others=1");
    const late = await report("check");
    expect(late.text).toContain("kind=accounts due=1 late=1");
    expect(late.code).toBe(1);

    // The file goes by main's small clean, whatever ERASING is; the counter of today still holds the account.
    await sql("UPDATE files SET removed_at = now() - interval '49 hours' WHERE id = 'file_gone'");
    expect(await clean()).toEqual([]);
    expect(await files()).toEqual(["file_near"]);
    await turn("all");
    expect(await marks(gone.accountId)).toEqual({ profile: true, done: false });

    // A session alone holds it too.
    await sql("INSERT INTO sessions VALUES ('held_by_an_upload', $1, now() + interval '1 day')", [gone.accountId]);
    await sql("UPDATE file_days SET day = day - 3 WHERE owner_id = $1", [gone.accountId]);
    await clean();
    expect(await sql("SELECT 1 FROM file_days WHERE owner_id = $1", [gone.accountId])).toEqual([]);
    await turn("all");
    expect(await marks(gone.accountId)).toEqual({ profile: true, done: false });
    await sql("DELETE FROM sessions WHERE token_hash = 'held_by_an_upload'");

    // Now the dry run counts exactly what the next turn does.
    dry = await report("dry-run");
    expect(dry.text).toContain("kind=finished accounts=1 after_the_others=0");
    expect(dry.text.match(/=[1-9]\d*(?= |$)/gm)).toEqual(["=1"]);
    expect(await turn("all")).toEqual(["erase_late"]); // asked before the work of the same turn
    expect(await marks(gone.accountId)).toEqual({ profile: true, done: true });
    expect(await sql("SELECT id FROM accounts WHERE erased_at IS NOT NULL")).toEqual([{ id: gone.accountId }]);
    expect(await turn("all")).toEqual([]);
    expect((await report("check")).text).toMatch(/result=ok$/);
    expect(await bystanders()).toEqual(before);
  });

  it("starts with neither files on nor another word for all, whatever the other switch says", () => {
    const run = (file: string, extra: Record<string, string>, ...args: string[]) => {
      const { status, stdout, stderr } = spawnSync(process.execPath, ["--import", "tsx", file, ...args], {
        cwd: BACKEND, encoding: "utf8", timeout: 30_000,
        env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: "postgres://u:p@127.0.0.1:1/none",
          REDIS_URL: "redis://127.0.0.1:1", PORT: "0", ...extra } });
      return { status, stdout, stderr };
    };
    const limits = { FILES_MAX_TOTAL_MB: "100", FILES_MAX_EVIDENCE_MB: "10" };
    const refused = (stderr: string) => ({ status: 1, stdout: "", stderr: `${stderr}\n` });
    for (const ERASING of ["off", "chats", "all"]) {
      expect(run("src/index.ts", { ERASING, FILES: "on", ...limits })).toEqual(refused("files_not_built"));
    }
    expect(run("src/index.ts", { ERASING: "all", FILES: "on" })).toEqual(refused("files_limit_setting_required"));
    expect(run("src/index.ts", { ERASING: "All" })).toEqual(refused("startup_failed"));
    expect(run("src/safety/erase/main.ts", { ERASING: "all", FILES: "on", ...limits }, "check"))
      .toEqual(refused("settings_invalid"));
    expect(run("src/safety/erase/main.ts", { ERASING: "All" }, "check")).toEqual(refused("settings_invalid"));
  });
});
