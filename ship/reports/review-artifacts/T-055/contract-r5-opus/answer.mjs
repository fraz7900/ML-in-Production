// Every prompt through the server's own way of making the opener (friends.ts of agent/T-051-j4b-server-in, its two functions
// taken from the branch), then through FriendRequestAnswer of this commit. And the answers that must be refused.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const DIST = new URL("../../projects/yaarian/packages/shared/dist/index.js", import.meta.url).href;
const { FriendRequestAnswer, INTRO_PROMPTS } = await import(DIST);
const server = execFileSync("git", ["show", "agent/T-051-j4b-server-in:projects/yaarian/services/backend/src/friends.ts"], { encoding: "utf8" });
const take = (start) => { const from = server.indexOf(start); if (from < 0) throw new Error(`no ${start}`); return server.slice(from, server.indexOf("\n}\n", from) + 3); };
const file = new URL("./server-part.mjs", import.meta.url);
writeFileSync(file, `import { FriendRequest, FriendshipOpener, INTRO_PROMPTS } from ${JSON.stringify(DIST)};\n${stripTypeScriptTypes(`${take("function openerOf(")}${take("export function requestView(")}`)}\nexport { openerOf };\n`);
const { openerOf, requestView } = await import(file);
if (!server.includes(`const asked = INTRO_PROMPTS[row.intro_prompt_id as IntroPromptId]?.kind === "question";`) || !server.includes("[row.sender, row.intro_prompt_id, row.intro_language, row.intro_interest] : [null, null, null, null]")) throw new Error("the insert changed");

const made = readFileSync(new URL("../../projects/yaarian/packages/shared/src/contracts.test.ts", import.meta.url), "utf8").split("\n").find((line) => line.startsWith("const id = "));
const id = new Function(`${made.replace(/: string/gu, "")}; return id;`)();
const [alice, bob] = [id("acct", "a"), id("acct", "b")];
const now = new Date("2026-12-26T09:00:00.123Z");
const answerOf = (prompt, table = INTRO_PROMPTS) => {
  const { placeholder } = table[prompt];
  const row = { id: id("freq", "r"), sender: alice, recipient: bob, intro_prompt_id: prompt, intro_language: placeholder === "language" ? "ur" : null, intro_interest: placeholder === "interest" ? "cricket" : null, status: "accepted", created_at: now, expires_at: now };
  const asked = table[prompt].kind === "question";
  const [opener_asked_by, opener_prompt_id, opener_language, opener_interest] = asked ? [row.sender, row.intro_prompt_id, row.intro_language, row.intro_interest] : [null, null, null, null];
  return { ...requestView(row), friendship: { id: id("fshp", "s"), friend: alice, friendHandle: "chai_lover", since: now.toISOString(), ...openerOf({ opener_asked_by, opener_prompt_id, opener_language, opener_interest }) } };
};
const say = (name, value) => { const out = FriendRequestAnswer.safeParse(value); console.log(out.success ? "takes  " : "refuses", name, out.success ? "" : out.error.issues.map((one) => `${one.path.join(".")} ${one.message}`).join("; ")); };
for (const prompt of Object.keys(INTRO_PROMPTS)) { const answer = answerOf(prompt); say(`${prompt} ${answer.introLanguage ?? answer.introInterest ?? ""} opener ${answer.friendship.opener ? "yes" : "no"}`, answer); }

// No question has a language or an interest today; the day one has, the same schema must hold it. The table is changed in memory only.
INTRO_PROMPTS.practise_language.kind = "question";
INTRO_PROMPTS.shared_interest.kind = "question";
for (const prompt of ["practise_language", "shared_interest"]) say(`${prompt}, if it were a question: opener ${answerOf(prompt).friendship.opener ? "yes" : "no"}`, answerOf(prompt));
const language = answerOf("practise_language");
const interest = answerOf("shared_interest");
const withOpener = (answer, change) => ({ ...answer, friendship: { ...answer.friendship, opener: { ...answer.friendship.opener, ...change } } });
say("must refuse: opener with another language", withOpener(language, { introLanguage: "hi" }));
say("must refuse: opener with another interest", withOpener(interest, { introInterest: "music" }));
say("must refuse: opener asked by the other", withOpener(answerOf("ask_tea"), { askedBy: bob }));
say("must refuse: another question", withOpener(answerOf("ask_tea"), { introPromptId: "ask_song" }));
