// F-T-055-435 judged from my own base e1f56197: is a "Now the bio has other text." beside a fresh page without a bio older than it?
import { expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";

import { kit, say } from "./old/m/s/kit.js";

it("the bio changes under the word, and is emptied between the sentence and the page", async () => {
  const k = await kit();
  try {
    const [a, b] = [await k.people.person(), await k.people.person()];
    await k.report(a, b);
    const put = (bio: string) => k.people.send("PUT", "/v1/me/profile", b, { languages: ["en"], interests: ["music"], bio });
    await put("Initial text");
    let connections = -1;
    // After the word: the decision, the state after it, then the page. The bio is emptied before the page is read.
    const pool = { connect: async () => {
      if (connections >= 0 && ++connections === 3) await k.sql("UPDATE accounts SET bio = '' WHERE id = $1", [b.accountId]);
      return k.command.connect();
    } };
    const out = await k.stand(["1", "1", "e", async () => { await put("Changed text"); connections = 0; return "empty"; }, "b", "b", "q"],
      { pool: pool as never, act: decisionsOn(pool as never, "s1") });
    const page = out.join("\n").split("<clear>").filter((one) => one.includes("Bio now")).at(-1)!;
    const said = page.split("\n").filter((line) => /[Bb]io now|Now the bio|meanwhile/.test(line));
    say("435", said);
    expect(connections).toBeGreaterThan(2);
    expect(said.join(" ")).not.toMatch(/Now the bio has other text/);
  } finally {
    await k.close();
  }
});
