/** T-033 S3d, fresh Opus round 1: the claim "a sign-out drain no longer drops what is left" after a foreign 401. */
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { FRIENDSHIP, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, iso, type Sent } from "../test-support/pr200";
import { deferred, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

test.each([["foreign", "<html/>", [true, false]], ["ours", JSON.stringify({ error: "unauthorized" }), [true]]] as const)(
  "D1 sign-out with OFF pending behind an ON whose answer is a 401 (%s)",
  async (_whose, body, expected) => {
    const first = deferred<Response>();
    const puts: boolean[] = [];
    const h = app({
      seed: { ...sessionOf("A"), expiresAt: iso(BASE + 30 * DAY) },
      reply: async (s: Sent) => {
        if (s.method === "DELETE") return new Response(null, { status: 204 });
        if (s.url.endsWith("/renew")) return jsonResponse({ expiresAt: iso(h.clock.nowMs + 30 * DAY) }, 200);
        if (s.method === "PUT") {
          const { enabled } = JSON.parse(String(s.init.body)) as { enabled: boolean };
          puts.push(enabled);
          return puts.length === 1 ? first.promise : jsonResponse({ friendshipId: FRIENDSHIP, warmedUp: true, mine: enabled, mutual: false }, 200);
        }
        return jsonResponse({ friendshipId: FRIENDSHIP, warmedUp: true, mine: false, mutual: false }, 200);
      },
    });
    await h.auth.load();
    await flush();
    const sync = consentSyncFor(h.owner.current()!, FRIENDSHIP as never)!;
    sync.attach();
    await sync.load();
    sync.flip(true);
    sync.flip(false);
    const done = h.auth.signOut();
    await flush();
    first.resolve(new Response(body, { status: 401 }));
    await flush();
    await done;
    expect(puts).toEqual(expected);
    expect(h.deletes()).toBe(1);
    expect(h.auth.getView().state.kind).toBe("signedOut");
  },
);
