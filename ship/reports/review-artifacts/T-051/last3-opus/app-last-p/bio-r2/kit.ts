// Review only, round 2: the signed-in app with the real React and a server whose answers can be held back.
import { mount } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/realApp/mount"; // first
import * as React from "react";

import { ApiClient } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/api/client";
import { SignedInApp } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src/SignedInApp";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
import { sessionOf } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/test-support/storageFakes";

export { FRIEND, FRIENDSHIP, ME, jsonResponse, makeRequest, mount };
export const A = "acct_FFFFFFFFFFFFFFFFFFFFFF";
export const B = "acct_HHHHHHHHHHHHHHHHHHHHHH";
type Json = Record<string, unknown>;
export const friendship = (id: string, friend: string, friendHandle: string, opener?: Json): Json => ({ id, friend, friendHandle, since: "2026-12-25T10:00:00.000Z", ...(opener ? { opener } : {}) });
export const FOX = friendship(FRIENDSHIP, FRIEND, "calm_fox");
export const WITH_A = friendship("fshp_YYYYYYYYYYYYYYYYYYYYYY", A, "quiet_owl", { askedBy: A, introPromptId: "ask_tea" });
export const WITH_B = friendship("fshp_ZZZZZZZZZZZZZZZZZZZZZZ", B, "slow_hare", { askedBy: B, introPromptId: "ask_song" });

export interface Held {
  line: string;
  /** What the server would say to it at this moment. */
  now: () => Promise<Response>;
  /** What it would have said when the request came. */
  then: Response;
  answer: (response: Response) => void;
}

export function world({ profile = {}, own = {} }: { profile?: Json; own?: { friends?: Json[]; discovery?: Json[] } } = {}) {
  const server = {
    profile: { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"], bio: "first words", ...profile } as Json,
    friends: own.friends ?? [FOX],
    discovery: own.discovery ?? [],
    catalog: { interests: ["music", "chess"], languages: ["en", "ur"] },
    requests: [
      makeRequest({ id: "freq_AAAAAAAAAAAAAAAAAAAAAA", from: A, introPromptId: "ask_tea" }),
      makeRequest({ id: "freq_BBBBBBBBBBBBBBBBBBBBBB", from: B, introPromptId: "ask_song", createdAt: "2026-12-15T10:00:00.000Z" }),
    ] as unknown as Json[],
    /** `METHOD /path` -> an error, or "offline". */
    broken: new Map<string, [number, string] | "offline">(),
    saved: [] as Json[],
    sentRequests: [] as Json[],
  };
  const hold = new Set<string>();
  const held: Held[] = [];
  const answer = (line: string, body: Json): Response => {
    if (line === "GET /v1/catalog") return jsonResponse(server.catalog);
    if (line === "GET /v1/me/profile") return jsonResponse(server.profile);
    if (line === "PUT /v1/me/profile") {
      server.saved.push(body);
      const { bio, ...rest } = { ...server.profile, ...body };
      server.profile = bio === null || bio === undefined ? rest : { ...rest, bio };
      return jsonResponse(server.profile);
    }
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: server.requests });
    if (line === "GET /v1/friendships") return jsonResponse({ items: server.friends });
    if (line === "GET /v1/discovery") return jsonResponse({ items: server.discovery, nextCursor: null });
    if (line.startsWith("GET /v1/profiles/")) return jsonResponse(server.discovery.find((one) => line.endsWith(String(one.accountId))));
    if (line === "POST /v1/friend-requests") {
      server.sentRequests.push(body);
      return jsonResponse(makeRequest({ id: "freq_JJJJJJJJJJJJJJJJJJJJJJ", from: ME, ...(body as object) }));
    }
    if (line.endsWith("/actions")) {
      const one = server.requests.find(({ id }) => id === body.requestId)!;
      server.requests = server.requests.map((each) => (each === one ? { ...one, status: "accepted" } : each));
      server.friends = [...server.friends, one.from === A ? WITH_A : WITH_B];
      return jsonResponse({ ...one, status: "accepted" });
    }
    if (line.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`no answer for ${line}`);
  };
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    const body = init.body === undefined ? {} : (JSON.parse(init.body as string) as Json);
    const broken = server.broken.get(line);
    if (broken === "offline") throw new TypeError("Network request failed");
    if (broken !== undefined) return jsonResponse({ error: broken[1] }, broken[0]);
    if ([...hold].some((one) => line.startsWith(one))) {
      return await new Promise<Response>((give) => {
        // A saving that is held reaches the server only when it is answered.
        const early = line.startsWith("GET") ? answer(line, body) : (undefined as unknown as Response);
        held.push({ line, then: early, now: async () => answer(line, body), answer: give });
      });
    }
    return answer(line, body);
  }) as unknown as typeof fetch;
  const session = sessionOf("A", ME);
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  let setCover!: (cover: React.ReactNode) => void;
  function Host() {
    const [cover, set] = React.useState<React.ReactNode>(null);
    setCover = set;
    return React.createElement(SignedInApp, { api, session, wsOrigin: "wss://api.example.test", onSignOut: jest.fn(), cover });
  }
  const app = mount(React.createElement(Host));
  const buttons = (label: string) => app.drawn().filter(({ props, words }) => typeof props.onPress === "function" && props.label === undefined && words === label);
  const press = async (label: string, nth = 0, ms = 1_000) => {
    const one = buttons(label)[nth];
    if (one === undefined) throw new Error(`no button "${label}" in: ${app.text()}`);
    if (one.props.disabled === true) throw new Error(`button "${label}" is off`);
    (one.props.onPressIn as undefined | (() => void))?.();
    (one.props.onPress as () => void)();
    (one.props.onPressOut as undefined | (() => void))?.();
    await app.pass(); // what it brings is drawn first: a guard counts from then
    await app.pass(ms);
  };
  const type = async (label: string, value: string) => {
    const { props } = app.find(`field "${label}"`, (one) => one.props.label === label && typeof one.props.onChangeText === "function");
    if (props.editable === false) throw new Error(`field "${label}" is closed`);
    props.onChangeText!(value);
    await app.pass();
  };
  const field = (label = "About you") => app.drawn().find(({ props }) => props.label === label && "value" in props)?.props.value;
  const edit = async () => {
    await press("Settings");
    await press("Edit your profile");
  };
  return { app, server, hold, held, press, type, field, buttons, edit, cover: (on: boolean) => setCover(on ? React.createElement("Text" as never, null, "COVER") : null) };
}
export type World = ReturnType<typeof world>;
