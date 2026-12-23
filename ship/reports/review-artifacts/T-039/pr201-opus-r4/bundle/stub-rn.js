const t = (globalThis.touched = globalThis.touched || []);
module.exports = {
  get Platform() {
    return { OS: globalThis.runtimeOs };
  },
  PermissionsAndroid: {
    PERMISSIONS: { RECORD_AUDIO: "RA" },
    request: async () => {
      t.push("permission");
      return "granted";
    },
  },
  NativeModules: {},
};
