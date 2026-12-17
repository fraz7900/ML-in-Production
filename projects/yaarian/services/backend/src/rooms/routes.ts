import {
  CallId, RoomParticipantClaims, newOpaqueId,
  roomTokenEligibility, roomTokenResponseSchema,
} from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import { AccessToken, TrackSource } from "livekit-server-sdk";

import { viewer } from "../auth/routes.js";
import { callDeadline, expireCall, lockCall, relationship } from "../calls/routes.js";
import { warmUp } from "../consent/routes.js";
import { dbNow, one } from "../db.js";
import { change } from "../delivery.js";
import { HttpError, param } from "../http.js";
import type { Services } from "../services.js";

export function registerRooms(app: FastifyInstance, services: Services): void {
  const { pool, config, rate } = services;
  const response = roomTokenResponseSchema({ allowLocalDev: config.allowLocalDev });

  app.post("/v1/calls/:callId/token", async (request, reply) => {
    const me = await viewer(pool, request);
    const id = param(request, "callId", CallId);
    if (request.body !== undefined) throw new HttpError(400, "invalid_request");
    await rate.check("tokens", me);
    const result = await change(pool, async (db, deliver) => {
      const { call, accounts, friendship, now } = await lockCall(db, id, me);
      const fresh = await expireCall(db, services, deliver, call, now);
      const warmed = await warmUp(db, friendship, now, deliver, services);
      const eligibility = roomTokenEligibility({
        ...await relationship(db, friendship, accounts, call.caller, call.callee, warmed),
        requesterIsParticipant: true,
        callState: fresh.state,
      });
      if (!eligibility.eligible) throw new HttpError(403, eligibility.reason, true);
      if (!fresh.room_ready_at) throw new HttpError(503, "internal");
      const deadline = callDeadline(fresh, config);
      const requireTime = async () => {
        const checked = await dbNow(db);
        if (checked.getTime() >= deadline) {
          await expireCall(db, services, deliver, fresh, checked);
          throw new HttpError(403, "not_accepted", true);
        }
        return checked.getTime();
      };
      const mapping = await one<{ identity: string }>(db, `
        INSERT INTO call_participants VALUES ($1, $2, $3)
        ON CONFLICT (call_id, account_id) DO UPDATE SET identity = call_participants.identity RETURNING identity
      `, [id, me, newOpaqueId("cp")]);
      await requireTime();
      try {
        // LiveKit can evict empty rooms independently of Postgres. CreateRoom is idempotent.
        await services.media.open(id);
      } catch {
        await requireTime();
        throw new HttpError(503, "internal");
      }
      const checked = await requireTime();
      const ttl = Math.min(config.LIVEKIT_TOKEN_TTL_SECONDS, Math.floor((deadline - checked) / 1000));
      if (ttl < 1) throw new HttpError(403, "not_accepted", true);
      const claims = RoomParticipantClaims.parse({
        room: id, identity: mapping!.identity, name: accounts.get(me)!.handle,
        canPublishAudio: true, canPublishVideo: false, canPublishData: false, ttlSeconds: ttl,
      });

      const token = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
        identity: claims.identity, name: claims.name, ttl: claims.ttlSeconds,
      });
      token.addGrant({
        room: claims.room, roomJoin: true, canSubscribe: true, canPublish: claims.canPublishAudio,
        canPublishSources: [TrackSource.MICROPHONE], canPublishData: claims.canPublishData,
        canUpdateOwnMetadata: false,
      });
      const jwt = await token.toJwt();
      // Read the SDK's actual expiration to keep the response and signed token aligned.
      const { exp } = JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8")) as { exp: number };
      const signedAt = await requireTime();
      const expiresAt = exp * 1000;
      if (expiresAt <= signedAt || expiresAt > deadline) throw new HttpError(403, "not_accepted", true);
      return response.parse({ token: jwt, serverUrl: config.LIVEKIT_URL, expiresAt: new Date(expiresAt).toISOString() });
    });
    return reply.header("cache-control", "no-store").send(result);
  });
}
