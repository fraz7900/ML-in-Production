// Review scratch (T-042 / PR #195): bodies, statuses and cross-shape probes.
import { ApiClient } from "../../src/api/client";
import { createCallApi } from "../../src/calls/callApi";
import { parseServerFrame, parseServerFrameV2 } from "../../src/events/serverEvents";
import { CALL_ID, FRIENDSHIP, TOKEN, makeCall } from "../../test-support/fixtures";

const client = (text: string | null, status: number) =>
  new ApiClient({ baseUrl: "https://api.example.invalid", getToken: () => TOKEN, fetchImpl: (async () => new Response(text, { status })) as unknown as typeof fetch });
const outcome = (p: Promise<unknown>) => p.then((v) => ({ ok: v }), (e: { code?: string; status?: number }) => ({ code: e.code, status: e.status }));
const receipt = `cr1_${"a".repeat(341)}A`;
const block = { accountId: `acct_${"B".repeat(22)}` };
const EVT = `evt_${"H".repeat(22)}`;

it("bodies and statuses", async () => {
  const out: Record<string, unknown> = {
    empty200: await outcome(client("", 200).getMyProfile()),
    body204: await outcome(client(null, 204).getMyProfile()),
    block204: await outcome(client(null, 204).block(block)),
    block200: await outcome(client("{}", 200).block(block)),
    null200: await outcome(client("null", 200).getMyProfile()),
    html502: await outcome(client("<html>", 502).getMyProfile()),
    unknownCode: await outcome(client('{"error":"brand_new"}', 409).getMyProfile()),
    known: await outcome(client('{"error":"conflict"}', 409).getMyProfile()),
    empty500: await outcome(client("", 500).getMyProfile()),
    confirmStateShape: await outcome(client(JSON.stringify({ friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true, revision: 4 }), 200).confirmCallConsent(FRIENDSHIP as never, receipt as never)),
    v1StateFromOffer: await outcome(client(JSON.stringify({ friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true, receipt }), 200).getCallConsent(FRIENDSHIP as never)),
    ringWithNewField: parseServerFrame(JSON.stringify({ v: 1, eventId: EVT, type: "call.ringing", call: { ...makeCall(), kind: "friend" } })).kind,
    sameCallOverRest: await outcome(createCallApi(client(JSON.stringify({ ...makeCall(), kind: "friend" }), 200), { environment: "production" }).getCall(CALL_ID)),
    unknownTypeV1: parseServerFrame(JSON.stringify({ v: 1, eventId: EVT, type: "x" })).kind,
    unknownTypeV2: parseServerFrameV2(JSON.stringify({ v: 2, eventId: EVT, type: "x" })).kind,
    unknownTypeOtherVersion: parseServerFrame(JSON.stringify({ v: 9, eventId: EVT, type: "x" })).kind,
    typeConstructor: parseServerFrame(JSON.stringify({ v: 1, eventId: EVT, type: "constructor" })).kind,
    typeMissing: parseServerFrame(JSON.stringify({ v: 1, eventId: EVT, callId: CALL_ID })).kind,
    nullFrame: parseServerFrame("null").kind,
  };
  process.stdout.write(`${Object.entries(out).map(([k, v]) => `PROBE ${k} ${JSON.stringify(v)}`).join("\n")}\n`);
});
