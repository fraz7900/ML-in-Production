"""Text edits only: `rule.py NAME` takes one rule out of the scratch copy, `rule.py restore` puts the original files back."""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
COPY = HERE / "yaarian/apps/mobile"
ORIGINAL = HERE.parents[1] / "projects/yaarian/apps/mobile"
AUTH, APP, STORE = "src/session/authController.ts", "App.tsx", "src/session/sessionStore.ts"
CLEAR = "if (this.loading === run) this.loading = null;"
RULES: dict[str, tuple[str, str, str]] = {
    "A1": (APP, "renewSession: (token, signal) => client.forSession(token, { onUnauthorized: () => undefined })",
           "renewSession: (token, signal) => client.forSession(token, { onUnauthorized: rejected })"),
    "A3": (APP, "onUnauthorized: rejected,", ""),
    "B2": (AUTH, "(() => performance.now())", "(() => Date.now())"),
    "C3": (AUTH, f"        {CLEAR}\n        this.update({{ state: {{ kind: \"signedOut\"", "        this.update({ state: { kind: \"signedOut\""),
    "C4": (AUTH, f"      {CLEAR}\n      this.update({{ state: {{ kind: \"signedIn\"", "      this.update({ state: { kind: \"signedIn\""),
    "C5": (AUTH, f"    }} finally {{\n      {CLEAR}\n    }}", "    }"),
    "C8": (AUTH, CLEAR, "this.loading = null;"),
    "D1": (AUTH, "    } catch {\n      if (this.sessionEpoch !== epoch) return;", "    } catch {"),
    "D2": (AUTH, "      this.sessionEpoch += 1;\n      this.hooks.opened(session);", "      this.hooks.opened(session);"),
    "D3": (AUTH, "      this.hooks.opened(session);\n      if (this.sessionEpoch !== epoch) return;", "      this.hooks.opened(session);"),
    "D4": (STORE, "    this.live = valid;\n    this.liveEpoch += 1;", "    this.live = valid;"),
    "E1": (AUTH, "      if (this.saveGeneration !== generation || this.view.state.kind !== \"signedIn\" || this.view.state.session.sessionToken !== token) {\n        return;",
           "      if (this.view.state.kind !== \"signedIn\" || this.view.state.session.sessionToken !== token) {\n        return;"),
}


def main(name: str) -> None:
    for file in (AUTH, APP, STORE):
        (COPY / file).write_text((ORIGINAL / file).read_text())
    if name == "restore":
        return
    file, old, new = RULES[name]
    source = (COPY / file).read_text()
    if old not in source:
        raise SystemExit(f"{name}: text not found")
    (COPY / file).write_text(source.replace(old, new))
    print(f"== {name} out ({source.count(old)} place(s))")


main(sys.argv[1])
