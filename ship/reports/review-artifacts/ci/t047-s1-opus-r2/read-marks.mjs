import { existsSync, readFileSync } from "node:fs";

const round = (value) => Math.round(value * 10) / 10;
for (let n = 1; n <= 8; n++) {
  const file = `${import.meta.dirname}/marks-${n}.json`;
  if (!existsSync(file)) continue;
  const marks = JSON.parse(readFileSync(file, "utf8"));
  const clears = marks.filter(([kind]) => kind === "clear").map(([, at]) => at);
  const pushes = marks.filter(([kind]) => kind === "push");
  const rung = new Map(marks.filter(([kind]) => kind === "rung").map(([, at, id]) => [id, at]));
  const lateness = pushes.filter(([, , id]) => rung.has(id)).map(([, at, id]) => at - rung.get(id)).sort((a, b) => a - b);
  const before = pushes.filter(([, at]) => at < clears[0]);
  const polls = marks.filter(([kind]) => kind === "poll-done");
  const waited = polls.map(([, at, id]) => at - rung.get(id));
  console.log(JSON.stringify({
    n, calls: rung.size, pushes: pushes.length,
    pushAfterReplyMs: { min: round(lateness[0]), max: round(lateness.at(-1)) },
    lastEarlierPushBeforeFirstClearMs: round(clears[0] - before.at(-1)[1]),
    windowClearToPollDoneMs: clears.map((at, i) => round(polls[i][1] - at)),
    waitForPushMs: waited.map(round),
  }));
}
