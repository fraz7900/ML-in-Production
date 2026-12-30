"""Writes result.json of round 2."""
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
TRY, SET, README = ("projects/yaarian/scripts/try-server-set.ts", "projects/yaarian/infra/server/docker-compose.yml",
                    "projects/yaarian/infra/server/README.md")


def one(number: int, severity: str, status: str, file: str, line: int, title: str, evidence: str, test: str) -> dict:
    return {"id": f"F-T-051-{number}", "severity": severity, "class": "new", "status": status, "file": file, "line": line,
            "title": title, "evidence": evidence, "test": test, "decision": None}


O = "[ordinary mistake] "
closed = [
    (831, "MAJOR", TRY, 32, "Try-out leaves containers when the terminal closes or `script` is missing",
     "signals.py hup, hup-err: nothing left. F-T-051-847-848.py missing: 'missing: script; nothing was made', exit 1.", "signals.py; out-signals-1.txt, out-848.txt"),
    (832, "MINOR", SET, 57, "Postgres healthy without role and database",
     "First start with init-role.sql at 0600 on a real volume: unhealthy, the log says role does not exist; the README's command repaired it, also with only the database missing. See 909 for the step after it.", "readme-1.sh, readme-2.sh"),
    (833, "MINOR", README, 41, "'Logs no value' not true for a wrong type",
     "14 kinds of error with own markers, a killed database process and an ended connection: no marker in a log. Only RAISE LOG still writes, and nothing in the backend uses it.", "leaks2.py"),
    (834, "MINOR", TRY, 247, "Four planted faults pass",
     "healthz, no restart, trust, 10g planted again: each FAIL, exit 1. Leaving out depends_on still passes (named in round 1 as maybe luck of timing).", "faults.py r1-*; out-faults-r1.txt"),
    (835, "MINOR", README, 12, "Shell variables win over the settings file",
     "With the README's function five hostile shell variables change nothing. See 910 for the old command in the compose file.", "config-probes.py; readme-1.sh"),
    (836, "MINOR", README, 7, "README: missing steps and list entries",
     "Log command, hex command for every secret, password change and both list entries are there; the password change was done in a real terminal as written: nothing shown, no log line, server 200 afterwards.", "readme-3.py"),
    (837, "MINOR", TRY, 411, "60 s without a word", "Stop during initialization took 60.8 s, and the line said up to a minute.", "signals.py c-main-up"),
    (838, "MINOR", TRY, 442, "Nothing says what to do after kill -9", "The printed command was run as printed after a kill -9 and a Ctrl-\\: nothing left but the named folder.", "stops.py kill9 quit"),
    (839, "MINOR", SET, 84, "Mistyped image looked for in a registry", "Mistyped tag without --pull never: 'No such image' in 0.1 s, the running server stays up.", "last.sh; out-last.txt"),
    (846, "MAJOR", SET, 29, "Bound value of a wrong type in the log", "The reviewer's script on the real set: exit 0; leaks2.py as well.", "F-T-051-846.sh"),
    (847, "MAJOR", TRY, 394, "A stop in the clean-up leaves containers", "The reviewer's script: exit 0. Three more stops in the clean-up, one with two signals: nothing left. A stop during `up` is another case: 907.", "F-T-051-847-848.py interrupt; stops.py cleanup-*"),
    (848, "MAJOR", TRY, 424, "Missing `script` leaves all", "The reviewer's script: exit 0.", "F-T-051-847-848.py missing"),
    (849, "MAJOR", "projects/yaarian/package.json", 18, "Fresh checkout does not start the try-out", "Fresh copy of the tracked files without packages/shared/dist, documented command: all checks ok, exit 0.", "fresh-copy.py"),
    (850, "MAJOR", SET, 90, "Ports and addresses can differ", "The reviewer's script: exit 0. DATABASE_URL in the file or shell has no effect. Only a password that is itself written like an address could name another database; the named hex command cannot make one.", "F-T-051-850.py; config-probes.py"),
    (851, "MINOR", TRY, 247, "Health check on another path passes", "Planted again: FAIL.", "faults.py r1-healthz"),
    (852, "MINOR", TRY, 299, "Other log size and count pass", "20m and 7 planted: FAIL.", "faults.py r1-logs-20m-7"),
    (853, "MINOR", TRY, 319, "Sampling of transactions passes", "Planted: FAIL on two lines.", "faults.py r1-sample"),
    (854, "MINOR", TRY, 442, "Settings folder not named after a kill", "Named with the command; tried.", "stops.py kill9"),
    (855, "MINOR", README, 7, "Settings file not private while it is filled", "install -m 600 as written gives mode 600, and it stays so.", "readme-1.sh"),
]
findings = [one(n, s, "closed", f, l, t, O + e, x) for n, s, f, l, t, e, x in closed] + [
    one(907, "MAJOR", "open", TRY, 398, "A stop while the set is starting can leave the network behind without a word",
        O + "Acceptance text: it removes 'the containers and network of its own project name, also after a failure or Ctrl-C'; fix brief point 10: "
        "the settings file goes only when nothing is left. Ctrl-C ends `docker compose up`, but Docker finishes making the network after `down` and after "
        "the question of what is left; the script then deletes the settings file and says nothing. Unchanged script, real docker: 5 of 12, 9 of 12 and "
        "5 of 12 stops with twelve side by side, 3 of 6 with three. It did NOT happen in 15 single stops or 8 stops in pairs, so Docker has to be busy; the README "
        "says the try-out starts beside whatever runs. Harm is small: an empty network, never a container or secret in any run. The comment on line 397 names this very "
        "case, but the loop asks at once and ends at the first empty answer. Repair tried in a copy: `if (stopping) await sleep(3_000);` before "
        "`remains = await left();`: 0 of 12 at the moments that gave 9 of 12.",
        "F-T-051-907.py (exit 1 at this head with 12 90 25; exit 0 with the repair)"),
    one(908, "MINOR", "open", TRY, 446, "A stop while it looks for its programs gives a wrong word, and can leave the settings file",
        O + "Ctrl-C in the first moment prints 'FAIL needed programs: missing: docker' though docker is there. If docker answers 0 in spite of the stop "
        "(forced with a docker of my own), writeSettings runs after the clean-up and the file with invented secrets stays; its folder is printed. "
        "Proposal: `if (stopping) return;` after missingTools().", "stops.py tools tools-trap0"),
    one(909, "MINOR", "open", README, 28, "The repair of a cut-off first start fails at its last step when followed without a pause",
        O + "After init-role.sql Postgres stays 'unhealthy' until its next check, up to 5 s. `server up -d --wait` at once: exit 1, 'container is unhealthy'. "
        "The same command 8 s later: exit 0. Proposal: 'after a few seconds'.", "readme-2.sh; out-readme-2.txt"),
    one(910, "MINOR", "open", SET, 2, "The compose file's own comment still gives the old command, which the shell can steer",
        O + "Line 2 has no -p and no clean environment. With COMPOSE_PROJECT_NAME=yaarian and the development ports in the shell it renders project `yaarian` on 5432 and 6379, "
        "the development set (config only, not started). Proposal: point to `server` in the README.", "config-probes.py; out-config.txt"),
    one(911, "MINOR", "open", TRY, 307, "Planted faults that pass with 'all checks ok'",
        O + "GRANT postgres TO yaarian_server (the role can become superuser; only its own flags are read); the role's password echoed into the log by init-role.sql "
        "(the logs are searched for markers, not for the script's own secrets); a health check that always answers good; DEPLOY_ENV=development in the example; "
        "Postgres health check without -h 127.0.0.1. None is in the set itself.", "faults.py; out-faults-1.txt, out-faults-2.txt"),
    one(912, "MINOR", "open", TRY, 454, "With the Docker daemon away from the start it blames the images and leaves the settings file",
        O + "DOCKER_HOST to a socket that is not there: 'images ... missing', then 'something may be left', and the file stays though nothing was made. `docker compose version` "
        "does not ask the daemon. Proposal: `docker version` or `docker info` among the needed programs.", "stops.py no-daemon; out-no-daemon.txt"),
]
result = {"slices": [{"slice": "server-set", "head": "b468352773ab29cae69f28fbf9db61eea6ab7621", "base": "dc5dab5b1289547c130408b34ffd060fa14b3c1a",
                      "verdict": "FAIL",
                      "summary": "All 19 round 1 findings are closed, by their own reproductions. The set and the README hold on a real volume. One new MAJOR by the letter of the "
                                 "acceptance text, small in harm: on a busy Docker a stop during a start can leave an empty network without a word. Five MINOR.",
                      "findings": findings}]}
(HERE / "result.json").write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n")
print(len(findings), "findings,", sum(f["status"] == "open" for f in findings), "open")
