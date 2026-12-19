// Copy to apps/mobile/__tests__ and run jest --runInBand legacy.test.ts.
import { SessionStore } from "../src/session/sessionStore";
import { memoryStorage,sessionOf } from "../test-support/storageFakes";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
it("honors an old quiet-only A intent that explicitly excludes the shared session",async()=>{
  const A=sessionOf("A"), B=sessionOf("B"), quiet="yaarian.quietWindow."+A.accountId;
  const storage=memoryStorage({
    "yaarian.cleanup":JSON.stringify({sessionKey:false,quietAccountId:A.accountId}),
    "yaarian.session":JSON.stringify(B), [quiet]:"{}"
  });
  const restored=await new SessionStore(storage).load(new Date("2026-12-19"));
  console.log(storage.log);
  expect({restored:restored?.accountId,oldQuiet:storage.data.has(quiet)})
    .toEqual({restored:B.accountId,oldQuiet:false});
});
