test(yaarian): T-039 S4.6 a slow link for the phone tests (D-324)

Stacked on #204. Two new files in `projects/yaarian/scripts/`; no existing file and no package changes.

## What it does
`phone-test-delay.ts` forwards TCP from 127.0.0.1 to 127.0.0.1 and can delay the bytes, limit their rate and hold them once. It refuses any other address. It writes nothing of the traffic (sign-in keys, room tokens); its only output is one fixed line if a connection cannot be accepted.

`startDelay({ listenPort, targetPort, delayMsPerDirection?, bytesPerSecondPerDirection?, handshakeDelay?, maxBufferedBytes? })` returns `{ port, set, hold, close }`.

- **D-324's numbers are round trips.** Use `fromRoundTrip(300)`, which gives 150 ms per direction.
- **Handshake (on by default).** The first bytes towards the target on a new connection wait one round trip more. `handshakeDelay: false` switches it off.
- **Rate limit.** One per direction, shared by the connections of one `startDelay`. It is approximate (slices of 1/20 s).
- **Hold.** Stops both directions for N seconds, once for each `startDelay`; a second call throws.
- **Resets** and a refused target reach the other end as a reset, at once, also during a delay or hold. Bytes still waiting are then lost.
- **Memory.** About 1 MiB per direction per connection waits in the program, then the sender is paused.

## What it does not imitate
Packet loss, TCP slow start, name lookup and TLS. Also radio wake-up, UDP, address translation and IPv6. A measurement through it can show that 30 seconds is too short, never that it is long enough.

## What S4.4 needs to change in `phone-call-test.ts` (step 5, "map ports", about lines 300-315)
1. For each phone, and each of the ports 3000, 17880 and 17881: `const slow = await startDelay({ listenPort: 0, targetPort: hostPort, ...fromRoundTrip(roundTripMs) })`. One instance per phone, so that the phones do not share a rate limit.
2. Push `() => slow.close()` onto `innerCleanup` before mapping.
3. Map with `addReverseMapping(adb, phone, phonePort, slow.port, deps.execAdb)`. Port 8081 (Metro) stays direct.
4. To hold, call `hold(seconds)` on every instance.

## Tests
`cd projects/yaarian && node_modules/.bin/tsx --test scripts/phone-test-delay.test.ts` (about 7 s). GitHub typechecks and lints these files but does not run the tests in `scripts/`.

## Dependency report
No package added or changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
