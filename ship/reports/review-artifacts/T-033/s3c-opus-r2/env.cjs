/** jsdom with Node's own fetch classes, so real React (react-dom) can mount the real AppRoot. */
const { TestEnvironment } = require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/node_modules/jest-environment-jsdom");

module.exports = class extends TestEnvironment {
  async setup() {
    await super.setup();
    Object.assign(this.global, { Response, Request, Headers, TextEncoder, TextDecoder, AbortController, AbortSignal, setImmediate, clearImmediate, WeakRef });
    this.global.IS_REACT_ACT_ENVIRONMENT = true;
    this.global.gc = globalThis.gc;
  }
};
