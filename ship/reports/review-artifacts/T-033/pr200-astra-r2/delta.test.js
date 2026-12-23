const { app, BASE, DAY, iso, KEY, HOUR } = require("test-support/pr200");
const { sessionOf, deferred } = require("test-support/storageFakes");
const { flush } = require("test-support/mediaFakes");
const { REGISTER_FORM } = require("test-support/scopeHarness");
const { jsonResponse } = require("test-support/fixtures");
jest.mock("expo-crypto", () => ({randomUUID:jest.fn()}));
jest.mock("expo-secure-store", () => ({}));
const seed = {...sessionOf("A"), expiresAt:iso(BASE + DAY)};
const offline = async () => new Response(null, {status:503});
const warning = "You are signed out on this phone. The server did not confirm it, so this sign-in may stay valid there until it expires.";
const summary = h => [h.auth.getView().state.kind, h.storage.data.has(KEY)];
test("245 hour-sized clock corrections with no elapsed timer time", async () => {
 const h = app({seed,reply:offline});
 await h.auth.load(); await flush();
 for(const jump of [-HOUR,0,-HOUR,0]) {
   h.clock.nowMs = BASE + jump;
   h.auth.onForeground(); await flush();
 }
 expect(h.renewals()).toBe(1);
});
test.each([200,401,503])("deadline then late renewal %i",async status=>{
 const late=deferred();
 const h=app({seed,reply:()=>late.promise});
 await h.auth.load(); await flush();
 h.clock.advance(10000); await flush();
 expect(h.sent[0].init.signal.aborted).toBe(true);
 expect(summary(h)).toEqual(["signedIn",true]);
 late.resolve(jsonResponse(status===200 ? {expiresAt:iso(BASE+30*DAY)} : {},status));
 await flush(); await h.auth.settled();
 expect(summary(h)).toEqual(["signedIn",true]);
 expect(h.auth.getView().state.session.expiresAt).toBe(seed.expiresAt);
 expect(JSON.parse(h.storage.data.get(KEY)).expiresAt).toBe(seed.expiresAt);
});
test("DELETE all 200..599 statuses, no body read",async()=>{
 for(let status=200;status<=599;status++){
  const text=jest.fn(async()=>"");
  const h=app({seed,reply:async r=>r.method==="DELETE"?{status,ok:status<300,text}:offline()});
  await h.auth.load(); await flush(); await h.auth.signOut();
  expect([status, ...summary(h), h.auth.getView().error,text.mock.calls.length]).toEqual([status,"signedOut",false,[204,401].includes(status)?null:warning,0]);
 }
});
test.each([204,401,503])("DELETE after deadline %i",async status=>{
 const late=deferred();
 const h=app({seed,reply:r=>r.method==="DELETE"?late.promise:offline()});
 await h.auth.load(); await flush();
 const out=h.auth.signOut(); await flush(); h.clock.advance(4999); await flush();
 expect(summary(h)).toEqual(["signingOut",false]);
 h.clock.advance(1); await flush(); expect(summary(h)).toEqual(["signedOut",false]);
 await out;
 expect(h.auth.getView().error).toBe(warning);
 late.resolve(new Response(null,{status})); await flush();
 expect(h.auth.getView().error).toBe(warning);
});
test("a retry from a loading subscriber shares the ongoing read",async()=>{
 const h=app({seed,reply:offline});
 let nested; let once=true;
 h.auth.subscribe(()=>{ if(once){once=false;nested=h.auth.load();} });
 const initial=h.auth.load();
 await Promise.all([initial,nested]); await flush();
 expect(h.storage.log.filter(x=>x==='get '+KEY)).toHaveLength(1);
});
test("a retry issued during registration publication shows the saved session",async()=>{
 const h=app({reply:offline});
 await h.auth.load();
 let nested; let once=true;
 h.auth.subscribe(()=>{ if(once && h.auth.getView().state.kind==="signedIn"){once=false;nested=h.auth.load();} });
 await h.auth.register(REGISTER_FORM); await nested; await h.auth.settled();
 expect(summary(h)).toEqual(["signedIn",true]);
});
test("slow load plus registration with opening hook failure leaves loading",async()=>{
 const h=app({seed,reply:offline});
 const gate=deferred();
 h.storage.gates.set("get "+KEY,gate.promise);
 const pending=h.auth.load(); await flush();
 expect(h.storage.log).toContain("get "+KEY);
 const opened=h.owner.opened.bind(h.owner);
 h.owner.opened=()=>{throw new Error("open failed")};
 await h.auth.register(REGISTER_FORM);
 h.owner.opened=opened;
 gate.resolve(); await pending; await flush();
 expect(summary(h)).toEqual(["signedIn",true]);
});
test.each(["resolve","reject"])("slow read superseded by registration %s",async outcome=>{
 const h=app({seed,reply:offline});
 const gate=deferred(); h.storage.gates.set("get "+KEY,gate.promise);
 const pending=h.auth.load(); await flush();
 expect(h.storage.log).toContain("get "+KEY);
 await h.auth.register(REGISTER_FORM);
 gate[outcome](new Error("storage")); await pending; await h.auth.settled();
 expect(summary(h)).toEqual(["signedIn",true]);
 expect(h.auth.token()===sessionOf("B").sessionToken).toBe(true);
 expect(JSON.parse(h.storage.data.get(KEY)).accountId).toBe(sessionOf("B").accountId);
});
test("sign-out inside restore hook prevents publishing the old view",async()=>{
 const h=app({seed,reply:offline});
 const opened=h.owner.opened.bind(h.owner);
 let out;
 h.owner.opened=s=>{opened(s);out=h.auth.signOut()};
 const published=[];
 h.auth.subscribe(()=>published.push(h.auth.getView().state.kind));
 await h.auth.load(); await out;
 expect(published.includes("signedIn")).toBe(false);
 expect(h.renewals()).toBe(0);
 expect(summary(h)).toEqual(["signedOut",false]);
});
test("P4 alternative: newer renewal wins if the old request outlives its deadline",async()=>{
 const late=deferred(); let count=0;
 const fresh=iso(BASE+30*DAY);
 const h=app({seed,reply:async()=>++count===1?late.promise:jsonResponse({expiresAt:fresh},200)});
 await h.auth.load(); await flush();
 h.clock.advance(HOUR); await flush(); h.auth.onForeground(); await flush();
 expect(h.renewals()).toBe(2);
 late.resolve(jsonResponse({expiresAt:iso(BASE+29*DAY)},200));
 await flush(); await h.auth.settled();
 expect(h.auth.getView().state.session.expiresAt).toBe(fresh);
 expect(JSON.parse(h.storage.data.get(KEY)).expiresAt).toBe(fresh);
});
test("sign-out before load completes, failed read cannot interrupt erase",async()=>{
 const h=app({seed,reply:offline});
 const read=deferred(),erase=deferred();
 h.storage.gates.set("get "+KEY,read.promise);
 h.storage.gates.set("delete "+KEY,erase.promise);
 const load=h.auth.load();await flush();
 expect(h.storage.log).toContain("get "+KEY);
 const out=h.auth.signOut();
 read.reject(new Error("read failed"));
 await load;await flush();
 const interim=h.auth.getView().state.kind;
 erase.resolve();await out;
 expect([interim,...summary(h)]).toEqual(["signingOut","signedOut",false]);
});
test("P4 ordering after a completed load followed by another load while renewal is pending",async()=>{
 const late=deferred(); let count=0;
 const fresh=iso(BASE+30*DAY);
 const h=app({seed,reply:async()=>++count===1?late.promise:jsonResponse({expiresAt:fresh},200)});
 await h.auth.load(); await flush(); await h.auth.load(); await flush();
 expect(h.renewals()).toBe(2);
 late.resolve(jsonResponse({expiresAt:iso(BASE+29*DAY)},200));
 await flush(); await h.auth.settled();
 expect(h.auth.getView().state.session.expiresAt).toBe(fresh);
 expect(JSON.parse(h.storage.data.get(KEY)).expiresAt).toBe(fresh);
});
test("retry requested synchronously on storageError actually retries", async()=>{
 const h=app({seed,reply:offline});
 const first=deferred();
 h.storage.gates.set("get "+KEY,first.promise);
 let retry;
 h.auth.subscribe(()=>{if(!retry && h.auth.getView().state.kind==="storageError") retry=h.auth.load()});
 const initial=h.auth.load(); await flush();
 expect(h.storage.log).toContain("get "+KEY);
 first.reject(new Error("read failed"));
 await initial; expect(retry).toBeDefined(); await retry; await flush();
 expect([h.storage.log.filter(x=>x==="get "+KEY).length,...summary(h)]).toEqual([2,"signedIn",true]);
});
test("281 late 401 after a second renewal has succeeded and been saved",async()=>{
 const late=deferred(); let count=0;
 const fresh=iso(BASE+30*DAY);
 const h=app({seed,reply:async()=>++count===1?late.promise:jsonResponse({expiresAt:fresh},200)});
 await h.auth.load();await flush();
 h.clock.advance(10000);await flush();
 expect(h.sent[0].init.signal.aborted).toBe(true);
 h.clock.advance(HOUR);h.auth.onForeground();await flush();await h.auth.settled();
 expect(h.renewals()).toBe(2);
 expect(h.auth.getView().state.session.expiresAt).toBe(fresh);
 expect(JSON.parse(h.storage.data.get(KEY)).expiresAt).toBe(fresh);
 late.resolve(jsonResponse({},401));await flush();await h.auth.settled();
 expect(summary(h)).toEqual(["signedIn",true]);
});
