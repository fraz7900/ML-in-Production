// T-041 S3b (D-292, D-299): shared test fixture for an accepted practice call with its talk_requests row,
// usable from calls/ and rooms/ tests (S4).
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";

export interface SeedPracticeOptions {
  /** `open` seeds the same row under the other talk kind, which `calls/` has no view or deadline for yet. */
  kind?: "practice" | "open";
  language?: string;
  promptId?: "practice_together" | "practice_beginner" | "practice_short";
  state?: "accepted" | "ended";
  createdAt?: Date;
  acceptedAt?: Date;
  plannedEndAt?: Date;
  endedAt?: Date | null;
  endKind?: "hangup" | "time_up" | "blocked" | "lost" | "staff" | null;
  acceptSessionDigest?: string | null;
  roomReadyAt?: Date | null;
  roomNonce?: string | null;
  roomSid?: string | null;
}

export interface SeededPracticeCall {
  requestId: string;
  callId: string;
  language: string;
  createdAt: Date;
  acceptedAt: Date;
  plannedEndAt: Date;
}

export async function seedPracticeCall(
  pool: Pool,
  caller: string,
  callee: string,
  options: SeedPracticeOptions = {},
): Promise<SeededPracticeCall> {
  const now = Date.now();
  const createdAt = options.createdAt ?? new Date(now - 60_000);
  const acceptedAt = options.acceptedAt ?? new Date(now - 30_000);
  const plannedEndAt = options.plannedEndAt ?? new Date(now + 29 * 60_000);
  const language = options.language ?? "en";
  const state = options.state ?? "accepted";
  const kind = options.kind ?? "practice";
  const requestId = newOpaqueId("treq");
  const callId = newOpaqueId("call");

  await pool.query(
    `INSERT INTO talk_requests (
       id, kind, requester, recipient, language, prompt_id, status, idempotency_key,
       created_at, expires_at, closed_at
     ) VALUES ($1, $10, $2, $3, $4, $5, 'accepted', $6, $7, $8, $9)`,
    [
      requestId, caller, callee, language, options.promptId ?? "practice_together",
      randomUUID(), createdAt, new Date(createdAt.getTime() + 5 * 60_000), acceptedAt, kind,
    ],
  );

  const acceptDigest = options.acceptSessionDigest === undefined ? "a".repeat(64) : options.acceptSessionDigest;
  await pool.query(
    `INSERT INTO calls (
       id, kind, talk_request_id, caller, callee, state,
       created_at, accepted_at, planned_end_at, ended_at, end_kind,
       accept_session_digest, room_ready_at, room_nonce, room_sid
     ) VALUES ($1, $15, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      callId, requestId, caller, callee, state,
      createdAt, acceptedAt, plannedEndAt, options.endedAt ?? null, options.endKind ?? null,
      state === "accepted" ? acceptDigest : null,
      options.roomReadyAt ?? null, options.roomNonce ?? null, options.roomSid ?? null, kind,
    ],
  );

  return { requestId, callId, language, createdAt, acceptedAt, plannedEndAt };
}
