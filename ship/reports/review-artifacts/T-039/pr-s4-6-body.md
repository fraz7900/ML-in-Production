test(yaarian): T-039 S4.6 a slow link for the phone tests (D-324)

Stacked on #204. Two new files in `projects/yaarian/scripts/`; no existing file and no package changes.

## What it does
`phone-test-delay.ts` forwards TCP from 127.0.0.1 to 127.0.0.1 and can delay the bytes, limit their rate and hold them. It refuses any other address and settings of a wrong type. It writes nothing of the traffic (sign-in keys, room tokens); its only output is one fixed line if a connection cannot be accepted.

`startDelay({ ports: [{ listenPort, targetPort }, ...], delayMsPerDirection?, bytesPerSecondPerDirection?, handshakeDelay?, maxBufferedBytes? })` returns `{ ports, set, hold, close }`. **One instance is one phone's radio link**, over all its ports.

- **D-324's numbers are round trips.** Use `fromRoundTrip(300)`, which gives 150 ms per direction.
- **Handshake (on by default).** The first bytes towards the target on a new connection wait one round trip more.
- **Rate limit.** One per direction for all ports and connections, which take turns in pieces of 1/20 s. A message of n bytes never arrives sooner than n / rate. Measured: 80,000 bytes at 16,000 bytes/s took 5,044 ms (ideal 5,000).
- **Hold.** The model is a dead link: whatever had not arrived when the hold began, or is sent during it, sets out when it ends and takes its full delay from then, and an unfinished handshake starts over. A new hold is accepted when the last one is over. With a rate limit, the time that pieces had booked before the hold is booked again from its end, in the same order, so a hold shorter than a piece costs its time too.
- **Change settings only between two measurements, with no traffic running.** A rate that is **raised** while traffic is running makes the link look better than it is, by up to about one delay (about half a second measured, up to about one second possible).
- **Settings around a hold.** What had not arrived takes the rate that holds when it sets out again, also when it is changed just before the hold or during it. A connection cut off during a hold costs the others nothing. A delay lowered around a hold does not reach waiting bytes that have no booking yet, and with a rate limit a hold on a quiet link keeps the link busy for one old delay: both make it look worse than it is, the safe direction.
- **Memory.** About 1 MiB per direction per connection waits in the program, then the sender is paused. Above that, a body takes longer than one delay (5 MB at 150 ms: about 760 ms). For the messages of a call this does not matter.

## What it does not imitate
- Packet loss, TCP slow start, name lookup, radio wake-up, UDP, address translation, IPv6.
- **TLS.** A real `wss` connection costs at least one more round trip for every new connection.
- A measurement through it can show that 30 seconds is too short, never that it is long enough.

## Reading the numbers
- **Estimate from the code, not measured:** from the server's accept until a person is listed, each side needs about three round trips, one of them the handshake of LiveKit's signalling socket. TLS would add about one more.
- **Sound over 17881 falls behind** when the rate limit is below what the sound needs; the delay then keeps growing.
- **Resets** and a refused target reach the other end as a reset, without delay, also during a hold, and waiting bytes are lost. "At once" holds only while the program is still reading: with a full buffer the other end can learn of it seconds later.

## What S4.4 needs to change in `phone-call-test.ts` (step 5, "map ports", about lines 300-315)
1. For each phone, one instance:
   `const slow = await startDelay({ ports: [Number(backendBase.port), 17880, 17881].map((targetPort) => ({ listenPort: 0, targetPort })), ...fromRoundTrip(roundTripMs) });`
2. Push `() => slow.close()` onto `innerCleanup` before that phone's ports are mapped.
3. In `addReverseMapping`, the host port is `slow.ports[0]` for 3000, `slow.ports[1]` for 17880 and `slow.ports[2]` for 17881. Port 8081 (Metro) stays direct.
4. For a hold, call `slow.hold(seconds)` on each phone's instance.

## Tests
`cd projects/yaarian && node_modules/.bin/tsx --test scripts/phone-test-delay.test.ts` (about 17 s). GitHub typechecks and lints these files but does not run the tests in `scripts/`.

## Dependency report
No package added or changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
