import type { Call, ChatMessage, FriendRequest } from "@yaarian/shared";

export const ME = "acct_AAAAAAAAAAAAAAAAAAAAAA";
export const FRIEND = "acct_BBBBBBBBBBBBBBBBBBBBBB";
export const FRIENDSHIP = "fshp_CCCCCCCCCCCCCCCCCCCCCC";
export const CALL_ID = "call_DDDDDDDDDDDDDDDDDDDDDD";
export const TOKEN = `yr1_${"a".repeat(43)}`;
export const INSTALL_ID = "3f1c9a52-7d0e-4b6a-9c1d-2a5e8f4b7c10";

export function makeCall(overrides: Partial<Call> = {}): Call {
  return {
    id: CALL_ID,
    friendshipId: FRIENDSHIP,
    caller: ME,
    callee: FRIEND,
    state: "ringing",
    createdAt: "2026-12-16T12:00:00.000Z",
    ringExpiresAt: "2026-12-16T12:01:00.000Z",
    ...overrides,
  };
}

export function makeMessage(id: string, sentAt: string, from = ME): ChatMessage {
  return { id: `msg_${id.padEnd(22, "X")}`, friendshipId: FRIENDSHIP, from, text: `hello ${id}`, sentAt };
}

export function makeRequest(overrides: Partial<FriendRequest> = {}): FriendRequest {
  return {
    id: "freq_EEEEEEEEEEEEEEEEEEEEEE",
    from: FRIEND,
    to: ME,
    introPromptId: "hi_connect",
    status: "pending",
    createdAt: "2026-12-16T10:00:00.000Z",
    expiresAt: "2026-12-30T10:00:00.000Z",
    ...overrides,
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
