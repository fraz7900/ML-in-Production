/**
 * The ONE explicit native-capture switch (orchestrator note, D-004). The pinned WebRTC permission path can dispatch
 * native microphone acquisition after a late grant, and a JS promise guard at its return cannot prove the physical
 * microphone stays closed when a call is retired mid-acquisition. Until the app-local capture bridge is measured on
 * physical Android and iOS devices (acquisition fenced and revoked at the same serialized boundary, with native tests
 * observing the real source stop), capture stays OFF: the room connects listen-only and `connected` stays false.
 * Follow-up: flip this after the device measurement; both values are covered by tests.
 */
export const NATIVE_CAPTURE_ENABLED = false;
