"""Writes result.json for the orchestrator."""
import json
import pathlib

S = "projects/yaarian/scripts/try-server-set.ts"
C = "projects/yaarian/infra/server/docker-compose.yml"
R = "projects/yaarian/infra/server/README.md"


def finding(number: int, severity: str, file: str, line: int, title: str, evidence: str, test: str) -> dict[str, object]:
    return {"id": f"F-T-051-{number}", "severity": severity, "class": "new", "status": "open", "file": file, "line": line,
            "title": title, "evidence": "[ordinary mistake] " + evidence, "test": test, "decision": None}


findings = [
    finding(831, "MAJOR", S, 361, "The try-out leaves its three containers running when the terminal closes or `script` is missing",
            "Brief: it removes its containers 'also after a failure or Ctrl-C'. Two unhandled 'error' events end node before cleanUp. "
            "(a) SIGHUP is handled, but its console.log writes to a closed terminal: 'write EIO', uncaught. 5 of 6 hang-ups left all three containers, "
            "the network and the settings file; restart: unless-stopped applies to them. (b) spawn() has no 'error' listener (lines 44, 162): without the program `script`, ENOENT ends node "
            "after the set is up; all is left (2 of 2). Without docker only the settings file is left. Fix tried: an 'error' listener on stdout and stderr and on "
            "both children that resolves with code -1: 0 of 4 hang-ups and 0 of 1 runs without `script` left a container.",
            "data/h3a-opus/signals.py hup-err@1 no-script (exit 1 at this head), hup-err-fixed@1 no-script-fixed (exit 0)"),
    finding(832, "MINOR", C, 54, "A first start whose init script fails leaves a Postgres that is 'healthy' without role and database, for good",
            "With init-role.sql at mode 0600 (a clone under umask 077; 027 also denies uid 70) psql says 'Permission denied', Docker restarts, the image skips "
            "initialization, pg_isready is content. Every later start ends in 'startup_failed', also after chmod 644. A kill in the middle of the first start should do the same (not tried). "
            "The README has no way out. Running the init file by hand with psql repaired it. Proposal: a health check that opens the database yaarian (made last), and one README line.",
            "data/h3a-opus/first-start.sh, second-start.sh; first-start.txt, second-start.txt"),
    finding(833, "MINOR", R, 35, "'Postgres logs no statement, value or refused row' is not true for values of a wrong type",
            "terse drops DETAIL, not the message. Logged: invalid input syntax for type integer/uuid/timestamp: \"<value>\", a RAISE text, a word of a wrong statement. "
            "Not logged: unique, check, foreign key, not-null, too long, json, time limit, deadlock, ended connection, killed backend. No path from a request of a person was found. "
            "Same claim in docker-compose.yml:24. Correct the sentence, or let the log-proof slice take it up.",
            "data/h3a-opus/leaks.sh"),
    finding(834, "MINOR", S, 273, "Four planted faults pass the try-out with 'all checks ok'",
            "Health check on /healthz in place of /readyz; no restart policy on Postgres; POSTGRES_HOST_AUTH_METHOD=trust (no password asked); log size 10g in place of 10m "
            "(line 282 only asks that some value is there). Removing depends_on also passes, but may be only luck of timing.",
            "data/h3a-opus/make-trees.py, run-faults.sh; faults-1.txt, faults-2.txt"),
    finding(835, "MINOR", R, 14, "Variables of the calling shell win over the settings file, and the README does not say so",
            "YAARIAN_PG_PORT and YAARIAN_REDIS_PORT (the same names as the development set) move the ports while DATABASE_URL keeps the old one. COMPOSE_PROJECT_NAME=yaarian "
            "renames the set to the development set's project, whose services are also called postgres and redis. Seen with `docker compose config` only. Passing -p yaarian-server in the README's commands closes the second.",
            "data/h3a-opus/config-probes.sh"),
    finding(836, "MINOR", R, 7, "README: steps and list entries that are missing",
            "No command to see why a start failed (compose says only 'unhealthy', the word is in the log). 'Letters and digits only' names passwords, not the two secrets: '$x' and ' #x' are cut silently "
            "('ab $c...' became 'ab'). How to change a password in the database is not said. 'What holds everywhere' lacks: one server instance only (PROJECT.md, M1), and that the server listens on "
            "127.0.0.1 by its code, so a platform cannot reach it without a code change; the README lists that as a matter of one machine.",
            "data/h3a-opus/config-probes.sh, restarts.sh"),
    finding(837, "MINOR", S, 352, "Ctrl-C while Postgres makes its files takes 60 s without a word",
            "The entrypoint's shell is process 1 and does not act on the stop signal during initialization, so Docker waits the whole time and kills (exit 137). Ctrl-C 0.6 s into the start: 60.6 s, then clean. "
            "In the real set Docker's 10 s apply. A shorter time for Postgres, or a line that says up to 60 s.",
            "data/h3a-opus/signals.py c-main-up; slow-stop.sh"),
    finding(838, "MINOR", S, 371, "After kill -9 nothing says how to remove what is left",
            "The first line names the project, but not the command `docker compose -p <project> down`, which works without the files. The containers have restart: unless-stopped, and the settings file stays under data/.",
            "data/h3a-opus/signals.py kill9"),
    finding(839, "MINOR", C, 78, "A mistyped backend image name is looked for in the public registry",
            "The service has no pull_policy and the README's command has no --pull never. The image is only ever built locally. Read, not run (it would have asked the registry). Proposal: pull_policy: never on the backend.",
            "none"),
]
result = {"slices": [{
    "slice": "server-set", "head": "9d08c19e40483855f82749f3a980d93753381d9f", "base": "dc5dab5b1289547c130408b34ffd060fa14b3c1a",
    "verdict": "FAIL",
    "summary": "The set itself holds on a real volume: loopback only, restarts, kill -9 of all three, down and up, ERASING=chats and all. One MAJOR in the try-out: it leaves its containers "
               "running when the terminal closes or a program is missing. Eight MINOR.",
    "findings": findings}]}
pathlib.Path(__file__).with_name("result.json").write_text(json.dumps(result, indent=2) + "\n")
print(len(findings), "findings")
