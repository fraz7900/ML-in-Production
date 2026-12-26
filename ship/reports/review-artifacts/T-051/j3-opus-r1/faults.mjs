// My own faults: [file, text, instead]. Each has to fit exactly once.
const closing = ["src/auth/close-account.test.ts"];
const off = ["src/calls-off.test.ts"];
const settings = ["src/settings-list.test.ts", "src/config.test.ts", "src/pool-isolation.test.ts"];
const ready = ["src/ready.test.ts"];
const stop = ["src/events-stop.test.ts"];
export const FAULTS = {
  // J3a
  "guard-sync-throw-outside": { tests: closing, edits: [["auth/close-account.ts", "  try {\n    await between();\n  } catch (error) {\n    if (error instanceof HttpError && error.commit)", "  const running = between();\n  try {\n    await running;\n  } catch (error) {\n    if (error instanceof HttpError && error.commit)"]] },
  "guard-gone-closing": { tests: closing, edits: [["auth/close-account.ts", "await uncommitted(() => between(closed.lineId));", "await between(closed.lineId);"]] },
  "guard-gone-barred": { tests: closing, edits: [["auth/close-account.ts", "await uncommitted(between);", "await between();"]] },
  "guard-loses-the-log-word": { tests: closing, edits: [["auth/close-account.ts", "false, error.logCode)", "false)"]] },
  "guard-another-status": { tests: closing, edits: [["auth/close-account.ts", "new HttpError(error.status, error.code, false", "new HttpError(500, error.code, false"]] },
  "placeholder-is-a-secret": { tests: [...settings, ...off], edits: [["config.ts", ".refine((value) => !/^\\s*<.*>\\s*$/.test(value))", ""]] },
  "any-angle-is-refused": { tests: [...settings, ...off], edits: [["config.ts", "!/^\\s*<.*>\\s*$/.test(value)", "!/[<>]/.test(value)"]] },
  "pool-full-is-500": { tests: ["src/lost-connection.test.ts", "src/app.test.ts", "src/app-pool.test.ts", "src/pool-isolation.test.ts"], edits: [["app.ts", "    if (noConnectionWord(error) !== undefined) return 503;\n", ""]] },
  "pool-full-has-no-word": { tests: ["src/lost-connection.test.ts", "src/app.test.ts", "src/app-pool.test.ts", "src/pool-isolation.test.ts"], edits: [["app.ts", "error.logCode : noConnectionWord(error)) ?? code", "error.logCode : undefined) ?? code"]] },
  "refusal-may-commit": { tests: ["src/auth/invitations.test.ts"], edits: [["auth/replace.ts", "      throw new Restart();\n", "      return undefined as never;\n"]] },
  "old-mark-revives": { tests: closing, edits: [["db.ts", "this.#mark === markOf(this.#db) && this.#mark.running", "markOf(this.#db)?.running === true"]] },
  "vary-gone": { tests: ["src/client-version.test.ts"], edits: [["app.ts", "  app.addHook(\"onSend\", markVersionDependent);\n", ""]] },
  "redis-word-gone": { tests: ["src/consent-era.test.ts", "src/settings-list.test.ts"], edits: [["app.ts", "{ startupCode: \"redis_unreachable\" }", "{}"]] },
  // J3b
  "ready-late-answer-counts": { tests: ready, edits: [["ready.ts", "return good && left() > 0;", "return good;"]] },
  "ready-second-from-the-look": { tests: ready, edits: [["ready.ts", "const { answer, since } = pending ??= ask();", "const { answer } = pending ??= ask();\n    const since = now();"]] },
  "ready-limit-is-ten": { tests: ready, edits: [["ready.ts", "const left = () => READY_LIMIT_MS -", "const left = () => 10 * READY_LIMIT_MS -"]] },
  "ready-asks-again-while-hanging": { tests: ready, edits: [["ready.ts", "return { answer, since };", "queueMicrotask(() => { pending = undefined; });\n    return { answer, since };"]] },
  "stop-takes-after-close": { tests: stop, edits: [["auth/revocations.ts", "  async listen(): Promise<void> {\n    this.refuseIfClosed();", "  async listen(): Promise<void> {"], ["auth/revocations.ts", "    if (this.closed) {\n      client.release();\n      this.refuseIfClosed();\n    }\n", ""]] },
  "stop-keeps-the-late-one": { tests: stop, edits: [["auth/revocations.ts", "    if (this.closed) {\n      client.release();\n      this.refuseIfClosed();\n    }\n", ""]] },
  "stop-marks-closed-last": { tests: stop, edits: [["auth/revocations.ts", "    this.closed = true;\n    await this.connecting?.catch(() => undefined);", "    await this.connecting?.catch(() => undefined);\n    this.closed = true;"]] },
  "stop-says-yes-after-the-wait": { tests: stop, edits: [["auth/revocations.ts", "    await this.connecting;\n    this.refuseIfClosed();", "    await this.connecting;"]] },
  "practice-room-while-off": { tests: off, edits: [["calls/routes.ts", "fresh.kind === \"practice\" && !await one(db,", "fresh.kind === \"practice\" && false && !await one(db,"]] },
  "practice-room-never": { tests: off, edits: [["calls/routes.ts", "WHERE kind = $1 AND enabled\", [fresh.kind])) {\n      return { call: fresh };", "WHERE kind = $1 AND NOT enabled AND enabled\", [fresh.kind])) {\n      return { call: fresh };"]] },
  "invalid-host-passes": { tests: [...settings, ...off], edits: [["config.ts", "friendCallsWithoutLiveKit: calls === \"true\" &&", "friendCallsWithoutLiveKit: false && calls === \"true\" &&"]] },
  "invalid-host-with-calls-off": { tests: [...settings, ...off], edits: [["config.ts", "friendCallsWithoutLiveKit: calls === \"true\" &&", "friendCallsWithoutLiveKit:"]] },
  "invalid-anywhere-in-the-name": { tests: [...settings, ...off], edits: [["config.ts", "/\\.invalid\\.?$/i", "/invalid/i"]] },
  "ready-pool-not-counted": { tests: settings, edits: [["config.ts", "config.DB_PRE_AUTH_POOL_SIZE + READY_POOL_SIZE <=", "config.DB_PRE_AUTH_POOL_SIZE <="]] },
  "upgrade-limit-30": { tests: ["src/upgrade.test.ts"], edits: [["app.ts", "UPGRADE_LIMIT_MS = 10_000", "UPGRADE_LIMIT_MS = 30_000"]] },
  "upgrade-limit-1": { tests: ["src/upgrade.test.ts"], edits: [["app.ts", "UPGRADE_LIMIT_MS = 10_000", "UPGRADE_LIMIT_MS = 1_000"]] },
  "body-limit-20": { tests: ["src/upgrade.test.ts"], edits: [["app.ts", "REQUEST_TIMEOUT_MS = 30_000", "REQUEST_TIMEOUT_MS = 20_000"]] },
  // The joining: J2 and the points of A1 are still held.
  "join-friend-room-while-off": { tests: off, edits: [["calls/routes.ts", "if (fresh.kind === \"friend\" && !services.config.FRIEND_CALLS_ENABLED) return { call: fresh };", ""]] },
  "join-old-app-not-refused": { tests: ["src/client-version.test.ts"], edits: [["app.ts", "if (config.MIN_CLIENT_VERSION !== undefined) app.addHook(", "if (false as boolean) app.addHook("]] },
  // The older points 266, 267 and 348 again.
  "again-friend-switch-stops-practice-rooms": { tests: off, edits: [["calls/routes.ts", "if (fresh.kind === \"friend\" && !services.config.FRIEND_CALLS_ENABLED) return { call: fresh };", "if (!services.config.FRIEND_CALLS_ENABLED) return { call: fresh };"]] },
  "again-friend-switch-stops-practice-rule": { tests: off, edits: [["rooms/eligibility.ts", "  if (call.kind === \"practice\") return practiceDecision(db, stage, call, context);\n", "  if (!services.config.FRIEND_CALLS_ENABLED) return { eligible: false, reason: \"kind_disabled\" };\n  if (call.kind === \"practice\") return practiceDecision(db, stage, call, context);\n"]] },
  "again-stored-talk-request-rings": { tests: off, edits: [["talk/routes.ts", "?? await storeInTime(creates, ask, services);", "?? await storeInTime(creates, ask, services);\n    services.delivery.event([session.accountId], { type: \"call.ringing\" } as never);"]] },
  "again-a-message-rings": { tests: off, edits: [["chat.ts", "    await rate.check(\"messages\", me);", "    await rate.check(\"messages\", me);\n    services.delivery.event([me], { type: \"call.ringing\" } as never);"]] },
  "again-second-pool-word-gone": { tests: ["src/auth/invitations.test.ts"], edits: [["app.ts", "  [\"Connection terminated due to connection timeout\", \"database_no_answer\"],\n", ""]] },
  "again-first-pool-word-gone": { tests: ["src/auth/invitations.test.ts"], edits: [["app.ts", "  [\"timeout exceeded when trying to connect\", \"database_pool_full\"],\n", ""]] },
  "again-pool-full-is-500": { tests: ["src/auth/invitations.test.ts"], edits: [["app.ts", "    if (noConnectionWord(error) !== undefined) return 503;\n", ""]] },
  "again-pool-full-has-no-word": { tests: ["src/auth/invitations.test.ts"], edits: [["app.ts", "error.logCode : noConnectionWord(error)) ?? code", "error.logCode : undefined) ?? code"]] },
  "join-friend-calls-unsaid":{ tests: off, edits: [["config.ts", "friendCallsSettingMissing: calls === undefined && !allowLocalDev", "friendCallsSettingMissing: false"]] },
};
