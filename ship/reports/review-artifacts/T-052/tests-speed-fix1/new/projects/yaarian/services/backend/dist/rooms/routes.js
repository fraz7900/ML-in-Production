import { CallId, RoomParticipantClaims, newOpaqueId, roomTokenResponseSchema, } from "@yaarian/shared";
import { AccessToken, TrackSource } from "livekit-server-sdk";
import { bearerSession, isAcceptingSession } from "../calls/accept-session.js";
import { callDeadline, expireCall, lockCall, sendRoomProvisioning, settleRoomProvisioning, } from "../calls/routes.js";
import { dbNow, one, snapshot as snapshotOf } from "../db.js";
import { change } from "../delivery.js";
import { HttpError, param } from "../http.js";
import { refuseEndedCall, roomDecision, roomRefusal } from "./eligibility.js";
import { mintPrecheck } from "./mint-precheck.js";
import { readMintSnapshot, needsProbe, sameMintSnapshot } from "./mint-snapshot.js";
import { plant, nap } from "../plant.js";
import { isStaleRoom, pendingProvisioning, queueRoomCleanup, reserveProvisioning, roomCleanupExists } from "./media.js";
// One probe, then one retry from a fresh probe when the recheck under the locks fails.
const MINT_PROBE_ATTEMPTS = 2;
export function registerRooms(app, services) {
    const { pool, config, rate } = services;
    const response = roomTokenResponseSchema({ allowLocalDev: config.allowLocalDev });
    app.post("/v1/calls/:callId/token", async (request, reply) => {
        const session = await bearerSession(pool, request);
        const me = session.accountId;
        const id = param(request, "callId", CallId);
        if (request.body !== undefined)
            throw new HttpError(400, "invalid_request");
        await rate.check("tokens", me);
        if (plant("slowMint"))
            await nap(1_500);
        // T-029 S4 (design section 3, class "Call mutation"): first a plain-read refusal (F-T-029-1821, 1822, 1843: a requester that is
        // refused for its own or the pair's state waits on nobody and costs no LiveKit call), then the room probe, an RPC, BEFORE the
        // locks and against the snapshot that refusal read. Under the locks the mint re-reads that snapshot in one statement; if the call
        // state or the room generation moved, the probe describes something older and is repeated once. Nothing waits on LiveKit while a
        // key or a row lock is held.
        const probeBeforeLocks = async () => {
            const { snapshot, due } = await snapshotOf(pool, (db) => mintPrecheck(db, services, id, me, session.tokenHash));
            // A call past its ring window or deadline is never probed: the locked path expires it (F-T-029-1901).
            const room = needsProbe(snapshot) && !due ? await services.media.probe(id).catch(() => undefined) : undefined;
            return { snapshot, room };
        };
        const mintOnce = ({ snapshot, room }, repair) => change(pool, async (db, deliver) => {
            const locked = await lockCall(db, id, me, true);
            // The call ended after the plain read. A request that has not locked the row yet must not wait for the clean-up of its
            // room (F-T-041-1143): it starts again, and the plain read refuses it.
            if (!locked)
                return { outdated: true };
            const { call, accounts, friendship, now } = locked;
            const current = await readMintSnapshot(db, id);
            if (!current || !sameMintSnapshot(snapshot, current))
                return { outdated: true };
            const fresh = await expireCall(db, services, deliver, call, now);
            // Only the callee session that won the accept may mint, on every attempt including a repair retry (D-112,
            // accept-marker-design.md). A different session or an unknown winner gets the generic refusal before any room work.
            // A call that has ended holds no winner any more, so no session of the callee is "another session" then (F-T-041-721).
            const sessionAllowed = fresh.state !== "accepted" || me !== call.callee
                || isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash);
            if (!sessionAllowed) {
                throw new HttpError(403, "not_accepted", true, call.kind === "friend" ? undefined : "other_session");
            }
            if (fresh.cleanupPending)
                throw new HttpError(503, "internal", true);
            // The expiry above may have ended a friend call: refused as the plain read refuses it, so a ring that ran out names no
            // block or suspension that came after it. The other kinds' decision below answers with one word anyway.
            if (fresh.kind === "friend")
                refuseEndedCall(fresh);
            const eligibility = await roomDecision(db, services, "token", { call: fresh, friendship, accounts, now, callState: fresh.state, requesterIsParticipant: true, sessionAllowed });
            if (!eligibility.eligible)
                throw roomRefusal(fresh.kind, eligibility.reason, accounts.get(me));
            // A cleanup row fences provisioning (design 3): no repair create can race its DeleteRoom by name.
            if (await roomCleanupExists(db, id))
                throw new HttpError(503, "internal", true);
            if (!fresh.room_provisioned_once)
                throw new HttpError(503, "internal");
            const deadline = callDeadline(fresh, config);
            const requireTime = async () => {
                const checked = await dbNow(db);
                if (checked.getTime() >= deadline) {
                    const ended = await expireCall(db, services, deliver, fresh, checked);
                    if (ended.cleanupPending)
                        throw new HttpError(503, "internal", true);
                    throw new HttpError(403, "not_accepted", true);
                }
                return checked.getTime();
            };
            const mapping = await one(db, `
        INSERT INTO call_participants VALUES ($1, $2, $3)
        ON CONFLICT (call_id, account_id) DO UPDATE SET identity = call_participants.identity RETURNING identity
      `, [id, me, newOpaqueId("cp")]);
            await requireTime();
            // The probe was taken before the locks; the snapshot compare above proves it describes this generation.
            if (room === undefined)
                throw new HttpError(503, "internal");
            const pending = await pendingProvisioning(db, id);
            if (pending) {
                if (room?.nonce !== pending.nonce)
                    throw new HttpError(503, "internal");
                // The SID comes from this probe, matched to the attempt's own nonce under the call lock, never from an event.
                const settled = await settleRoomProvisioning(db, deliver, services, fresh, pending, true, room.sid);
                if (settled.state !== "accepted")
                    throw new HttpError(403, "not_accepted", true);
            }
            else if (!room) {
                if (!repair)
                    throw new HttpError(503, "internal");
                return { call: fresh, attempt: await reserveProvisioning(db, id, "repair") };
            }
            else {
                const retained = (await one(db, "SELECT room_nonce AS nonce, room_sid AS sid FROM calls WHERE id = $1", [id]));
                if (isStaleRoom(retained, room)) {
                    // A present room that is not the retained generation: repair it, bound to the probed SID (design 3).
                    await queueRoomCleanup(db, deliver, services, id, room.sid);
                    throw new HttpError(503, "internal", true);
                }
            }
            const checked = await requireTime();
            const nowSeconds = Math.floor(checked / 1000);
            const start = Math.min(nowSeconds, Math.floor(Date.now() / 1000));
            const expiration = Math.min(start + config.LIVEKIT_TOKEN_TTL_SECONDS, Math.floor(deadline / 1000));
            const ttl = expiration - nowSeconds;
            if (ttl < 1)
                throw new HttpError(403, "not_accepted", true);
            const claims = RoomParticipantClaims.parse({
                room: id, identity: mapping.identity, name: accounts.get(me).handle,
                canPublishAudio: true, canPublishVideo: false, canPublishData: false, ttlSeconds: ttl,
            });
            const token = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
                identity: claims.identity, name: claims.name, ttl: claims.ttlSeconds,
            });
            // The SDK accepts an absolute epoch on the token instance.
            token.ttl = expiration;
            token.addGrant({
                room: claims.room, roomJoin: true, canSubscribe: true, canPublish: claims.canPublishAudio,
                canPublishSources: [TrackSource.MICROPHONE], canPublishData: claims.canPublishData,
                canUpdateOwnMetadata: false,
            });
            const jwt = await token.toJwt();
            // Read the SDK's actual expiration to keep the response and signed token aligned.
            const { exp } = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
            const signedAt = await requireTime();
            const expiresAt = exp * 1000;
            if (expiresAt <= signedAt || expiresAt > deadline)
                throw new HttpError(403, "not_accepted", true);
            // The sign-in was read before the probe and the locks. It is read once more after the last wait, with no row lock:
            // one that has ended meanwhile gets no token, and this transaction stores nothing, no token expiry above all
            // (F-T-041-1201). Where a missing room had to be made first, the step before has already stored the caller's identity
            // mapping and the room's reservation (F-T-041-1461).
            const signedIn = await one(db, "SELECT 1 FROM sessions WHERE token_hash = $1 AND expires_at > clock_timestamp()", [session.tokenHash]);
            if (!signedIn)
                throw new HttpError(401, "unauthorized");
            await db.query("UPDATE calls SET latest_token_exp_at = GREATEST(latest_token_exp_at, to_timestamp($2)) WHERE id = $1", [id, exp]);
            return { credentials: response.parse({
                    token: jwt, serverUrl: config.LIVEKIT_URL, expiresAt: new Date(expiresAt).toISOString(),
                }) };
        });
        const mint = async (repair) => {
            for (let attempt = 0; attempt < MINT_PROBE_ATTEMPTS; attempt += 1) {
                const result = await mintOnce(await probeBeforeLocks(), repair);
                if (!("outdated" in result))
                    return result;
            }
            // The call kept changing under the probe: refuse with the reply for an uncertain room, issue no token.
            throw new HttpError(503, "internal");
        };
        const result = await mint(true);
        if (result.attempt) {
            await sendRoomProvisioning(services, result.call, result.attempt);
            const retried = await mint(false);
            return reply.header("cache-control", "no-store").send(retried.credentials);
        }
        return reply.header("cache-control", "no-store").send(result.credentials);
    });
}
