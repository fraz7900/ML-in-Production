// T-041 S6 (design sections 2 and 5): a stored request as the two see it, and who is told that it changed.
import { TalkRequest } from "@yaarian/shared";
// Every other stored status reads as `closed`: the asker must not learn why.
const SHOWN_STATUSES = ["pending", "accepted", "cancelled"];
export function talkView(row) {
    return TalkRequest.parse({
        id: row.id, kind: row.kind, requester: row.requester, recipient: row.recipient, language: row.language,
        promptId: row.prompt_id, status: SHOWN_STATUSES.includes(row.status) ? row.status : "closed",
        createdAt: row.created_at.toISOString(), expiresAt: row.expires_at.toISOString(),
        ...(row.call_id ? { callId: row.call_id } : {}),
    });
}
// To both, but never to the recipient of a held request, nor to an account that is being closed.
export function talkUpdated(deliver, delivery, row, closed) {
    const request = talkView(row);
    const told = row.held ? [row.requester] : [row.requester, row.recipient];
    deliver(told.filter((account) => account !== closed), (account) => delivery.event([account], { type: "talk.request.updated", request }));
}
