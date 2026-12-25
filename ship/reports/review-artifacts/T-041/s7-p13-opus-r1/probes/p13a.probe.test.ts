// P13a: what "not sent" after 20 s means when the first create, whose reply was lost, did reach the server.
import { ask, event, failed, failedCreate, listed, of, req, run, timer, yes } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";

const doubt = [ask, failedCreate("no_answer"), timer("retry", 12), failedCreate("server"), timer("retry", 14), failedCreate("server", 15)] as never[];
const lists = [failed("list", "server"), timer("list", 20), failed("list", "server"), timer("unsure", 35)] as never[];

it("the way there: not sent, though the server may hold the request", () => {
  const done = run([...doubt, ...lists]);
  expect([done.state.phase, done.state.attempt!.unclear]).toEqual(["notSent", true]);
});

it("OPEN?: the yes comes by event after `not sent`: the call is joined", () => {
  const done = run([...doubt, ...lists, event(yes)]);
  process.stdout.write(`after the yes: ${done.state.phase}, joins ${of(done.effects, "join").length}\n`);
  expect(done.state.phase).toBe("joining");
});

it("OPEN?: the network is back after `not sent`: the list is read again", () => {
  const before = run([...doubt, ...lists]);
  const done = run([{ type: "online" } as never], before.state);
  process.stdout.write(`online after not sent: ${JSON.stringify(done.effects)}\n`);
  expect(of(done.effects, "readList").length).toBe(1);
});

it("the same yes while still unsure, then the list: joined (as before P13a)", () => {
  const done = run([...doubt, failed("list", "server"), event(yes), timer("list", 40), listed(yes, req({ id: `treq_${"9".repeat(22)}`, status: "closed", language: "en" as never }))] as never[]);
  expect(done.state.phase).toBe("joining");
});
