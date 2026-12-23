const t = (globalThis.touched = globalThis.touched || []);
t.push("load-webrtc");
module.exports = {
  mediaDevices: {
    getUserMedia: async () => {
      t.push("getUserMedia");
      return {
        getTracks: () => [
          { id: "t", kind: "audio", readyState: "live", enabled: true, muted: false, stop() {}, addEventListener() {}, removeEventListener() {} },
        ],
      };
    },
  },
};
