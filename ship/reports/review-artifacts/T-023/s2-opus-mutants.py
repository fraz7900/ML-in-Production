"""T-023 slice 2 review: apply one mutant at a time to the mobile sources, run the mobile jest suite, restore.

Run from projects/yaarian/apps/mobile:  python3 -I <this file> [mutant-name ...]
Each mutant is (file, exact old text, new text). The file is restored with `git checkout -- <file>` after each run.
A mutant that leaves every test green ("SURVIVED") marks behaviour no test pins.
"""
import os
import subprocess
import sys

M = {
    # F-T-010-6: a cleanup replaces the old record instead of merging (the pre-fix behaviour).
    "replace-record": ("src/session/sessionStore.ts",
        "const old = await this.readRecord();",
        "const old: Cleanup | null = null; await this.readRecord();"),
    # Owners never keep the stored token.
    "no-kept-stored": ("src/session/sessionStore.ts",
        "covered && stored !== survivor?.sessionToken ? [stored] : []",
        "[]"),
    # The survivor exclusion is dropped: the live session's stored token may be listed as an owner.
    "no-survivor-exclusion": ("src/session/sessionStore.ts",
        "covered && stored !== survivor?.sessionToken ? [stored] : []",
        "covered ? [stored] : []"),
    # Replay ignores owners: any listed record erases whatever is stored.
    "held-always": ("src/session/sessionStore.ts",
        "return owners.length === 0 || !stored.success || owners.includes(stored.data.sessionToken);",
        "return true;"),
    # Only the newest quiet window is deleted.
    "only-newest-quiet": ("src/session/sessionStore.ts",
        "await this.deleteKeys(eraseSession, cleanup.quietAccountIds);",
        "await this.deleteKeys(eraseSession, cleanup.quietAccountIds.slice(0, 1));"),
    # F-T-010-7: legacy sessionKey=false is read as true.
    "legacy-false-as-true": ("src/session/sessionStore.ts",
        "return { sessionKey, owners, quietAccountIds };",
        "return { sessionKey: true, owners, quietAccountIds };"),
    # The merged sessionKey forgets an older record's erase.
    "sessionkey-owns-only": ("src/session/sessionStore.ts",
        "return { sessionKey: owns || (old?.sessionKey ?? false), owners, quietAccountIds };",
        "return { sessionKey: owns, owners, quietAccountIds };"),
    # Survivor's quiet window not excluded.
    "survivor-quiet-listed": ("src/session/sessionStore.ts",
        ".filter((id) => id !== survivor?.accountId);",
        ";"),
    # finish never sends the pending entry.
    "finish-no-send": ("src/sync/resource.ts",
        "      finishing.sent = true;\n      this.dispatchWrite();",
        "      finishing.sent = true;"),
    # finish resends: the pending is sent again on every settle (no once-only flag).
    "finish-resend": ("src/sync/resource.ts",
        "    if (!finishing.sent) {\n      finishing.sent = true;\n      this.dispatchWrite();\n    }",
        "    this.dispatchWrite();"),
    # close does not drop the pending intents.
    "close-keeps-desired": ("src/sync/resource.ts",
        "    this.stopTimers();\n    this.desired = new Map();\n    this.finishing?.done();",
        "    this.stopTimers();\n    this.finishing?.done();"),
    # A late write reply after close is applied.
    "late-reply-applied": ("src/sync/resource.ts",
        "    if (this.closed) return; // the scope ended while this was in flight (A6a)\n",
        ""),
    # A late read reply after close is applied.
    "late-read-applied": ("src/sync/resource.ts",
        "    if (this.closed) return;\n    this.reading -= 1;",
        "    this.reading -= 1;"),
    # finish still takes hints.
    "finish-takes-hints": ("src/sync/resource.ts",
        "    if (this.closed || this.finishing !== null) return;\n    if (this.detached && this.inFlight === null) return;",
        "    if (this.closed) return;\n    if (this.detached && this.inFlight === null) return;"),
    # finish still accepts intents.
    "finish-takes-intents": ("src/sync/resource.ts",
        "if (this.detached || this.closed || this.finishing !== null || this.confirmed === null) return;",
        "if (this.detached || this.closed || this.confirmed === null) return;"),
    # The drain has no timeout.
    "drain-unbounded": ("src/sync/sessionScope.ts",
        "      stop = this.schedule(resolve, SIGN_OUT_DRAIN_MS);",
        "      stop = this.schedule(() => undefined, SIGN_OUT_DRAIN_MS);"),
    # The drain timer is not cleared.
    "drain-timer-kept": ("src/sync/sessionScope.ts",
        "      stop();\n      this.close();",
        "      this.close();"),
    # owned() creates a new object per call.
    "owned-no-cache": ("src/sync/sessionScope.ts",
        "    if (existing !== undefined) return existing as T;\n",
        ""),
    # owned() still hands out objects while draining.
    "owned-while-draining": ("src/sync/sessionScope.ts",
        "    if (this.phase !== \"open\") return null;",
        "    if (this.phase === \"closed\") return null;"),
    # The pinned client's 401 does not close the scope first.
    "401-no-close": ("src/sync/sessionScope.ts",
        "      scope?.close();\n      options.onRejected(token);",
        "      options.onRejected(token);"),
    # A rejection does not close the scope.
    "rejected-no-close": ("src/sync/sessionScope.ts",
        "      this.scope?.close();\n      return Promise.resolve();",
        "      return Promise.resolve();"),
    # opened() does not close the earlier scope.
    "opened-keeps-old": ("src/sync/sessionScope.ts",
        "    this.scope?.close();\n    this.scope = openScope(",
        "    this.scope = openScope("),
    # The owned ConsentSync does not subscribe to the bus.
    "consent-no-bus": ("src/viewmodel/consentSync.ts",
        "({ api, bus }) => new ConsentSync(api, friendshipId, bus)",
        "({ api }) => new ConsentSync(api, friendshipId)"),
    # close() does not unsubscribe.
    "consent-close-keeps-sub": ("src/viewmodel/consentSync.ts",
        "    this.unsubscribe?.();\n    this.resource.close();",
        "    this.resource.close();"),
    # Save status: a stale completion is applied.
    "save-no-guard": ("src/session/authController.ts",
        "    if (generation !== this.saveGeneration || this.token() !== sessionToken) return;\n",
        ""),
    # Save status: only the token is checked.
    "save-token-only": ("src/session/authController.ts",
        "generation !== this.saveGeneration || this.token() !== sessionToken",
        "this.token() !== sessionToken"),
    # Save status: only the generation is checked.
    "save-gen-only": ("src/session/authController.ts",
        "generation !== this.saveGeneration || this.token() !== sessionToken",
        "generation !== this.saveGeneration"),
    # Pending notice is the failure text.
    "pending-says-failed": ("src/session/authController.ts",
        "notice: STORAGE_SAVING_TEXT, saveStatus: \"pending\"",
        "notice: STORAGE_SAVE_TEXT, saveStatus: \"pending\""),
    # Sign-out does not wait for the drain.
    "signout-no-wait-drain": ("src/session/authController.ts",
        "await Promise.allSettled([this.track(this.store.clear(this.ending)), drained]);",
        "await Promise.allSettled([this.track(this.store.clear(this.ending))]);"),
    # Sign-out does not drain at all.
    "signout-no-drain": ("src/session/authController.ts",
        "const drained = draining === null ? Promise.resolve() : this.hooks.ending(draining, \"signOut\");",
        "const drained = Promise.resolve();"),
    # retrySignOut drains again.
    "retry-drains": ("src/session/authController.ts",
        "await this.eraseStoredSession(null);",
        "await this.eraseStoredSession(this.ending);"),
    # opened() after the signed-in state is published.
    "opened-after-publish": ("src/session/authController.ts",
        "      this.hooks.opened(session);\n      const generation = (this.saveGeneration += 1);\n      this.update({ state: { kind: \"signedIn\", session }, notice: STORAGE_SAVING_TEXT, saveStatus: \"pending\" });",
        "      const generation = (this.saveGeneration += 1);\n      this.update({ state: { kind: \"signedIn\", session }, notice: STORAGE_SAVING_TEXT, saveStatus: \"pending\" });\n      this.hooks.opened(session);"),
    # load() never opens a scope.
    "load-no-open": ("src/session/authController.ts",
        "      this.hooks.opened(session);\n      this.saveGeneration += 1;",
        "      this.saveGeneration += 1;"),
    # Restored session reported pending.
    "restored-pending": ("src/session/authController.ts",
        "saveStatus: \"saved\" }); // restored",
        "saveStatus: \"pending\" }); // restored"),
    # App.tsx: tone is always error.
    "tone-always-error": ("App.tsx",
        "noticeTone={view.saveStatus === \"pending\" ? \"info\" : \"error\"}",
        "noticeTone=\"error\""),
    # App.tsx: the scope is not passed down.
    "app-no-scope": ("App.tsx",
        "      {...(scope === null ? {} : { scope })}\n",
        ""),
}


def run(name: str) -> str:
    path, old, new = M[name]
    text = open(path, encoding="utf-8").read()
    if text.count(old) != 1:
        return f"{name}: NOT APPLIED (pattern count {text.count(old)})"
    try:
        open(path, "w", encoding="utf-8").write(text.replace(old, new))
        proc = subprocess.run(["npx", "jest", "--silent", *os.environ.get("JEST_EXTRA", "").split()], capture_output=True, text=True)
        out = proc.stdout + proc.stderr
        failed = [line.strip() for line in out.splitlines() if line.strip().startswith("●") and "›" in line]
        verdict = "KILLED" if proc.returncode != 0 else "SURVIVED"
        summary = [line for line in out.splitlines() if line.startswith("Tests:")]
        names = sorted(set(failed))[:6]
        return f"{name}: {verdict} {summary} {names}"
    finally:
        subprocess.run(["git", "checkout", "--", path], check=True)


if __name__ == "__main__":
    for mutant in sys.argv[1:] or list(M):
        print(run(mutant), flush=True)
    status = subprocess.run(["git", "status", "--porcelain", "--", "."], capture_output=True, text=True).stdout
    print("worktree clean after run:", status.strip() == "", status)
