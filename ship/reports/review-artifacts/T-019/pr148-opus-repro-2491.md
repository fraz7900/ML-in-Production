# F-T-019-2491 reproduction (PR #148, head 36114cea)

The `not.toThrow(/0100007F|AC1301A0|0400A8C0|00000000/)` line in
`projects/yaarian/services/backend/src/webhook-stack-env.test.ts:112` does no work. Vitest's `toEqual` error `.message`
shortens arrays to `[ Array(N) ]`. The full values appear only in the separately printed diff. So the regex never sees any socket
code, with or without an address in it.

Steps (from projects/yaarian/services/backend, after `npm ci --ignore-scripts` in projects/yaarian):

1. Mutate `leakCodes` in `src/webhook-stack-env.ts` to leak the hex address:
   `` .map(({ proto, state, local }) => `${proto}:${state}:${local.address}`) ``
2. Delete line 109 (`expect(codes).toEqual(["tcp:01:27880", "udp:07:27882"]);`) so only the regex check guards.
3. `npx vitest run src/webhook-stack-env.test.ts` -> `Tests 30 passed (30)` (should have failed: the codes are now
   `tcp:01:0100007F`, `udp:07:0400A8C0`).
4. Replace line 112 with `expect(assertNoLeaks).toThrow(/ZZ_PROBE_NEVER/);` to print the message the regex sees:
   `Received: "expected [ Array(2) ] to deeply equal []"`.

Result: the address-free property is enforced ONLY by the exact equality on line 109 (which did go red under the mutation in step 1).
The regex line is dead.

Suggested failing test (replace line 112):

```ts
const failure = (() => { try { assertNoLeaks(); } catch (error) { return error as { message: string; actual?: unknown }; } })();
expect(JSON.stringify(failure?.actual)).toBe(JSON.stringify(codes)); // the printed value is the codes array
expect(codes.join(",")).not.toMatch(/[0-9A-F]{8}/); // no hex address in any code
```

Or just keep the exact-equality line and delete the regex line. Both files were restored after the run (`git diff` empty).
