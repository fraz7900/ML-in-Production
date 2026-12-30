"""Round 4 (Opus): what the few repaired lines of look.sh can break. Stand-ins and 127.0.0.1 only.

From the root of the worktree:
  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/delta.py <group> ...
Groups: ids, settings, options, early, anytime. Uses World and helpers of probe.py (last round, unchanged) beside it.
"""
import concurrent.futures
import importlib.util
import os
import random
import signal
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("probe", HERE / "probe.py")
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)
World, finish, show, wait_for = probe.World, probe.finish, probe.show, probe.wait_for
PROGRAMS = ["timeout", "gnutimeout"]


def world(n, **more):
    return World(project=f"yaarian-set-rev10-o-p{n}", **more)


def padded(w, size, line="# comment\n"):
    """Fills the settings file with comment lines up to exactly this size."""
    w.write_settings()
    rest = size - w.file.stat().st_size
    text = line * (rest // len(line))
    w.write_settings(before=text + "\n" * (rest - len(text)))
    assert w.file.stat().st_size == size


def ids():
    print("== 1120: two files for one set")
    for size in [600_000, 10_000]:
        w = world(0)
        padded(w, size)
        show(f"a file of {size} bytes", w.run(), w)
    # The largest file that is still read, with the shortest lines, so the most lines to go through.
    times = []
    for _ in range(10):
        w = world(0)
        w.settings["YAARIAN_LOOK_PORT"] = "x"
        w.write_settings()
        small = w.run()["s"]
        padded(w, 9_999, "#\n")
        times.append(round(w.run()["s"] - small, 3))
    print("extra seconds for a file of 9999 bytes against a small one:", sorted(times))
    for size in [None, 9_999]:
        w = world(1, times={"urgent": 1})
        w.tool("docker", (w.dir / "docker").read_text().replace("*waiting.js*) ", "*waiting.js*) echo x >> DIR/reached; "))
        first = w.start()
        wait_for(w.dir / "reached")
        first_file = w.file
        w.file = w.dir / "other"
        if size:
            padded(w, size, "#\n")
        else:
            w.write_settings()
        show(f"second file of {size or 'ordinary'} bytes while the first look asks waiting.js", w.run(), w)
        show("the first", finish(first), w)
        w.file = first_file


def settings():
    print("== the settings file: size and mode")
    for size in [9_998, 9_999, 10_000, 10_001, 100_000]:
        w = world(2)
        padded(w, size)
        show(f"{size} bytes", w.run(), w)
    for mode in [0o400, 0o600, 0o700, 0o500, 0o200, 0o000, 0o640, 0o604, 0o601, 0o610, 0o644, 0o660, 0o1600, 0o4600, 0o4700, 0o1644]:
        w = world(2)
        w.file.chmod(mode)
        show(f"mode {mode:o}", w.run(), w)
    w = world(2)
    w.file.write_text("")
    show("an empty file", w.run(), w)
    w = world(2)
    (w.dir / "link").symlink_to(w.file)
    show("a link to the file", w.run(str(w.dir / "link")), w)
    w = world(2, tools={"stat": '#!/bin/sh\nexec /usr/bin/gnustat "$@"\n'})
    if Path("/usr/bin/gnustat").exists():
        show("GNU stat", w.run(), w)
    for name, text in [("stat fails", "exit 1"), ("stat says nothing", "exit 0"), ("stat says two lines", "echo 100 644; echo 100 600"),
                       ("stat prints and fails", '/usr/bin/stat "$@"; exit 1')]:
        w = world(2, tools={"stat": f"#!/bin/sh\n{text}\n"})
        show(name, w.run(), w)


def options():
    print("== the caller's shell options and the exit status")
    every = ["", "errexit", "nounset", "pipefail", "monitor", "posix", "noglob", "noclobber", "allexport", "errtrace:functrace",
             "errexit:monitor:pipefail:nounset", "privileged", "noexec"]
    for name in every:
        w = world(3)
        env = {"PATH": f"{w.dir}:/usr/bin:/bin", "HOME": str(w.dir), **({"SHELLOPTS": name} if name else {})}
        good = w.run(env=env)
        called = len(w.service.calls)
        w.service.ready = 503
        w.service.calls.clear()
        bad = w.run(env=env)
        print(f"SHELLOPTS={name or '(none)'}: all well exit {good['code']} with {called} calls; /readyz 503 exit {bad['code']} "
              f"not ok {bad['bad']} with {w.service.names()}; left {good['left'] + bad['left']}", flush=True)
    deaf = '#!/bin/bash\ntrap "" TERM\necho $$ >> DIR/pid\nexec sleep 60\n'
    for program in PROGRAMS:
        for name in ["errexit", "errexit:monitor"]:
            w = world(3, tools={**probe.with_timeout(program), "date": deaf})
            env = {"PATH": f"{w.dir}:/usr/bin:/bin", "HOME": str(w.dir), "SHELLOPTS": name}
            child = w.start(env=env)
            wait_for(w.dir / "pid")
            began = time.monotonic()
            child.send_signal(signal.SIGTERM)
            show(f"{program}, {name}, deaf helper, TERM", finish(child, began), w)
            w.tool("date", '#!/bin/sh\nexec /usr/bin/date "$@"\n')
            w.service.calls.clear()
            show("   the next look", w.run(env=env), w)


# What the first shell runs after `trap`, by the beginning of the command: a TERM is sent just before it.
PLACES = {"before the start": "env\\ -i*", "before job=$!": "job=*!", "before the new line": "\\[\\ -z\\ \\\"\\$term*",
          "before the first wait": "wait*", "before status=$?": "status=*", "before the kill": "kill\\ -KILL*", "before exit": "exit*"}


def hook(w, place, times=1):
    (w.dir / "early").write_text(
        "early=0\ntrap 'if [[ $early == 0 && $BASH_COMMAND == " + place + " ]]; then early=1; echo x >> " + str(w.dir) + "/mark; "
        + "; ".join(["kill -TERM $$"] * times) + "; fi' DEBUG\n")
    return {"PATH": f"{w.dir}:/usr/bin:/bin", "HOME": str(w.dir), "BASH_ENV": str(w.dir / "early")}


def early_rounds(n, program, place, rounds, times, look):
    w = world(n, tools=probe.with_timeout(program))
    script = probe.LOOK
    if look:
        script = w.dir / "look-copy.sh"
        script.write_text(look)
    env = hook(w, place, times)
    tally, left = {}, []
    for _ in range(rounds):
        w.service.calls.clear()
        result = finish(w.start(env=env, look=script))
        key = (result["code"], len([x for x in w.service.names() if x != "/readyz"]))
        tally[key] = tally.get(key, 0) + 1
        left += result["left"]
    marks = len((w.dir / "mark").read_text().split()) if (w.dir / "mark").exists() else 0
    return tally, left, marks


def early():
    print("== a TERM just before each command of the first shell (exit, calls): times")
    text = probe.LOOK.read_text()
    line = '[ -z "$term" ] || kill -TERM "$job"\n'
    assert text.count("\n" + line) == 1
    without = text.replace("\n" + line, "\n")
    jobs = []
    for program in PROGRAMS:
        for name, place in PLACES.items():
            for times in [1, 2]:
                jobs.append((f"{program}, {name}, {times} TERM", program, place, 5, times, None))
        jobs.append((f"{program}, before job=$!, WITHOUT the new line", program, PLACES["before job=$!"], 5, 1, without))
    for i, (name, *rest) in enumerate(jobs):
        tally, left, marks = early_rounds(4, *rest)
        print(f"{name}: {tally}; sent {marks}; left {left}", flush=True)
    # Is the TERM that the new line sends ever lost, because the job has only just been forked? Alone, then 16 side by side.
    for program in PROGRAMS:
        for name in ["before the start", "before job=$!"]:
            for workers, rounds in [(1, 300), (16, 100)]:
                total, left, marks = {}, [], 0
                with concurrent.futures.ThreadPoolExecutor(workers) as pool:
                    for tally, more, sent in pool.map(lambda n: early_rounds(10 + n, program, PLACES[name], rounds, 1, None), range(workers)):
                        for key, count in tally.items():
                            total[key] = total.get(key, 0) + count
                        left += more
                        marks += sent
                print(f"{program}, {name}, {workers} side by side: {total}; sent {marks}; left {left}", flush=True)


def anytime():
    print("== TERM at any moment of an ordinary look, once and twice, 8 side by side")

    def rounds(n):
        w = world(30 + n, tools=probe.with_timeout(PROGRAMS[n % 2]))
        length = sorted(w.run()["s"] for _ in range(3))[1]
        tally, wrong = {}, []
        for i in range(100):
            w.service.calls.clear()
            child = w.start()
            for gap in [random.uniform(0, length)] + ([random.uniform(0, 0.02)] if i % 2 else []):
                time.sleep(gap)
                if child.poll() is None:
                    child.send_signal(signal.SIGTERM)
            result = finish(child)
            calls = len(w.service.calls)
            key = (result["code"], calls)
            tally[key] = tally.get(key, 0) + 1
            if result["left"] or result["err"] or (result["code"] == 0) and calls != 3:
                wrong.append(result)
        after = w.run()
        return tally, wrong, after["code"]

    total, bad, next_look = {}, [], []
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        for tally, wrong, code in pool.map(rounds, range(8)):
            for key, count in tally.items():
                total[key] = total.get(key, 0) + count
            bad += wrong
            next_look.append(code)
    print("(exit, calls): times", dict(sorted(total.items())), "; wrong", bad, "; the next look", next_look, flush=True)


def places():
    """Every place, both programs, once and twice, 10 jobs side by side, 40 looks each; then without the new line."""
    text = probe.LOOK.read_text()
    line = '\n[ -z "$term" ] || kill -TERM "$job"\n'
    assert text.count(line) == 1
    jobs = [(program, name, times, None) for program in PROGRAMS for name in PLACES for times in [1, 2]]
    jobs += [(program, name, 1, text.replace(line, "\n")) for program in PROGRAMS for name in ["before the start", "before job=$!"]]
    with concurrent.futures.ThreadPoolExecutor(10) as pool:
        got = pool.map(lambda job: early_rounds(40 + job[0], job[1][0], PLACES[job[1][1]], 40, job[1][2], job[1][3]), enumerate(jobs))
        for (program, name, times, look), (tally, left, marks) in zip(jobs, got):
            print(f"{'WITHOUT the new line, ' if look else ''}{program}, {name}, {times} TERM: {tally}; sent {marks}; left {left}", flush=True)


def natural():
    """No hook: a real TERM from outside 0.3 to 6 ms after the start, 8 side by side. Exit 0 means that it was lost."""
    def rounds(n):
        w = world(10 + n, tools=probe.with_timeout(PROGRAMS[n % 2]))
        tally, lost = {}, []
        for _ in range(250):
            w.service.calls.clear()
            child = w.start()
            began, delay = time.perf_counter(), random.uniform(0.0003, 0.006)
            while time.perf_counter() - began < delay:
                pass
            child.send_signal(signal.SIGTERM)
            result = finish(child)
            key = (result["code"], len(w.service.calls))
            tally[key] = tally.get(key, 0) + 1
            if result["code"] == 0 or result["left"]:
                lost.append((round(delay * 1000, 2), result))
        return tally, lost

    total, lost = {}, []
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        for tally, more in pool.map(rounds, range(8)):
            lost += more
            for key, count in tally.items():
                total[key] = total.get(key, 0) + count
    print("a real early TERM (exit, calls): times", dict(sorted(total.items())), "; lost or left", lost[:10], flush=True)


def end():
    """Exit 127 was seen once in 800 looks of `anytime`: a TERM just as the job ends. The job is only `sleep 0.05` here.
    look.sh of the last head (as the second argument of early_rounds' copy) and of this head, 8 side by side each."""
    import subprocess
    old = subprocess.check_output(["git", "show", "83cf89fe1275099fa1170b3409681a69d4f6c54e:projects/yaarian/infra/server/look.sh"],
                                  cwd=HERE.parents[1], text=True)

    def rounds(n):
        w = world(10 + n, tools={"timeout": "#!/bin/sh\nexec sleep 0.05\n"})
        script = w.dir / "look-copy.sh"
        script.write_text(old if n % 2 else probe.LOOK.read_text())
        length = sorted(w.run(look=script)["s"] for _ in range(5))[2]
        tally = {}
        for _ in range(300):
            child = w.start(look=script)
            time.sleep(max(0, 0.055 + random.uniform(-0.006, 0.012)))
            if child.poll() is None:
                child.send_signal(signal.SIGTERM)
            code = child.wait()
            child.stdout.close()
            child.stderr.close()
            tally[code] = tally.get(code, 0) + 1
        return n % 2, length, tally

    totals = {0: {}, 1: {}}
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        for which, _, tally in pool.map(rounds, range(8)):
            for code, count in tally.items():
                totals[which][code] = totals[which].get(code, 0) + count
    print("TERM as the job ends, exits: this head", totals[0], "; the last head", totals[1], flush=True)


if __name__ == "__main__":
    for group in sys.argv[1:]:
        {"end": end, "places": places, "natural": natural, "ids": ids, "settings": settings, "options": options, "early": early, "anytime": anytime}[group]()
