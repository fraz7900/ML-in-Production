/* eslint-disable @typescript-eslint/no-require-imports -- Expo config plugins are CommonJS modules run by Node at prebuild */
/* global require, module */
/**
 * Local config plugin: Yaarian is audio-only, so the iOS camera usage string that
 * @config-plugins/react-native-webrtc always adds is removed. List this plugin BEFORE the webrtc plugin in
 * app.json: Expo runs the mods of later plugins first, so the earlier-listed removal runs last.
 */
const { withInfoPlist } = require("expo/config-plugins");

const UNUSED_KEYS = ["NSCameraUsageDescription"];

module.exports = function withoutUnusedIosUsageStrings(config) {
  return withInfoPlist(config, (mod) => {
    for (const key of UNUSED_KEYS) delete mod.modResults[key];
    return mod;
  });
};
