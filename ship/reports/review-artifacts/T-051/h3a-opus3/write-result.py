import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
S, C, R = ("projects/yaarian/scripts/try-server-set.ts", "projects/yaarian/infra/server/docker-compose.yml", "projects/yaarian/infra/server/README.md")


def one(number, severity, status, file, line, title, evidence, test, decision=None):
    return {"id": f"F-T-051-{number}", "severity": severity, "class": "new", "status": status, "file": file, "line": line,
            "title": title, "evidence": "[ordinary mistake] " + evidence, "test": test, "decision": decision}


findings = [
    one(907, "MAJOR", "closed", S, 411, "A stop while the set is starting can leave the network behind without a word",
        "Reviewer's script, three side by side, same hour: old script 2 of 9 stops left a network; this head 0 of 24, at 60 to 340 ms. A stop now ends after 3.1 to 3.8 s.",
        "F-T-051-907.py, stops-907.sh, out-907.txt"),
    one(908, "MINOR", "closed", S, 467, "A stop while it looks for its programs gives a wrong word, and can leave the settings file",
        "Docker slow, or answering 0 in spite of the stop, for `compose version` and for `version`: no 'missing' line, no settings file.",
        "extra.py tools tools-trap0 daemon-trap0 daemon-slow; out-stops-1.txt, out-stops-2.txt"),
    one(909, "MINOR", "closed", R, 28, "The repair of a cut-off first start fails at its last step when followed without a pause",
        "The README now says to wait a few seconds and why; 5 s is the interval in the compose file. Read, not run again: the brief allows no named volume.", "read"),
    one(910, "MINOR", "closed", C, 2, "The compose file's own comment gives the old command, which the shell can steer",
        "The comment now points to the `server` command of the README. Read.", "read"),
    one(911, "MINOR", "open", S, 309, "Planted faults that pass with 'all checks ok'",
        "Membership of another role, a secret in a log, an always-good health check in the set's own form and a Postgres probe without -h 127.0.0.1 now each turn their line to FAIL. The rest (DEPLOY_ENV=development in the example, a missing depends_on) is in the backlog by the orchestrator's brief.",
        "planted.py; out-planted.txt"),
    one(912, "MINOR", "closed", S, 443, "With the Docker daemon away from the start it blames the images and leaves the settings file",
        "DOCKER_HOST to a socket that is not there: 'missing: the Docker daemon; nothing was made', exit 1, no file.", "programs.py; out-programs.txt"),
    one(917, "MINOR", "closed", C, 56, "The database probe does not verify the server password",
        "The comment now says that the probe shows role and database, not the password. Read.", "read"),
    one(918, "MINOR", "open", C, 91, "A non-hex role password can change the URL destination",
        "Not touched by this pass and not tried again; in the backlog by the orchestrator's brief.", "h3a-astra2/addresses.py"),
    one(919, "MINOR", "closed", S, 467, "Interrupting tool detection reports Docker missing", "The same as 908, closed by the same line.",
        "extra.py tools tools-trap0; out-stops-1.txt"),
    one(920, "MAJOR", "closed", S, 421, "A failed cleanup can leave the whole project without a recovery warning",
        "Reviewer's assertions pass: stdout full and Docker refused at the clean-up gives the whole warning on stderr, exit 1. Also whole when stderr is a pipe read only after the end.",
        "F-T-051-920.py --recorded after cleanup.py away-full; direct.py checks-away; away-full.txt, out-direct.txt"),
    one(921, "MINOR", "closed", S, 253, "Probe checks accept the wrong transport and success on HTTP 503",
        "Both of its changes now fail: 'postgres CMD psql ...' without -h, and 'health check still passes'. A narrower gap is 943.", "planted.py; out-planted.txt"),
    one(943, "MINOR", "open", S, 371, "The new health check line is green for the wrong reason when the check is written in the shell form",
        "It drops the first word of Healthcheck.Test and runs the rest as a program; any error counts as 'fails'. For CMD-SHELL the whole string is taken as a program name, so an always-good check in that form gives 'health check fails' and 'all checks ok'. The set uses CMD, where the line works, so nothing is wrong today. Proposal, not tried: ask for exit 0 from the same probe before Redis is stopped.",
        "planted.py probe-always-good-shell (exit 0, should be 1); out-planted.txt"),
]
result = {"slices": [{"slice": "server-set", "head": "7ff40494edd3424e8e780b5ed592c0de3ba48f3d", "base": "dc5dab5b1289547c130408b34ffd060fa14b3c1a",
                      "verdict": "PASS",
                      "summary": "Both MAJOR findings of round 2 (907, 920) are closed by their own reproductions. No stop or failure tried left anything without a word. One new MINOR (943). Stock try-out, typecheck and lint exit 0.",
                      "findings": findings}]}
(HERE / "result.json").write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n")
print(len(findings), "findings written")
