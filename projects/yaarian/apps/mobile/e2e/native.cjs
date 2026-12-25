// The few native things the logic under test reaches. No screen is drawn.
/* global module, require */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { randomUUID } = require("node:crypto");

module.exports = {
  AppState: { currentState: "active" },
  Platform: { OS: "ios", select: (choices) => choices.ios ?? choices.default },
  randomUUID,
};
