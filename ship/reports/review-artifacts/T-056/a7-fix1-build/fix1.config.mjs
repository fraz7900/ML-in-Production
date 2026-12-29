// The faults of repair pass 1, one at a time, named by FAULT. Each says when it is loaded and fails when its text
// is not found exactly once. Most are the Opus reviewer's.
const GIVE = "/src/files/give.ts";
const FREE_LINE = 'over.addEventListener("abort", () => { clearTimeout(cut); free(); }, { once: true });';
const SIZE = "ANSWER_BASE_MS + (row?.bytes.length ?? 0) / LEAST_BYTES_PER_MS";
const FAULTS = {
  namedPart: [GIVE, 'app.get("/v1/files/*"', 'app.get("/v1/files/:fileId"',
    '(request.params as { "*": string })["*"]', "(request.params as { fileId: string }).fileId"],
  shortWindow: ["/src/limits.ts", "filesStranger: 3_600", "filesStranger: 60"],
  connectionHeldWhileSending: [GIVE, "return (await files.query<Row>(sql, [account, id])).rows[0];",
    'const c = await files.connect(); try { return (await c.query<Row>(sql, [account, id])).rows[0]; } finally { if (over.aborted) c.release(); else over.addEventListener("abort", () => c.release(), { once: true }); }',
    "async function read(account: string, id: string)", "async function read(account: string, id: string, over: AbortSignal)",
    "await read(account, id.data)", "await read(account, id.data, over)"],
  tenKilobytes: [GIVE, "LEAST_BYTES_PER_MS = 20;", "LEAST_BYTES_PER_MS = 10;"],
  timeFromQuestion: [GIVE, "const free = await place(account, over);",
    "const free = await place(account, over); const began = Date.now();", SIZE, `${SIZE} - (Date.now() - began)`],
  cutNotTakenBack: [GIVE, "clearTimeout(cut); free();", "free();"],
  personKeptWhenServerFull: [GIVE, "    } catch (error) {\n      mine();\n      throw error;", "    } catch (error) {\n      throw error;"],
  serverWaitIgnoresLeaving: [GIVE, 'server.acquire("server", over, deadline)', 'server.acquire("server", new AbortController().signal, deadline)'],
  listGrows: [GIVE, "    waiting.delete(end);\n", ""],
  signInOutsideAdmit: [GIVE, "await admit(reply, () => viewer(pool, request))", "await viewer(pool, request)"],
  firstLimitOpenWhenAway: [GIVE, 'await rate.check("fileQuestions", account);',
    'await rate.check("fileQuestions", account).catch((e: HttpError) => { if (e.status !== 503) throw e; });'],
  secondLimitOpenWhenAway: [GIVE, 'await rate.check(row.quota === "stranger" ? "filesStranger" : "filesFriend", account);',
    'await rate.check(row.quota === "stranger" ? "filesStranger" : "filesFriend", account).catch((e: HttpError) => { if (e.status !== 503) throw e; });'],
  friendOneWay: [GIVE, " OR (s.account_b = $1 AND s.account_a = f.owner_id)", ""],
  endedFriendship: [GIVE, "s.removed_at IS NULL\n        AND ", ""],
  nameInHeader: [GIVE, ".type(types.get(row.kind)!)", '.header("x-file-kind", row.kind).type(types.get(row.kind)!)'],
};

const name = process.env.FAULT;
if (!FAULTS[name]) throw new Error(`unknown fault ${name}`);
const [target, ...pairs] = FAULTS[name];

export default {
  plugins: [{
    name: "fault",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(target)) return undefined;
      let changed = code;
      for (let i = 0; i < pairs.length; i += 2) {
        if (changed.split(pairs[i]).length !== 2) throw new Error(`fault ${name}: text not found exactly once`);
        changed = changed.replace(pairs[i], () => pairs[i + 1]);
      }
      process.stderr.write(`FAULT LOADED ${name}\n`);
      return { code: changed, map: null };
    },
  }],
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
};
