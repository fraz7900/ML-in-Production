// From projects/yaarian/apps/mobile run bash ../../../../data/run2/repro.sh
const mobile = process.cwd();
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
const { app, BASE, DAY, HOUR, KEY, iso, hangs } = require(mobile + "/test-support/pr200");
const { deferred, sessionOf } = require(mobile + "/test-support/storageFakes");
const { flush } = require(mobile + "/test-support/mediaFakes");
const { jsonResponse } = require(mobile + "/test-support/fixtures");
const { SIGN_OUT_UNCONFIRMED_TEXT } = require(mobile + "/src/session/authController");
const seed = {...sessionOf("A"), expiresAt: iso(BASE + DAY)};
const renewed = {expiresAt: iso(BASE + 30*DAY)};
function expiries(h) {
  return [h.auth.getView().state.session.expiresAt, JSON.parse(h.storage.data.get(KEY)).expiresAt];
}

test("241 only 200 may advance the stored and current expiry", async () => {
  const h = app({seed, reply: async () => jsonResponse(renewed, 202)});
  await h.auth.load(); await flush(); await h.auth.settled();
  h.clock.advance(HOUR); h.auth.onForeground(); await flush();
  expect([expiries(h), h.renewals()]).toEqual([[seed.expiresAt, seed.expiresAt], 2]);
});

// As in RN's whatwg-fetch, the transport has completed and text() is a separate async read.
function slowBody(status) {
  const response = new Response(null, {status});
  const gate = deferred();
  response.text = jest.fn(() => gate.promise);
  return {response, gate};
}
test("242 renewal abort at 10s must free the attempt and discard a delayed body", async () => {
  const {response, gate} = slowBody(200);
  let attempts = 0;
  const h = app({seed, reply: async () => ++attempts === 1 ? response : new Response(null,{status:503})});
  await h.auth.load(); await flush();
  expect(response.text).toHaveBeenCalled();
  h.clock.advance(9999); expect(h.sent[0].init.signal.aborted).toBe(false);
  h.clock.advance(1); await flush(); expect(h.sent[0].init.signal.aborted).toBe(true);
  h.clock.advance(HOUR); h.auth.onForeground(); await flush();
  gate.resolve(JSON.stringify(renewed)); await flush(); await h.auth.settled();
  expect([h.renewals(), expiries(h)]).toEqual([2, [seed.expiresAt, seed.expiresAt]]);
});
test.each([503,401])("243 DELETE %i cannot hold sign-out waiting for its body beyond 5s", async status => {
  const {response, gate} = slowBody(status);
  const h = app({seed, reply: async r => r.method === "DELETE" ? response : jsonResponse(renewed,200)});
  await h.auth.load(); await flush();
  const done = h.auth.signOut(); await flush();
  expect(h.deletes()).toBe(1);
  expect(h.storage.data.has(KEY)).toBe(false);
  h.clock.advance(5000); await flush();
  const atLimit = h.auth.getView();
  gate.resolve("{}"); await done;
  expect([atLimit.state.kind, atLimit.error]).toEqual(["signedOut", status===401 ? null : SIGN_OUT_UNCONFIRMED_TEXT]);
});
test("244 two overlapping load calls on one controller do not issue concurrent renewals", async () => {
  const h = app({seed, reply: hangs});
  await Promise.all([h.auth.load(),h.auth.load()]); await flush();
  const active = h.sent.filter(r => !r.init.signal.aborted).length;
  h.clock.advance(10000); await flush();
  expect(active).toBe(1);
});
test("245 repeated small backward clock corrections do not bypass the hourly limit", async () => {
  const h=app({seed,reply:async()=>new Response(null,{status:503})});
  await h.auth.load(); await flush();
  for(let i=0;i<3;i++) {h.clock.nowMs -= 1000; h.auth.onForeground(); await flush();}
  expect(h.renewals()).toBe(1);
});

test("244 overlapping retries must not let a late restore renew and rewrite an erased session", async () => {
  const del = deferred(), read = deferred();
  let renews = 0;
  const h = app({seed,reply:async r => {
    if(r.method === "DELETE") return del.promise;
    if(++renews===1) return new Response(null,{status:503});
    return jsonResponse(renewed,200);
  }});
  const get = h.storage.getItem;
  let reads=0;
  h.storage.getItem = async key => {
    if(key===KEY) {
      reads++;
      if(reads===1) throw Error("storage");
      if(reads===3) await read.promise;
    }
    return get(key);
  };
  await h.auth.load();
  expect(h.auth.getView().state.kind).toBe("storageError");
  // Two Try again events. First succeeds and makes Sign out available.
  const first = h.auth.load(), second = h.auth.load();
  await first; await flush();
  expect(h.auth.getView().state.kind).toBe("signedIn");
  const out=h.auth.signOut(); await flush();
  expect(h.deletes()).toBe(1);
  read.resolve(); await second; await flush(); await h.auth.settled();
  const during = h.auth.getView().state.kind;
  del.resolve(new Response(null,{status:503})); await out; await flush();
  expect(h.storage.log).toContain("delete "+KEY);
  const restart = app({storage:h.storage,reply:async()=>new Response(null,{status:503})});
  await restart.auth.load(); await flush();
  expect([during,h.renewals(),h.storage.data.has(KEY),restart.auth.getView().state.kind])
    .toEqual(["signingOut",1,false,"signedOut"]);
});

const {REGISTER_FORM} = require(mobile + "/test-support/scopeHarness");
test("246 after renewal recovers a failed registration write the storage warning is stale", async () => {
  const h=app();
  await h.auth.load();
  const failing=deferred();
  h.storage.gates.set("set "+KEY, failing.promise);
  await h.auth.register(REGISTER_FORM); await flush();
  expect(h.storage.log).toContain("set "+KEY);
  failing.reject(Error("store failed")); await h.auth.settled();
  expect(h.auth.getView().saveStatus).toEqual("failed");
  expect(h.storage.data.has(KEY)).toBe(false);
  h.clock.advance(HOUR);
  // B's stored expiry fixture is in 2099, so the foreground rule applies.
  h.auth.onForeground(); await flush(); await h.auth.settled();
  expect(h.renewals()).toBe(1);
  const restart=app({storage:h.storage,reply:async()=>new Response(null,{status:503})});
  await restart.auth.load(); await flush();
  expect(restart.auth.token() !== null && restart.auth.token() === h.auth.token()).toBe(true);
  expect(h.auth.getView().notice).toBeNull();
});

test("control: slow failed expiry write, sign-out, then a second registration leaves only B", async () => {
  const h=app({seed});
  const gate=deferred();
  h.storage.gates.set("set "+KEY,gate.promise);
  await h.auth.load(); await flush();
  expect(h.storage.log).toContain("set "+KEY);
  const done=h.auth.signOut(); await flush();
  expect(h.deletes()).toBe(1);
  gate.reject(Error("write failed")); await done;
  await h.auth.register(REGISTER_FORM); await h.auth.settled();
  const restart=app({storage:h.storage,reply:async()=>new Response(null,{status:503})});
  await restart.auth.load(); await flush();
  expect(restart.auth.token() === sessionOf("B").sessionToken).toBe(true);
});

test("control: an abort-aware fetch sees the renewal signal at exactly 10 s", async () => {
  const h=app({seed,reply:hangs});
  await h.auth.load(); await flush();
  h.clock.advance(9999); expect(h.sent[0].init.signal.aborted).toBe(false);
  h.clock.advance(1); await flush(); expect(h.sent[0].init.signal.aborted).toBe(true);
  h.clock.advance(HOUR); h.auth.onForeground(); await flush();
  expect(h.renewals()).toBe(2);
  h.clock.advance(10000); await flush();
});

test("247 an eligible foreground during a live request must not start another one", async () => {
  const h=app({seed,reply:hangs});
  await h.auth.load(); await flush();
  h.clock.nowMs += HOUR; // change the wall clock without firing the 10s timer
  h.auth.onForeground(); await flush();
  expect(h.renewals()).toBe(1);
  h.clock.advance(10000); await flush();
});
test("248 the notice matches D-289 after an unconfirmed sign-out", async () => {
  const h=app({seed,reply:async()=>new Response(null,{status:503})});
  await h.auth.load(); await h.auth.signOut();
  expect(h.auth.getView().error).toBe("You are signed out on this phone. The server did not confirm it, so this sign-in may stay valid there until it expires.");
});
