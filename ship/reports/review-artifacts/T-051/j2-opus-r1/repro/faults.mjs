// Each: the file under services/backend/src, the text that stands there once, what is planted, and the tests asked.
// `reads`: the same for a file that is read as text.
const CREATE = "    if (!config.FRIEND_CALLS_ENABLED) throw new HttpError(409, \"conflict\");\n";
const GATE = "  if (!services.config.FRIEND_CALLS_ENABLED) return { eligible: false, reason: \"kind_disabled\" };\n";
const PRACTICE = "  if (call.kind === \"practice\") return practiceDecision(db, stage, call, context);\n";
const OFF = ["calls-off.test.ts"];
const LIST = ["settings-list.test.ts"];
export const FAULTS = {
  "create-check-gone": { edits: [["calls/routes.ts", CREATE, ""]], tests: OFF },
  "create-check-before-rate": { edits: [["calls/routes.ts", `    await rate.check("calls", me);\n`, ""],
    ["calls/routes.ts", CREATE, `${CREATE}    await rate.check("calls", me);\n`]], tests: OFF },
  "create-check-behind-a-pair-read": { edits: [["calls/routes.ts", CREATE,
    `    await services.pool.query("SELECT 1 FROM friendships WHERE id = $1", [friendshipId]);\n${CREATE}`]], tests: OFF },
  "accept-check-gone": { edits: [["calls/routes.ts", "if (action === \"accept\" && call.kind === \"friend\" && !config.FRIEND_CALLS_ENABLED) {", "if (false) {"]], tests: OFF },
  "accept-check-for-every-kind": { edits: [["calls/routes.ts", "if (action === \"accept\" && call.kind === \"friend\" && !config.FRIEND_CALLS_ENABLED) {",
    "if (action === \"accept\" && !config.FRIEND_CALLS_ENABLED) {"]], tests: [...OFF, "talk/accept.test.ts"] },
  "every-action-refused": { edits: [["calls/routes.ts", "if (action === \"accept\" && call.kind === \"friend\" && !config.FRIEND_CALLS_ENABLED) {",
    "if (call.kind === \"friend\" && !config.FRIEND_CALLS_ENABLED) {"]], tests: OFF },
  "room-check-gone": { edits: [["calls/routes.ts", "    if (fresh.kind === \"friend\" && !services.config.FRIEND_CALLS_ENABLED) return { call: fresh };\n", ""]], tests: OFF },
  "room-check-for-every-kind": { edits: [["calls/routes.ts", "    if (fresh.kind === \"friend\" && !services.config.FRIEND_CALLS_ENABLED) return { call: fresh };\n",
    "    if (!services.config.FRIEND_CALLS_ENABLED) return { call: fresh };\n"]], tests: [...OFF, "talk/accept.test.ts", "rooms-s4.test.ts"] },
  "missed-push-stays": { edits: [["calls/routes.ts", "  if (!services.config.FRIEND_CALLS_ENABLED) return;\n", ""]], tests: OFF },
  "eligibility-check-gone": { edits: [["rooms/eligibility.ts", GATE, ""]], tests: OFF },
  "eligibility-check-before-practice": { edits: [["rooms/eligibility.ts", PRACTICE, GATE.replace("  if (!", "  if (!") + PRACTICE],
  ], tests: [...OFF, "rooms-kind.test.ts", "rooms-s4.test.ts"] },
  "loop-line-gone": { edits: [["calls/must-end.ts", "      UNION ALL SELECT 4, 'staff', NULL WHERE c.kind = 'friend' AND NOT $3::boolean\n",
    "      UNION ALL SELECT 4, 'staff', NULL WHERE $3::boolean IS NULL\n"]], tests: OFF },
  "loop-ends-practice-too": { edits: [["calls/must-end.ts", "WHERE c.kind = 'friend' AND NOT $3::boolean", "WHERE NOT $3::boolean"]], tests: OFF },
  "loop-ends-friends-always": { edits: [["calls/must-end.ts", "WHERE c.kind = 'friend' AND NOT $3::boolean", "WHERE c.kind = 'friend' AND $3::boolean IS NOT NULL"]],
    tests: [...OFF, "calls-must-end.test.ts"] },
  "unsaid-is-on": { edits: [["config.ts", "calls === undefined ? allowLocalDev : calls === \"true\"", "calls === undefined ? true : calls === \"true\""]], tests: OFF },
  // Not a fault: the consent tests with friend calls off. Their pushes to the friend still come.
  "consent-while-off": { edits: [["config.ts", "calls === undefined ? allowLocalDev : calls === \"true\"", "calls === undefined ? false : calls === \"true\""]],
    tests: ["consent-notice.test.ts", "account-created-at-privacy.test.ts"] },
  "false-is-on": { edits: [["config.ts", "calls === undefined ? allowLocalDev : calls === \"true\"", "calls === undefined ? allowLocalDev : true"]], tests: [...OFF, ...LIST] },
  "a-new-route": { edits: [["profiles.ts", "app.get(\"/v1/catalog\"", "app.post(\"/v1/ring-everybody\", async () => ({}));\n  app.get(\"/v1/catalog\""]], tests: OFF },
  "webhook-tells-a-token": { edits: [["rooms/webhook.ts", "  app.post(WEBHOOK_PATH,", "  app.post(\"/internal/new\", async () => ({}));\n  app.post(WEBHOOK_PATH,"]], tests: OFF },
  "talk-request-rings": { edits: [["talk/routes.ts", "    await rate.check(\"talkRequests\", session.accountId);",
    "    await rate.check(\"talkRequests\", session.accountId);\n    services.delivery.event([session.accountId], { type: \"call.ringing\" } as never);"]], tests: OFF },
  "readme-misses-one": { edits: [], reads: [["backend/README.md", "| `FRIEND_CALLS_ENABLED` | staging |", "| - | staging |"]], tests: LIST },
  "readme-wrong-default": { edits: [], reads: [["backend/README.md", "| `WARMUP_MIN_AGE_HOURS` | optional | `24` |", "| `WARMUP_MIN_AGE_HOURS` | optional | `12` |"]], tests: LIST },
  "readme-default-in-words": { edits: [], reads: [["backend/README.md", "| `INVITATION_REQUIRED` | staging | `false` in development |", "| `INVITATION_REQUIRED` | staging | on in development |"]], tests: LIST },
  "readme-block-misses-one": { edits: [], reads: [["backend/README.md", "FRIEND_CALLS_ENABLED=false\n", ""]], tests: LIST },
  "readme-block-calls-on": { edits: [], reads: [["backend/README.md", "FRIEND_CALLS_ENABLED=false\n", "FRIEND_CALLS_ENABLED=true\n"]], tests: LIST },
  "readme-block-codes-off": { edits: [], reads: [["backend/README.md", "INVITATION_REQUIRED=true\n", "INVITATION_REQUIRED=false\n"]], tests: LIST },
  "config-new-setting": { edits: [], reads: [["src/config.ts", "    PORT: integer(0, 65535)", "    NEW_ONE: integer(0, 1).default(0),\n    PORT: integer(0, 65535)"]], tests: LIST },
  "commit-printed-raw": { edits: [["config.ts", "/^[0-9a-f]{40}$/.test(value ?? \"\") ? value! : \"unknown\"", "value ?? \"unknown\""]], tests: LIST },
  "warning-gone": { edits: [["config.ts", "if (!config.allowLocalDev && config.MIN_CLIENT_VERSION === undefined)", "if (false as boolean)"]], tests: LIST },
  // Not faults: which answers each route gives in the all-routes test, and what it misses.
  "tell-routes": { edits: [["calls-off.test.ts", "            if (sent.statusCode < 300 && sent.body.includes(",
    "            process.stderr.write(`ROUTE ${app === off ? \"off\" : \"on\"} ${route.method} ${route.url} ${sent.statusCode}\\n`);\n            if (sent.statusCode < 300 && sent.body.includes("]], tests: OFF },
  "stored-talk-request-rings": { edits: [["talk/routes.ts", "?? await storeInTime(creates, ask, services);",
    "?? await storeInTime(creates, ask, services);\n    services.delivery.event([session.accountId], { type: \"call.ringing\" } as never);"]], tests: [...OFF, "talk/routes.test.ts"] },
  "a-message-rings": { edits: [["chat.ts", "    await rate.check(\"messages\", me);", "    await rate.check(\"messages\", me);\n    services.delivery.event([me], { type: \"call.ringing\" } as never);"]], tests: OFF },
  "index-no-stop":{ edits: [], tests: [] }, // needs a preload in the child process: see index-fault.mjs
};
