// Copy into apps/mobile/__tests__ after npm run build:shared.
// npm run test -w @yaarian/mobile -- --runInBand variants.test.ts
import { AuthController, STORAGE_CLEAR_TEXT, STORAGE_SAVE_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";
import { deferred, memoryStorage, sessionOf, type MemoryStorage } from "../test-support/storageFakes";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const A = sessionOf("A"), B = sessionOf("B");
const key = "yaarian.session", intent = "yaarian.cleanup", quiet = "yaarian.quietWindow." + A.accountId;
const form = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
const app = (s: MemoryStorage, replacement=B) => new AuthController(new SessionStore(s, () => INSTALL_ID), async () => ({ ...replacement, ageAssurance: "declared" }) as never);
const seed = () => memoryStorage({ "yaarian.installId": INSTALL_ID, [key]: JSON.stringify(A) });
const later = () => new Promise<void>(resolve => setImmediate(resolve));
async function restart(s: MemoryStorage) {
  const copy = memoryStorage(Object.fromEntries(s.data)), c = app(copy);
  await c.load();
  const state = c.getView().state;
  const restored = state.kind === "signedIn" ? state.session.accountId : state.kind;
  console.log({restored, ops:copy.log});
  expect(copy.data.has(intent)).toBe(false);
  return restored;
}
async function rejectA(s: MemoryStorage, c: AuthController) {
  await c.load();
  const del = s.deleteItem;
  s.deleteItem = async k => { if(k===key) throw Error("transient"); await del(k); };
  await c.sessionRejected(A.sessionToken);
  s.deleteItem = del;
  expect(c.getView().error).toContain(STORAGE_CLEAR_TEXT);
  expect(s.data.has(intent)).toBe(true);
  expect(JSON.parse(s.data.get(key)!).accountId).toBe(A.accountId);
}
it("preserves distinct account B with a reused token (synthetic collision)", async () => {
  const s=seed(), c=app(s,{...B,sessionToken:A.sessionToken});
  await rejectA(s,c); await c.register(form); await c.settled();
  expect(JSON.parse(s.data.get(key)!).accountId).toBe(B.accountId);
  expect(await restart(s)).toBe(B.accountId);
});
it("preserves B under legacy A intent",async()=>{
  const s=seed();
  s.data.set(intent,JSON.stringify({sessionKey:true,quietAccountId:A.accountId}));
  s.data.set(key,JSON.stringify(B));
  expect(await restart(s)).toBe(B.accountId);
});
it("replays a legacy A intent including its quiet key",async()=>{
  const s=seed(); s.data.set(quiet,"{}");
  s.data.set(intent,JSON.stringify({sessionKey:true,quietAccountId:A.accountId}));
  const c=app(s); await c.load();
  expect(c.getView().state.kind).toBe("signedOut");
  expect(s.data.has(quiet)).toBe(false);
});
it("restart after durable A intent before A delete",async()=>{
  const s=seed(), c=app(s), gate=deferred(); await c.load();
  s.gates.set("delete "+key,gate.promise);
  const pending=c.sessionRejected(A.sessionToken); await later();
  expect(s.log.at(-1)).toBe("delete "+key);
  expect(s.data.has(intent)).toBe(true);
  const restored=await restart(s); gate.resolve(); await pending;
  expect(restored).toBe("signedOut");
});
it.each([false,true])("B 401 with A intent pending, B delete fails once = %s",async fail=>{
  const s=seed(), c=app(s); await rejectA(s,c);
  await c.register(form); await c.settled();
  expect(s.data.has(intent)).toBe(true);
  expect(JSON.parse(s.data.get(key)!).accountId).toBe(B.accountId);
  if(fail) s.deleteItem=async()=>{throw Error("delete");};
  await c.sessionRejected(B.sessionToken);
  expect(await restart(s)).toBe("signedOut");
});
it.each(["signOut","401"])("B %s while A delete is pending and B save is queued must not revive rejected A",async action=>{
  const s=seed(), c=app(s), first=deferred(), second=deferred();
  await c.load();
  s.gates.set("delete "+key,first.promise);
  const rejected=c.sessionRejected(A.sessionToken); await later();
  expect(s.log.at(-1)).toBe("delete "+key);
  expect(s.data.has(intent)).toBe(true);
  expect(c.getView().state.kind).toBe("signedOut");
  await c.register(form);
  expect(c.getView().state.kind).toBe("signedIn");
  s.gates.set("delete "+key,second.promise);
  const ending=action==="401"?c.sessionRejected(B.sessionToken):c.signOut();
  first.reject(Error("one transient A delete failure")); await rejected; await later();
  expect(s.log.filter(op=>op==="delete "+key)).toHaveLength(2);
  expect(s.log.at(-1)).toBe("delete "+key);
  expect(s.log).not.toContain("set "+key);
  expect(JSON.parse(s.data.get(intent)!).quietAccountId).toBe(B.accountId);
  expect(JSON.parse(s.data.get(key)!).accountId).toBe(A.accountId);
  const restored=await restart(s); second.resolve(); await ending;
  expect(restored).toBe("signedOut");
});
it("A delete and B save fail, then restart during B sign-out must not revive rejected A",async()=>{
  const s=seed(), c=app(s), gate=deferred(); await rejectA(s,c);
  const set=s.setItem;
  s.setItem=async(k,v)=>{ if(k===key) throw Error("save"); await set(k,v); };
  await c.register(form); await c.settled();
  expect(c.getView().notice).toBe(STORAGE_SAVE_TEXT);
  s.gates.set("delete "+key,gate.promise);
  const pending=c.signOut(); await later();
  expect(s.log.at(-1)).toBe("delete "+key);
  expect(JSON.parse(s.data.get(intent)!).quietAccountId).toBe(B.accountId);
  const restored=await restart(s); gate.resolve(); await pending;
  expect(restored).toBe("signedOut");
});
