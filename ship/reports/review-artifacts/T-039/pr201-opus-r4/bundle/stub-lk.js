const t = (globalThis.touched = globalThis.touched || []);
t.push("load-livekit");
let out = [];
module.exports = {
  AudioSession: {
    configureAudio: async () => void t.push("configure"),
    startAudioSession: async () => {
      t.push("start");
      out = ["earpiece"];
    },
    stopAudioSession: async () => {
      t.push("stop");
      out = [];
    },
    getAudioOutputs: async () => out,
    selectAudioOutput: async () => void t.push("route"),
  },
};
