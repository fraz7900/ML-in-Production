import { watchWalk } from "../test-support/lookWalk";

const walk = watchWalk("light");
// Loaded here, after the phone is set: it registers the walk's own tests in this file.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- `requireActual` would pass the watched `startApp` by
require("./walk.test");

afterAll(() => {
  expect(walk.looked()).toBeGreaterThan(20);
  expect([...walk.seen]).toEqual([]);
});
