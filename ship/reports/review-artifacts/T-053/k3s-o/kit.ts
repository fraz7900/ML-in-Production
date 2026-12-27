// Shared by the probes of the K3s review (O). The people come from the staff tests' own fixtures.
import type { Pool } from "pg";

import { HttpError } from "@src/http.js";
import { decisionsOn, type Decisions } from "@src/staff/decisions.js";
import { runMenu } from "@src/staff/menu.js";
import type { readFixtures } from "@src/staff/test-read-fixtures.js";

if (process.env.YAARIAN_TEST_DATABASE !== "yaarian_k3so2_test") throw new Error("not the reviewer's database");

export type Fixtures = ReturnType<typeof readFixtures>;
export type Input = string | ((prompt: string, clear: () => void) => string | Promise<string>);
export const count = (page: string, sentence: string) => page.split(sentence).length - 1;
export const say = (name: string, value: unknown) =>
  process.stderr.write(`SAY ${name} | ${typeof value === "string" ? value : JSON.stringify(value)}\n`);

// A pool whose next connections fail or wait as told: "ok" passes on, "error" is not_shown, "busy" is a 503.
export function tapped(real: Pool) {
  const plan: string[] = [];
  const seen = { connects: 0 };
  const pool = { connect: async () => {
    seen.connects++;
    const next = plan.shift() ?? "ok";
    if (next === "error") throw new Error("Read failed");
    if (next === "busy") throw new HttpError(503, "internal");
    return real.connect();
  } } as unknown as Pool;
  return { pool, plan, seen };
}

export async function play(t: Fixtures, inputs: Input[], { pool = t.pool, account, width = () => 120, act, states }: {
  pool?: Pool; account?: string; width?: () => number; act?: Partial<Decisions>; states?: string[];
} = {}): Promise<string[]> {
  const screens: string[] = [];
  let page = "";
  const clear = () => { page = ""; };
  await runMenu({
    pool, reader: { staff: "s1", ...(account ? { account } : {}) }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
    act: { ...decisionsOn(pool, "s1"), ...act }, onDecision: (state) => { states?.push(state); },
    terminal: {
      width, clear, print: (lines) => { page += lines.join("\n") + "\n"; },
      ask: async (prompt) => {
        screens.push(page + prompt);
        const input = inputs.shift();
        if (input === undefined) throw new Error(`Unexpected question: ${prompt}\n${page}`);
        return typeof input === "string" ? input : input(prompt, clear);
      },
    },
  });
  if (inputs.length) throw new Error(`answers left: ${inputs.length}`);
  return screens;
}
// What the reader sees above the menu line, or the last line of any other page.
export const notice = (page: string) => page.includes("q leave")
  ? page.split("\n").filter((line) => !/^(Protection off|1 open reports|> )/.test(line)).join(" / ") || "-"
  : `[${page.split("\n").at(-1)}]`;
