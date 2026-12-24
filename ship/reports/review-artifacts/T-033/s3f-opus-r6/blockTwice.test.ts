/** Run 910 of random.test.ts, made short: the box forgets with Close that its Block is still on its way. */
import { listen, open } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

beforeEach(() => {
  jest.useFakeTimers();
  listen();
});
afterEach(() => void jest.useRealTimers());

test("N910 Try again, Close, another Block fails: the box does not send its Block a second time meanwhile", async () => {
  const w = await open();
  await w.press("Sam");
  await w.press("Block");
  await w.answer(0, "lost");
  await w.press("Back");
  await w.press("Try again"); // 1: the box's Block, hangs
  await w.press("Close");
  await w.press("Sam");
  await w.press("Block"); // 2
  await w.answer(2, "lost");
  await w.press("Back");
  await w.press("Try again");
  process.stdout.write(`\n[N910] ${w.sent.map((item) => `${item.kind} ${item.state}`).join(", ")}\n`);
  expect(w.sent.filter((item) => item.state === "open")).toHaveLength(1);
  await w.close();
});
