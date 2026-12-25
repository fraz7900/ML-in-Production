// T-041 S7 P3e: the promises of the asker's machine over fixed random runs. A broken one is listed with its first seed.
import { simulate } from "../test-support/askSim";

it("keeps its promises in 400 runs", () => {
  const broken = new Map<string, number>();
  const happened = new Map<string, number>();
  for (let seed = 1; seed <= 400; seed += 1) simulate(seed, broken, happened);
  expect(Object.fromEntries(broken)).toEqual({});
  // The runs must reach what the promises are about.
  expect([...happened.keys()].sort()).toEqual(["End", "join", "notSent"]);
});
