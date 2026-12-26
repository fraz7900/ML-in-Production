// Edits my own probes only: N6 starts without N2's report; a new file measures how close the word must follow fg.
import { readFileSync, writeFileSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
let m = readFileSync(`${here}menu.probe.test.ts`, "utf8");
m = m.replace(`for (const way of ["us", "person"]) {`, `await k.sql("DELETE FROM reports");\n  for (const way of ["us", "person"]) {`);
writeFileSync(`${here}menu.probe.test.ts`, m);
const t = readFileSync(`${here}tty.probe.test.ts`, "utf8");
const head = t.slice(0, t.indexOf("// Typed in one go"));
writeFileSync(`${here}gap.probe.test.ts`, `${head}
// tmux run-shell-free: the word is sent \`gap\` ms after fg. Each gap twice.
for (const gap of [0, 0, 20, 20, 60, 60, 150, 150, 400]) it(\`T5 the word \${gap} ms after fg, window 100 to 60\`, async () => {
  const person = await k.people.person();
  await start();
  await lose(person.handle);
  key("C-z"); await until("Stopped"); await resize(60);
  key("fg", "Enter"); const at = Date.now(); await delay(gap); key("close", "Enter");
  const sent = Date.now() - at;
  await delay(700);
  say("T5", \`gap \${gap}, sent after \${sent} ms: \${await k.status(person.accountId)}\`);
});
it("T6 fg and the word at once at the question about a bio", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.sql("UPDATE accounts SET bio = 'I like long walks' WHERE id = $1", [b.accountId]);
  await k.sql(\`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
    VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days')\`, [newOpaqueId("rpt"), a.accountId, b.accountId]);
  await start();
  type("1"); await until("Number to open"); type("1"); await until("empty bio"); type("e"); await until("Type empty");
  key("C-z"); await until("Stopped"); await resize(18);
  key("fg", "Enter", "empty", "Enter"); await delay(1_200);
  const bio = (await k.sql("SELECT bio FROM accounts WHERE id = $1", [b.accountId]))[0].bio;
  say("T6", { bio, screen: screen() });
  expect(bio).not.toBe("");
});
`.replace(/^/, "").replace(`import { afterAll,`, `import { newOpaqueId } from "@yaarian/shared";\nimport { afterAll,`));
