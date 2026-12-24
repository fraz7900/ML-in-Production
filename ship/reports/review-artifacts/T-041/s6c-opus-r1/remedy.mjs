// Not a fault: the remedy recommended for F-T-041-2044, a time limit on the whole first yes, tried without changing a file.
export const FAULTS = {
  "yes-with-a-limit": { lane: "free", tests: ["src/talk/accept.test.ts"], edits: [["talk/accept.ts",
    "acceptWithinKeys(db, deliver, services, id, plain.requester, session))",
    "acceptWithinKeys(db, deliver, services, id, plain.requester, session), 3_000)"]] },
};
