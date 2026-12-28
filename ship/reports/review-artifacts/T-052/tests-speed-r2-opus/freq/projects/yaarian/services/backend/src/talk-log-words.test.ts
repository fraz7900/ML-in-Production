// T-041 S6a0 (design section 12, test 2): each new word reaches the written log line, and nothing about a person does.
import { TalkRefusalCode } from "@yaarian/shared";
import { describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { HttpError } from "./http.js";
import { createLogging } from "./logging.js";

const PERSON = "/acct_private_person?email=a@b.co";

async function through(error: HttpError) {
  const lines: string[] = [];
  const app = buildApp({ log: (line) => lines.push(line) });
  app.get("/refuse/:who", async () => { throw error; });
  try {
    const reply = await app.inject(`/refuse${PERSON}`);
    await expect.poll(() => lines.length).toBe(1);
    return { status: reply.statusCode, body: reply.json<unknown>(), line: JSON.parse(lines[0]!) as unknown };
  } finally {
    await app.close();
  }
}
const logged = (status: number, error: string) =>
  ({ method: "GET", route: "/refuse/:who", status, duration: expect.any(Number), error });

describe("the words of asking for a practice call", () => {
  it.each(TalkRefusalCode.options)("%s arrives as body and as log word", async (word) => {
    expect(await through(new HttpError(409, word))).toEqual({ status: 409, body: { error: word }, line: logged(409, word) });
  });

  it("talk_insert_met_row stands in the log only", async () => {
    expect(await through(new HttpError(503, "internal", false, "talk_insert_met_row")))
      .toEqual({ status: 503, body: { error: "internal" }, line: logged(503, "talk_insert_met_row") });
  });

  it.each(["ring_sweep_failed", "talk_sweep_failed", "talk_delete_failed"] as const)("%s is the whole line of its warning", (code) => {
    const lines: string[] = [];
    createLogging((line) => lines.push(line)).warnNotice(code);
    expect(lines).toEqual([`{"error":"${code}"}\n`]);
  });
});
