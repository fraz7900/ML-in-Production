// Review only: the faults that the builder's tests let pass, against my own probes in the real AppRoot.
const base = require("./jest.config.js");
const path = require("node:path");
const LEFT = ["u_lineAlways", "u_cardNotSilenced", "u_askedOnly", "u_noSubscribeCall", "u_noSubscribeAsked", "u_notLive", "u_textAtOnce", "u_lineInChatMissing", "u_registerNotLive", "i_storedInView", "i_fieldAlways", "i_textNotLive"];
module.exports = {
  projects: ["none", ...LEFT].map((fault) => ({
    ...base,
    displayName: fault,
    transform: Object.fromEntries(
      Object.entries(base.transform).map(([pattern, value]) =>
        [pattern, Array.isArray(value) && /faulty/.test(value[0]) ? [value[0], { ...value[1], fault }] : value]),
    ),
    roots: [__dirname],
    testMatch: ["**/t051-h11-opus-r1/*.probe.test.ts"],
    cacheDirectory: path.join(__dirname, "cache", `probe-${fault}`),
  })),
};
