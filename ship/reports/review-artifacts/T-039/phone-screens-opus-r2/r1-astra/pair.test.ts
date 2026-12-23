/** T-039 S4.1: `dev/pairing.ts` against a small in-memory server that keeps the product rules the steps rely on. */
import type { AccountId, FriendRequest, Friendship, FriendshipId } from "@yaarian/shared";

import { pairPhones, type PairingApi, type PairingOptions } from "../../projects/yaarian/apps/mobile/dev/pairing";
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";

const A = "acct_AAAAAAAAAAAAAAAAAAAAAA" as AccountId;
const B = "acct_BBBBBBBBBBBBBBBBBBBBBB" as AccountId;
const C = "acct_CCCCCCCCCCCCCCCCCCCCCC" as AccountId;

function server() {
  const profiles = new Set<AccountId>();
  const requests: FriendRequest[] = [];
  const friends: { pair: AccountId[]; id: FriendshipId }[] = [];
  const messages: { from: AccountId }[] = [];
  const consent = new Set<AccountId>();
  const writes: string[] = [];
  const warm = () => new Set(messages.map((message) => message.from)).size >= 2;
  const mutual = () => consent.size >= 2;

  /** The API as one signed-in phone sees it. */
  const api = (me: AccountId): PairingApi => {
    const state = () => ({ friendshipId: "f" as FriendshipId, mine: consent.has(me), mutual: mutual(), warmedUp: warm() });
    const written = (name: string) => void writes.push(`${name} ${me === A ? "A" : "B"}`);
    const friendship = (other: AccountId, id: FriendshipId) => ({ id, friend: other, friendHandle: "x", since: "" }) as Friendship;
    return {
      getCatalog: async () => ({ interests: ["chess", "music"], languages: ["ur", "en"] }) as never,
      saveMyProfile: async () => {
        profiles.add(me);
        return {} as never;
      },
      discover: async () => ({ items: [...profiles].filter((id) => id !== me).map((accountId) => ({ accountId })), nextCursor: null }) as never,
      listFriends: async () => ({ items: friends.filter((f) => f.pair.includes(me)).map((f) => friendship(f.pair.find((id) => id !== me)!, f.id)) }),
      listFriendRequests: async () => ({ items: requests.filter((r) => r.from === me || r.to === me) }),
      sendFriendRequest: async (input) => {
        written("request");
        const request = { id: `r${requests.length}`, from: me, to: (input as { to: AccountId }).to, status: "pending" } as FriendRequest;
        requests.push(request);
        return request;
      },
      actOnFriendRequest: async (input) => {
        written("accept");
        const index = requests.findIndex((r) => r.id === (input as { requestId: string }).requestId);
        requests[index] = { ...requests[index]!, status: "accepted" };
        friends.push({ pair: [requests[index]!.from, me], id: "f" as FriendshipId });
        return requests[index]!;
      },
      listMessages: async () => ({ items: messages as never }),
      sendMessage: async () => {
        written("message");
        messages.push({ from: me });
        return {} as never;
      },
      getCallConsent: async () => state(),
      setCallConsent: async () => {
        written("consent");
        if (!warm()) throw new ApiError("not_warmed_up" as never, 403);
        consent.add(me);
        return state();
      },
    };
  };
  return { api, profiles, writes, consent };
}

const granted = async () => "granted" as const;
const run = (api: PairingApi, me: AccountId, extra: Partial<PairingOptions> = {}) =>
  pairPhones({ api, me, requestMicrophone: granted, pollMs: 2, stepLimitMs: 400, ...extra });
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ONCE_EACH = ["accept B", "consent A", "consent B", "message A", "message B", "request A"];

import {resolveBackendOrigins} from "../../projects/yaarian/apps/mobile/src/config";
test("1081: phone command must use its own backend even with inherited API URL",()=>{
  // startMetroProcess inherits the shell's URL, and CallHarness uses loadBackendOrigins.
  const metroEnv={EXPO_PUBLIC_API_URL:"https://staging.example.org",EXPO_PUBLIC_APP_ENV:"development",EXPO_PUBLIC_CALL_HARNESS:"1"} as const;
  expect(resolveBackendOrigins(metroEnv.EXPO_PUBLIC_API_URL,metroEnv.EXPO_PUBLIC_APP_ENV)).toEqual({ok:true,http:"http://127.0.0.1:3000",ws:"ws://127.0.0.1:3000"});
});

test("1082: reopen with one friend and a third matching account",async()=>{
  const s=server();
  await Promise.all([run(s.api(A),A),run(s.api(B),B)]);
  s.profiles.add(C);
  const api=s.api(A);
  expect((await api.discover({interests:["chess"],languages:["ur"]})).items).toHaveLength(2);
  expect(await run(api,A)).toMatchObject({ok:false,reason:"ambiguous"});
});

test("1083: a permission request that never returns has a step limit",async()=>{
  const s=server();
  await Promise.all([run(s.api(A),A),run(s.api(B),B)]);
  const pending=run(s.api(A),A,{stepLimitMs:30,requestMicrophone:()=>new Promise(()=>{})});
  expect(await Promise.race([pending,later(100).then(()=>"still waiting")])).toMatchObject({ok:false,step:"microphone",reason:"timeout"});
});

test("1084: a timed-out consent read must not initiate a write after timeout",async()=>{
  const s=server();
  await Promise.all([run(s.api(A),A),run(s.api(B),B)]);
  const api=s.api(A);
  s.consent.delete(A);
  const warmed=await api.getCallConsent("f" as FriendshipId);
  let release!:()=>void;
  jest.spyOn(api,"getCallConsent").mockResolvedValueOnce(warmed).mockImplementationOnce(()=>new Promise(resolve=>{
    release=()=>resolve(warmed);
  }));
  const write=jest.spyOn(api,"setCallConsent");
  expect(await run(api,A,{stepLimitMs:30})).toMatchObject({ok:false,step:"consent",reason:"timeout"});
  release();
  await later(1);
  expect(write).not.toHaveBeenCalled();
});

test("1085: local success even when the other phone denied permission",async()=>{
  const s=server();
  const [a,b]=await Promise.all([run(s.api(A),A),run(s.api(B),B,{requestMicrophone:async()=>"denied"})]);
  expect(b).toMatchObject({ok:false,reason:"microphone_denied"});
  expect(a.ok).toBe(true);
});

test("a minute apart with the real poll interval",async()=>{
  jest.useFakeTimers();
  try {
    const s=server();
    const api=s.api(A);
    const searches=jest.spyOn(api,"discover");
    const a=pairPhones({api,me:A,requestMicrophone:granted});
    await jest.advanceTimersByTimeAsync(59999);
    expect(searches).toHaveBeenCalledTimes(20);
    const b=pairPhones({api:s.api(B),me:B,requestMicrophone:granted});
    await jest.advanceTimersByTimeAsync(60000);
    expect([(await a).ok,(await b).ok]).toEqual([true,true]);
    expect(s.writes.sort()).toEqual(ONCE_EACH);
  } finally {jest.useRealTimers();}
});
