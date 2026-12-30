
// ---- Review T-051 H6, round 1, Opus. Every case says what the brief or README asks for: red at 5387add71 is a finding.
import { renameSync, copyFileSync } from "node:fs";
type World = ReturnType<typeof world>;
const change = (at: World, more: object) =>
  writeFileSync(join(at.dir, "state.json"), JSON.stringify({ ...at.state(), ...more }));
const Y: Setup = { live: "y", ready: "y", previous: "a", db: PLUS("") };

describe("review", { concurrency: 4 }, () => {
  // F-T-051-1030
  for (const [title, left] of [
    ["cut between create and start", { state: "created", health: "none", restarts: 0 }],
    ["cut in the wait", { state: "running", health: "starting", restarts: 0 }],
  ] as const) {
    it(`1030 back past yes, ${title}: the same command again goes on`, async () => {
      const at = world({ ...Y, fault: { step: "up", how: "cut" } });
      await at.run("back");
      change(at, { fault: undefined, container: { image: id("a"), ...left } });
      assert.match((await at.run("status")).out, /cut off on the way to a .*run it again/);
      const again = await at.run("back");
      assert.equal(again.code, 0, again.out);
    });
  }
  it("1030 back past yes did not become ready: `back` tries it again, as its last line says", async () => {
    const at = world(Y);
    change(at, { images: { ...at.state().images, [id("a")]: { ...IMAGES.a, broken: true } } });
    const first = await at.run("back");
    assert.match(first.out, /`back` tries it again/);
    change(at, { images: { ...at.state().images, [id("a")]: IMAGES.a } });
    const again = await at.run("back");
    assert.equal(again.code, 0, again.out);
  });
  it("1030 the way out named by `deploy` after that is not `back` again", async () => {
    const at = world({ ...Y, fault: { step: "up", how: "cut" } });
    await at.run("back");
    change(at, { fault: undefined, container: { image: id("a"), state: "created", health: "none", restarts: 0 } });
    const deployed = await at.run("deploy", "a");
    const back = await at.run("back");
    assert.ok(!(/Use `back`/.test(deployed.out) && back.code === 1), deployed.out + back.out);
  });

  // F-T-051-1031
  it("1031 back after a cut-off deploy whose migration (`no`) commits before the stop: the old one is not started", async () => {
    const at = world({ live: "n", runs: "n", ready: "b", previous: "b", pending: "n" });
    change(at, { late: true, container: { image: id("n"), state: "running", health: "starting", restarts: 0 } });
    const back = await at.run("back");
    const now = at.state();
    assert.ok(now.db.includes("048_new.sql"), "the case did not reach its point");
    assert.ok(!(now.container.image === id("b") && now.container.state === "running"), "old server on 048 (no): " + back.out);
  });
  it("1031 the same with `deploy` of an image without that migration", async () => {
    const at = world({ live: "n", runs: "n", ready: "b", previous: "b", pending: "n" });
    change(at, { late: true, container: { image: id("n"), state: "running", health: "starting", restarts: 0 } });
    const other = await at.run("deploy", "c");
    const now = at.state();
    assert.ok(now.db.includes("048_new.sql"), "the case did not reach its point");
    assert.ok(!(now.container.image === id("c") && now.container.state === "running"), "old server on 048 (no): " + other.out);
  });

  // F-T-051-1032
  it("1032 the settings file is saved by an editor (new file, same name) during a deploy: the second still ends at once", async () => {
    const at = world(deploy("stop", "hang"));
    const first = at.start(["deploy", "c"]);
    for (let waited = 0; !at.state().log.includes("stop"); waited += 20) {
      assert.ok(waited < 10_000, "the first never reached the stop");
      await sleep(20);
    }
    copyFileSync(at.settings, `${at.settings}.new`);
    chmodSync(`${at.settings}.new`, 0o600);
    renameSync(`${at.settings}.new`, at.settings);
    const seen = await at.run("status");
    const second = await at.run("back");
    await first.done;
    assert.match(seen.out, /is running now/, seen.out);
    assert.match(second.out, /another_is_running/, second.out);
  });

  // F-T-051-1033
  it("1033 status does not promise a `back` that is refused", async () => {
    const at = world({ live: "n", ready: "n", previous: "b", db: PLUS("") });
    const seen = await at.run("status");
    const back = await at.run("back");
    assert.ok(!(/back would start: b/.test(seen.out) && /back_refused/.test(back.out)), seen.out + back.out);
  });

  // F-T-051-1039
  it("1039 cut while Compose replaced the container, two are left: status answers and the same deploy again ends it", async () => {
    const at = world({ live: "c", runs: "b", down: true, ready: "b", previous: "b", pending: "c" });
    change(at, { two: true });
    const seen = await at.run("status");
    const again = await at.run("deploy", "c");
    assert.doesNotMatch(seen.out, /docker_does_not_answer/);
    assert.equal(again.code, 0, again.out);
  });

  // F-T-051-1034
  it("1034 two images hold different lines for one file: the `no` counts", async () => {
    const at = world({ live: "n", runs: "y", ready: "a", previous: "a", pending: "n", db: PLUS("") });
    change(at, { container: { image: id("y"), state: "running", health: "starting", restarts: 0 } });
    const back = await at.run("back");
    assert.equal(back.code, 1, back.out);
  });

  // F-T-051-1035: the line that the check in services/backend lets through.
  it("1035 a blank after `-- back: yes` passes the backend's check: the script takes it too", async () => {
    const at = world(Y);
    change(at, { images: { ...at.state().images, [id("y")]: { ...IMAGES.y, migrations: PLUS("-- back: yes ") } } });
    const back = await at.run("back");
    assert.equal(back.code, 0, back.out);
  });

  // F-T-051-1036
  it("1036 a mark left by a cut does not hide the version that was put in by hand and serves", async () => {
    const at = world({ live: "c", runs: "c", ready: "b", previous: "b", pending: "a" });
    const failed = await at.run("deploy", "d");
    assert.equal(at.state().container.image, id("c"), failed.out);
  });

  // F-T-051-1037: words.
  it("1037 a compose that cannot read the settings is not called a silent Docker or a wrong image", async () => {
    const at = world({ ...B_AFTER_A, fault: { step: "config", how: "fail" } });
    assert.doesNotMatch((await at.run("deploy", "c")).out, /settings_image_not_live/);
  });

  // F-T-051-1038
  it("1038 an exported function of the caller's shell does not take the place of a command", async () => {
    const at = world(B_AFTER_A);
    const child = spawn("bash", [SCRIPT, at.settings, "status"], { env: { PATH: `${at.dir}:${process.env.PATH}`, HOME: at.dir,
      "BASH_FUNC_flock%%": "() { echo CALLERS-FUNCTION; }" } });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk));
    await new Promise((resolve) => child.on("close", resolve));
    assert.doesNotMatch(out, /CALLERS-FUNCTION/);
  });
});
const B_AFTER_A: Setup = { live: "b", ready: "b", previous: "a" };
const deploy = (step: string, how: string): Setup => ({ ...B_AFTER_A, fault: { step, how } });
