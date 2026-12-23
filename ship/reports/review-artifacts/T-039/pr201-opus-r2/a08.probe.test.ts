/** Round 2: mutant A08 (`stop` ignores a failed stopAudioSession) is not "still fails closed" when nothing was started. GREEN on the head. */
import { createAndroidAudioBridge } from "../src/calls/androidAudioBridge";

test("F-T-039-483 stopAudioSession throws and nothing was started: not confirmed", async () => {
  const never = async (): Promise<never> => Promise.reject(new Error("bridge"));
  const bridge = createAndroidAudioBridge({
    session: { configureAudio: never, startAudioSession: never, stopAudioSession: never, getAudioOutputs: async () => [], selectAudioOutput: never },
  });
  expect((await bridge.stop()).applied).toBe(false);
});
