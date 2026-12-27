/**
 * The ONE explicit native-capture switch (orchestrator note, D-004). On Android, `getUserMedia` opens no microphone;
 * the publish does (`GetUserMediaImpl.java:123-160, 238-279`, `audio_state.cc:136-164`). A JS promise guard at return
 * cannot prove the physical microphone stays closed when a call is retired mid-publish. Until the app-local capture
 * bridge is measured on physical Android and iOS devices (observing the real source stop), capture stays OFF: the room
 * connects listen-only and `connected` stays false. Follow-up: flip this after the device measurement; both values
 * are covered by tests.
 */
export const NATIVE_CAPTURE_ENABLED = false;
