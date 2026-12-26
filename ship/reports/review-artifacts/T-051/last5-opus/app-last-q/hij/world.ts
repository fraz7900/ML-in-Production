// Review only: the app's own wiring (owner, client, controller, scope, call and practice runtimes), a fetch the test
// answers, and stand-ins for microphone, room and audio session.
import { callRuntimeFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/calls/callScope";
import { createAudioQueue } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/calls/audioQueue";
import { practiceRuntimeFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/practice/practiceScope";
import { appOwnerFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { safetyOutboxFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { FakeClock, callAt, incoming, iso, ringing } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/mediaFakes";
import { deferred, memoryStorage, sessionOf } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";

export { FRIEND, FRIENDSHIP, ME, flush, jsonResponse, iso, ringing, incoming, callAt, deferred, sessionOf, INSTALL_ID };
export const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
export const KEY = "yaarian.session";
export const forbidden = () => jsonResponse({ error: "suspended" }, 403);
export const suspendedUntil = (until: string | null, reason = "spam") => ({ status: "suspended", until, reason });
export const roomToken = () => jsonResponse({ token: "aaa.bbb.ccc", serverUrl: "wss://rtc.example.test", expiresAt: iso(Date.now() + 30_000) });

export interface Sent { line: string; body: any; auth: string | null; signal: AbortSignal | undefined }
type Answer = () => Response | Promise<Response>;

export async function world() {
  const log: string[] = [];
  const clock = new FakeClock();
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const sent: Sent[] = [];
  const answers = new Map<string, Answer>();
  const server = { barred: false, status: (() => jsonResponse(suspendedUntil(null))) as Answer, renew: (() => jsonResponse({ expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() })) as Answer };
  /** Like a real fetch: an abort breaks a request off, unless the server's answer is already on its way. */
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length);
    const line = `${init.method} ${path}`;
    const headers = new Headers(init.headers);
    sent.push({ line, body: init.body === undefined ? undefined : JSON.parse(init.body as string), auth: headers.get("authorization"), signal: init.signal ?? undefined });
    log.push(`net:${line}`);
    if (path === "/v1/account/status") return server.status();
    if (path === "/v1/session/renew") return server.renew();
    if (path === "/v1/session") return new Response(null, { status: 204 });
    const answer = answers.get(line);
    if (answer !== undefined) return answer();
    return server.barred ? forbidden() : jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  owner.screenShown();
  await flush();
  const rooms: FakeRoom[] = [];
  const capture = new FakeCapture(log);
  const audio = new FakeAudioBridge(log);
  const roomSetup: { change: (room: FakeRoom) => void } = { change: () => undefined };
  const native = {
    audio: createAudioQueue(audio), capture,
    createRoom: () => { const room = new FakeRoom(log); roomSetup.change(room); rooms.push(room); return room; },
    guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined },
  };
  const options = { selfId: ME, environment: "test" as const, native, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true };
  const scope = () => owner.scopes.current()!;
  const calls = () => callRuntimeFor(scope(), options);
  const practice = () => practiceRuntimeFor(scope(), { selfId: ME as never, calls: calls(), now: clock.now, setTimer: clock.setTimer });
  const box = () => safetyOutboxFor(scope());
  const hold = (line: string) => { const wait = deferred<Response>(); answers.set(line, () => wait.promise); return wait; };
  const lines = (from = 0) => sent.slice(from).map((item) => item.line);
  /** Any other request of the session meets the refusal. What is true in the very step in which the caller hears it. */
  const refused = async () => {
    server.barred = true;
    const at = sent.length + 1;
    let seen: { log: string[]; tracks: string[]; rooms: string[]; barred: boolean } | null = null;
    await scope().api.listFriends().catch(() => {
      seen = { log: [...log], tracks: capture.tracks.map((t) => `${t.live ? "LIVE" : "off"}`), rooms: rooms.map((r) => `${r.connected ? "IN" : "out"}:${r.disconnects}`), barred: owner.auth.getView().barred !== null };
    });
    return { seen: seen!, at };
  };
  const pass = async (ms: number) => { for (let gone = 0; gone < ms; gone += 500) { clock.advance(500); await flush(); } };
  return { ...owner, log, clock, storage, store, sent, answers, server, fetchImpl, rooms, capture, audio, roomSetup, native, options, scope, calls, practice, box, hold, lines, refused, pass };
}
export type World = Awaited<ReturnType<typeof world>>;

