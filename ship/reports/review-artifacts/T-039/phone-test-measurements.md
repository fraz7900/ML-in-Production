# What the phone test must record

## Sound and microphone (from the Opus review of #201, 2026-12-23)
1. **Start:** ms from start to the first filled output list, over at least 20 starts, the first after launch included. Above about 1 s is too close to the 2 s limit.
2. **Stop:** ms from stop to an empty list, and to the normal audio mode in `dumpsys`.
3. **Blocked calls:** the number of `audio_unavailable` failures, and whether the next call works. The target is 0.
4. **Background:** the result of pressing Home during a start.
5. **Headset:** the output list and the real route when a wired or Bluetooth headset is connected or removed.
6. **Microphone:** ms from End to no recording entry in `dumpsys`, also when ending during the publish. Not from `nativeMuted`: it is never true for the microphone on Android (F-T-039-449).
7. **Mute:** ms until the recording entry disappears, and until it is back after unmute.
8. **Earpiece:** speaker off in `dumpsys`, and what the person hears.

Between runs the app is force-stopped: after a reload of the JS during a call the new bridge cannot see the old audio session (F-T-039-448).

## Publishing and joining
9. **Publish:** ms from connected to published, on a slow network too; the limit is 8 s (F-T-039-185).
10. **Accept until listed (D-302, D-305):** from the accept (server clock) until LiveKit lists each person, both roles. Over the USB cable this shows only the phone's own share. Wi-Fi and mobile data need a test server reachable over `wss://`; the list of runs is in `t041-s4-rooms.md`, section 4.3.
