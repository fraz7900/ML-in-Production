// Asks /readyz four times a second from a process of its own, and gives all answers at the end.
const [port, time] = process.argv.slice(2).map(Number);
const got = [];
const until = performance.now() + time;
const waiting = [];
while (performance.now() < until) {
  const from = performance.now();
  waiting.push(fetch(`http://127.0.0.1:${port}/readyz`).then(async (answer) => { await answer.text(); return answer.status; }, () => 0)
    .then((status) => { got.push({ at: from, status, took: Math.round(performance.now() - from) }); }));
  await new Promise((resolve) => setTimeout(resolve, 250));
}
await Promise.all(waiting);
process.send(got.sort((a, b) => a.at - b.at), () => process.exit(0));
