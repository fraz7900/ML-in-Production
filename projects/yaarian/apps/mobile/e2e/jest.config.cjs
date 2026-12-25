// The app's logic in plain Node, with Node's own fetch and WebSocket (T-041 S7 P12). Not part of `npm test`: the files here
// need a running backend and are started by scripts/e2e-practice-app.ts.
/* global module, require */
module.exports = {
  rootDir: "..",
  testEnvironment: "node",
  testMatch: ["<rootDir>/e2e/*.e2e.ts"],
  transform: { "^.+\\.[tj]sx?$": ["babel-jest", { presets: [require.resolve("babel-preset-expo")] }] },
  // babel-preset-expo turns `process.env` reads into an import of this ESM file.
  transformIgnorePatterns: ["/node_modules/(?!expo/virtual/)"],
  moduleNameMapper: {
    "^(react-native|expo-crypto|expo-secure-store)$": "<rootDir>/e2e/native.cjs",
  },
  testTimeout: 90_000,
};
