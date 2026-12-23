Independent expectations before reading code, 44544cf3
From harness §4/6, locked line v1, brief and fix1, D-440.

Strict prefix and complete bounded JSON. Count only invalid prefixed messages, retain no raw text. Deduplicate retransmissions. Sequence n determines order, local t never falls, no splicing across restarts or calls. More than three missing within either call prevents PASS. Compare intervals only within the same clock. Unknown Android grammar or incomplete evidence cannot prove absence. Identify active unsilenced recording by exact package, independently of unrelated recordings.

For all required participants, FAIL on a demonstrated violation, UNKNOWN on insufficient proof, otherwise PASS. A failure elsewhere survives missing evidence. Explain each rule in plain words and numbers without guessing what happened.
1. One uninterrupted connected interval per phone, no lost phase. Both at least 298 s and longest at least 300 s. Separate live second call.
2. At least 48 distinct known periodic observations per phone per direction, all known tcp 17881. One contrary known value fails even among unknowns.
3. Both counters grow in each 15 s span including boundaries. A fall or unprovable gap is unknown. A short pause may recover. Null can be bridged only by proof within the window. Each phone has a live hear tap in its first and last minute with received energy growth per D-440 and fix1. Extra taps should not erase proof. Tone case also needs clear speaking versus quiet levels.
4. In-call evidence of recording, communication mode, speaker off on each phone. Known mic false fails. Missing evidence cannot stand in for any of these.
5–6. End and then Block on distinct live calls, matching ends and recording gone with normal mode on both phones by 4.5 s after tap. Use bounded dump intervals, no gaps or pre-tap proof. Require refusal after Block.
7. Both mics remain off through 10 s after each call. A restart of recording during that interval defeats this even if off again by the last sample.

Watch late delivery, repeated taps, phase order, uneven call lengths and the tension between using the next energy sample and excluding post-end readings.
