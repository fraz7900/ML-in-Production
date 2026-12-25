// T-041 S7 P10a: the one question "may I use the microphone", before a request or a yes goes out.
import { createMicrophone, MICROPHONE_WAIT_MS } from "../src/practice/microphone";
import { elapse, FakeClock, settle } from "../test-support/callFakes";
import { deferred } from "../test-support/storageFakes";

function world() {
  const clock = new FakeClock();
  const phone = { background: false };
  const questions: ReturnType<typeof deferred<"granted" | "denied">>[] = [];
  const request = jest.fn(() => {
    const question = deferred<"granted" | "denied">();
    questions.push(question);
    return question.promise;
  });
  const microphone = createMicrophone({ request, inBackground: () => phone.background, setTimer: clock.setTimer });
  /** One caller, and what it was told so far. */
  const call = () => {
    const answers: boolean[] = [];
    void microphone().then((allowed) => answers.push(allowed));
    return answers;
  };
  return { clock, phone, questions, request, call };
}

describe("may I use the microphone", () => {
  it.each([["granted", true], ["denied", false]] as const)("the phone says %s", async (word, allowed) => {
    const t = world();
    const answers = t.call();
    t.questions[0]!.resolve(word);
    await settle();
    expect([answers, t.clock.pendingTimers()]).toEqual([[allowed], 0]);
  });

  it("is no when the question fails, and the next one is asked anew", async () => {
    const t = world();
    const first = t.call();
    t.questions[0]!.reject(new Error("no activity"));
    await settle();
    t.call();
    expect([first, t.request.mock.calls.length]).toEqual([[false], 2]);
  });

  it("puts one question at a time, whoever asks, and it answers them all", async () => {
    const t = world();
    const both = [t.call(), t.call()];
    t.questions[0]!.resolve("granted");
    await settle();
    expect([both, t.request.mock.calls.length]).toEqual([[[true], [true]], 1]);
  });

  it("never asks from the background", async () => {
    const t = world();
    t.phone.background = true;
    const answers = t.call();
    await settle();
    expect([answers, t.request.mock.calls.length, t.clock.pendingTimers()]).toEqual([[false], 0, 0]);
  });

  it("an answer that never comes is no after the limit; the question stays the one that is out", async () => {
    const t = world();
    const first = t.call();
    expect(MICROPHONE_WAIT_MS).toBe(60_000);
    await elapse(t.clock, MICROPHONE_WAIT_MS - 1);
    expect(first).toEqual([]);
    await elapse(t.clock, 1);
    expect(first).toEqual([false]);
    const second = t.call();
    t.questions[0]!.resolve("granted");
    await settle();
    expect([first, second, t.request.mock.calls.length]).toEqual([[false], [true], 1]);
  });
});
