// Round 2 cases for probe.mjs: what fix pass 1 changed. All names begin with "r2".
import { execFileSync } from "node:child_process";
import { renameSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

export default function more(add, { sh, state, GOOD, HANG, REAL }) {
  const deaf = "trap '' TERM; while :; do /usr/bin/sleep 1; done";
  const own = (name, world = {}) => add(`r2 ${name}`, world);

  // The new start.
  own("start: HOME missing", { before: (_d, _s, env) => { delete env.HOME; } });
  own("start: PATH missing (the real docker, a project that is not there)", { before: (_d, _s, env) => { delete env.PATH; } });
  own("start: odd DOCKER_ values", { env: { DOCKER_: "", DOCKER_HOST: "unix:///a b", DOCKER_X: "a=b\n\"$(touch MARKED)\" *", DOCKER_CONFIG: "" } });
  own("start: exported functions", { env: Object.fromEntries(["curl", "timeout", "env", "flock", "stat", "cmp"].map((n) => [`BASH_FUNC_${n}%%`, "() { echo 200; }"])) });
  own("start: BASH_ENV, SHELLOPTS, POSIXLY_CORRECT", {
    env: { SHELLOPTS: "xtrace", BASH_XTRACEFD: "1", POSIXLY_CORRECT: "1" },
    before: (dir, _s, env) => { env.BASH_ENV = path.join(dir, "rc"); writeFileSync(env.BASH_ENV, "curl() { echo 200; }\nexport -f curl\nexport well_url=old\n"); },
  });
  own("start: --clean given by a person, with a proxy", { proxy: true, args: (file) => ["--clean", file] });
  own("start: --clean given by a person, date hangs", { args: (file) => ["--clean", file], tools: { date: sh(HANG) } });
  own("start: --clean alone", { args: () => ["--clean"] });
  own("start: no argument", { args: () => [] });
  own("start: two arguments", { args: (file) => [file, file] });
  own("start: a blank and a star in both paths", { scriptName: "my look *.sh", fileName: "my settings *" });

  // The settings file.
  own("file: no end of line at the end", { text: (text) => text.trimEnd() });
  own("file: Windows ends of line", { text: (text) => text.replaceAll("\n", "\r\n") });
  own("file: only the address lines with a carriage return", { text: (text) => text.replace(/(_URL=.*)\n/g, "$1\r\n") });
  own("file: a name twice, the last wins", { text: (text) => `YAARIAN_LOOK_PORT=1\nYAARIAN_LOOK_WELL_URL=http://127.0.0.1:1/old\n${text}` });
  own("file: = ? & # %20 in an address", { show: true, text: (text) => text.replace("/secret-well", "/secret-well?a=b=c&d=%20#frag") });
  own("file: a blank after an address", { text: (text) => text.replace("/secret-well", "/secret-well ") });
  own("file: a blank before a name", { text: (text) => ` ${text}` });
  own("file: quotes round an address, as in a shell", { text: (text) => text.replace(/(WELL_URL=)(.*)/, '$1"$2"') });
  own("file: mode 400", { mode: 0o400 });
  own("file: mode 640", { mode: 0o640 });
  own("file: mode 604", { mode: 0o604 });
  own("file: mode 000", { mode: 0o000 });
  own("file: a link to a private file", { before: (dir, file) => { renameSync(file, `${file}.real`); symlinkSync(`${file}.real`, file); } });
  own("file: a pipe", { args: (file) => [`${file}.pipe`], before: (_d, file) => { execFileSync("mkfifo", ["-m", "600", `${file}.pipe`]); } });
  own("file: /dev/null", { args: () => ["/dev/null"] });
  own("file: a folder", { args: (file) => [path.dirname(file)] });
  own("file: 20 MB of comments", { text: (text) => `${"# a comment\n".repeat(1_700_000)}${text}` });
  own("file: a zero byte in the port", { text: (text) => text.replace("PORT=", "PORT=\0") });

  // Addresses.
  own("address: three slashes and a name", { show: true, text: (text, port) => text.replace(/WELL_URL=.*/, `WELL_URL=http:///a:b@127.0.0.1:${port}/secret-well`) });
  own("address: @ in the path", { text: (text) => text.replace("/secret-well", "/a@b/secret-well") });

  // Stricter answers.
  own("answer: a time without a fraction", { docker: { redis: "echo 'running healthy 0 2026-01-01T00:00:00Z'" } });
  own("answer: a time with one decimal, 2 restarts long ago", { docker: { redis: "echo 'running healthy 2 2026-01-01T00:00:00.5Z'" } });
  own("answer: never started", { docker: { redis: "echo 'created starting 0 0001-01-01T00:00:00Z'" } });
  own("answer: df 100%", { tools: { df: sh("printf 'Use%%\\n100%%\\n'") } });
  own("answer: df 5%", { tools: { df: sh("printf 'Use%%\\n  5%%\\n'") } });
  own("answer: df -", { tools: { df: sh("printf 'Use%%\\n   -\\n'") } });
  own("answer: the real df, free and date", { docker: { info: "echo /" }, tools: { df: sh('exec /usr/bin/df "$@"'), free: sh('exec /usr/bin/free "$@"') } });
  own("answer: urgent line without its end", { docker: { urgent: `printf '%s' '${GOOD}'` } });
  own("answer: urgent good line, then hangs", { docker: { urgent: `echo '${GOOD}'; ${HANG}` } });

  // The limits.
  own("limit: slow but well (urgent 11 s, erase 9 s, services 3 s)", {
    docker: { urgent: `/usr/bin/sleep 11; echo '${GOOD}'`, erase: "/usr/bin/sleep 9; echo result=ok" }, service: "slow" });
  for (const tool of ["date", "awk", "curl", "cmp"]) own(`limit: ${tool} hangs and is deaf to TERM`, { tools: { [tool]: sh(deaf) } });
  own("limit: date hangs, all the rest slow but well", {
    tools: { date: sh(HANG) }, docker: { urgent: `/usr/bin/sleep 11; echo '${GOOD}'`, erase: "/usr/bin/sleep 9; echo result=ok" }, service: "slow" });
  own("limit: job gets TERM while a deaf docker hangs", { docker: { urgent: deaf, redis: deaf }, kill: "SIGTERM" });
  own("limit: job gets KILL while a deaf docker hangs", { docker: { urgent: deaf, redis: deaf }, kill: "SIGKILL" });
  own("limit: a docker with a child of its own that keeps the lock", { docker: { redis: `/usr/bin/sleep 90 & echo '${state()}'` } });
  void REAL;
}
