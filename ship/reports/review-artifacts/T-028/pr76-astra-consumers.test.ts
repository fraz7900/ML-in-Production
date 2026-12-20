import { ApiClient } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { parseServerFrame } from "../src/events/serverEvents";
import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import { QuietHoursSync } from "../src/session/quietHoursSync";
import { SessionStore } from "../src/session/sessionStore";
import { jsonResponse, TOKEN } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const base = { receiveCalls: true, quietHours: null };
const frame = (settings: unknown) => ({ v: 1, eventId: "evt_" + "a".repeat(22), type: "call_settings.updated", settings });
const parse = (settings: unknown) => parseServerFrame(JSON.stringify(frame(settings)));

it.each([true, false])("writer, event, quiet-hours save and resync, versioned=%s", async (versioned) => {
  let state: object = base;
  let rev = 1;
  const reply = () => versioned ? { ...state, revision: rev } : state;
  const puts: unknown[] = [];
  const client = new ApiClient({ baseUrl: "", getToken: () => TOKEN, fetchImpl:
    (async (url: string, init: RequestInit) => {
      expect(url).toBe("/v1/me/call-settings");
      if (init.method === "PUT") {
        state = JSON.parse(init.body as string);
        puts.push(state);
        rev++;
      } else {
        expect(init.method).toBe("GET");
        expect(init.body).toBeUndefined();
      }
      return jsonResponse(reply());
    }) as typeof fetch });
  const bus = new EventBus();
  const listener = jest.fn();
  bus.subscribe(listener);
  const event = parse(reply());
  if (event.kind === "event") bus.publish(event.event);
  expect(listener).toHaveBeenCalledWith(frame(reply()));
  const writer = new CallSettingsWriter(client);
  const session = sessionOf("A");
  const memory = memoryStorage();
  const store = new SessionStore(memory);
  await store.save(session);
  let offset = 0;
  const sync = new QuietHoursSync({ session, store, writer, offsetMinutes: () => offset });
  const local = { startLocalMinute: 1320, endLocalMinute: 300 };
  const first = { startUtcMinute: 1320, endUtcMinute: 300 };
  const second = { startUtcMinute: 1380, endUtcMinute: 360 };
  const saved = await sync.saveLocalWindow(local);
  expect(saved).toEqual({ settings: reply(), remembered: true });
  await writer.update(fresh => ({ ...fresh, receiveCalls: false }));
  offset = 60;
  await sync.resync();
  expect(await store.loadQuietWindow(session)).toEqual({ accountId: session.accountId, ...local, confirmedUtc: second });
  expect([...memory.data.values()].join("")).not.toContain("revision");
  await sync.saveLocalWindow(null);
  expect(await store.loadQuietWindow(session)).toBeNull();
  expect(puts).toEqual([
    { receiveCalls: true, quietHours: first },
    { receiveCalls: false, quietHours: first },
    { receiveCalls: false, quietHours: second },
    { receiveCalls: false, quietHours: null }
  ]);
});

it("strict reply, event and request validation", async () => {
  for (const fields of [
    { revision: 0 }, { revision: -1 }, { revision: 1.5 }, { revision: "1" }, { revision: null },
    { revision: Number.MAX_SAFE_INTEGER + 1 }, { revision: 1, extra: true },
    { quietHours: { startUtcMinute: 1, endUtcMinute: 2, revision: 1 } }
  ]) {
    const invalid = { ...base, ...fields };
    const fetchImpl = jest.fn(async () => jsonResponse(invalid));
    const client = new ApiClient({ baseUrl: "", getToken: () => TOKEN, fetchImpl });
    await expect(client.getCallSettings()).rejects.toMatchObject({ code: "invalid_response" });
    await expect(client.setCallSettings(base)).rejects.toMatchObject({ code: "invalid_response" });
    expect(parse(invalid)).toEqual({ kind: "ignored" });
    await expect(client.setCallSettings(invalid)).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  }
});
