import websocket from "@fastify/websocket";
import { newOpaqueId, ringIsLive, ServerEvent, ServerEventV2, ServerEventV3, SessionToken, SIGNALING_PROTOCOL_VERSION, SIGNALING_PROTOCOL_VERSION_V2, SIGNALING_PROTOCOL_VERSION_V3, StandardPushPayload, VoipPushPayload, } from "@yaarian/shared";
import { Admission } from "./admission.js";
import { deadlineAfter, remainingMs } from "./auth/deadline.js";
import { Revocations } from "./auth/revocations.js";
import { authenticate } from "./auth/routes.js";
import { SOCKET_AUTHORIZE_BUDGET_MS, transactWithin } from "./budget.js";
import { SOCKET_AUTHORIZATION_SLOTS } from "./config.js";
import { warmedSql, warmupArgs } from "./consent/warmup.js";
import { lockPairKeys, one, transact } from "./db.js";
import { HttpError } from "./http.js";
import { plant } from "./plant.js";
const lastRing = new Map();
let again = false;
export const EVENT_PROTOCOL = "yaarian.v1";
export const EVENT_PROTOCOL_V2 = "yaarian.v2";
export const EVENT_PROTOCOL_V3 = "yaarian.v3";
export function keyedAuthorize(pair, authorize) {
    return Object.assign(authorize, { pair });
}
// Newest first. v3 is offered only when its handler is present (CONSENT_V3_ENABLED).
function eventProtocolFor(v3Enabled) {
    return (protocols) => {
        if (v3Enabled && protocols.has(EVENT_PROTOCOL_V3))
            return EVENT_PROTOCOL_V3;
        if (protocols.has(EVENT_PROTOCOL_V2))
            return EVENT_PROTOCOL_V2;
        return protocols.has(EVENT_PROTOCOL) ? EVENT_PROTOCOL : false;
    };
}
const WORKERS = 4;
const MAX_PENDING_DELIVERIES = 256;
const PUSH_TIMEOUT_MS = 1_500;
// After aborting, wait briefly for an abort-honouring provider to settle so its budget slot is free for the next push.
const PUSH_ABORT_GRACE_MS = 50;
// A counting semaphore. Slots are handed over directly so the limit holds even when new callers arrive meanwhile.
export class Gate {
    limit;
    active = 0;
    waiting = [];
    constructor(limit) {
        this.limit = limit;
    }
    async run(task) {
        if (this.active >= this.limit)
            await new Promise((resolve) => { this.waiting.push(resolve); });
        else
            this.active++;
        try {
            return await task();
        }
        finally {
            const next = this.waiting.shift();
            if (next)
                next();
            else
                this.active--;
        }
    }
}
class DeliveryQueue {
    warnDropped;
    pending = [];
    active = new Set();
    scheduled = false;
    constructor(warnDropped) {
        this.warnDropped = warnDropped;
    }
    enqueue(job) {
        if (this.pending.length + this.active.size >= MAX_PENDING_DELIVERIES) {
            this.warnDropped();
            return;
        }
        this.pending.push(job);
        if (this.scheduled)
            return;
        this.scheduled = true;
        setImmediate(() => {
            this.scheduled = false;
            this.drain();
        });
    }
    drain() {
        while (this.active.size < WORKERS) {
            const index = this.pending.findIndex(({ account }) => !this.active.has(account));
            if (index < 0)
                return;
            const { account, run } = this.pending.splice(index, 1)[0];
            this.active.add(account);
            void Promise.resolve().then(run).catch(this.warnDropped).finally(() => {
                this.active.delete(account);
                this.drain();
            });
        }
    }
}
export class Delivery {
    push;
    warnDropped;
    warnEventRefused;
    listeners = new Map();
    pushes;
    // Recipients with a provider call that has not settled yet. One shared budget of WORKERS across push kinds,
    // held until the provider's promise really settles, even after a timeout has released the queue worker.
    outstanding = new Set();
    // `warnEventRefused`: a talk or friend request that ended has no event, because the contract refuses its row
    // (F-T-041-2027).
    constructor(push, warnDropped = () => undefined, warnEventRefused = () => undefined) {
        this.push = push;
        this.warnDropped = warnDropped;
        this.warnEventRefused = warnEventRefused;
        this.pushes = new DeliveryQueue(warnDropped);
    }
    subscribe(account, send) {
        const listeners = this.listeners.get(account) ?? new Set();
        listeners.add(send);
        this.listeners.set(account, listeners);
        return () => {
            listeners.delete(send);
            if (!listeners.size)
                this.listeners.delete(account);
        };
    }
    async event(accounts, body, authorize, offer, echo) {
        if (plant("ear") && !again) {
            const later = (repeat) => setTimeout(() => { again = true; void this.event(accounts, repeat).finally(() => { again = false; }); }, 1_500);
            if (body.type === "call.ringing")
                for (const one of accounts)
                    lastRing.set(one, body);
            if (body.type === "call.ended")
                later(body);
            const ring = lastRing.get(accounts[0]);
            if (body.type === "call.cancelled" && ring)
                later(ring);
            if (body.type === "call.declined")
                body = { type: "call.ended", callId: body.callId, reason: "ended" };
        }
        const eventId = newOpaqueId("evt");
        const frames = new Map();
        // A v3 route's own echo (D-184) carries the offer that route sealed at ingress and is a v3-only event; every other
        // consent.updated is minted at dispatch for each v3 recipient (D-182 item 4).
        const meta = echo ? { only: EVENT_PROTOCOL_V3 }
            : body.type === "consent.updated" ? { consentFriendship: body.state.friendshipId } : {};
        const serialize = (protocol, minted) => {
            const cached = minted ? undefined : frames.get(protocol);
            if (cached)
                return cached;
            const consent = body.type === "consent.updated";
            // A v3 consent event carries either the offer its own route sealed or one minted for this recipient at dispatch;
            // a legacy producer's offer is never used.
            const ordered = minted ?? echo;
            if (protocol === EVENT_PROTOCOL_V3 && consent && !ordered)
                throw new Error("v3_consent_unminted");
            const parsed = protocol === EVENT_PROTOCOL
                ? ServerEvent.parse({ ...body, v: SIGNALING_PROTOCOL_VERSION, eventId })
                : protocol === EVENT_PROTOCOL_V3
                    ? ServerEventV3.parse({ ...(consent ? { type: body.type, offer: ordered } : body), v: SIGNALING_PROTOCOL_VERSION_V3, eventId })
                    : ServerEventV2.parse({
                        ...(consent ? { type: body.type, offer: minted ?? offer } : body),
                        v: SIGNALING_PROTOCOL_VERSION_V2, eventId
                    });
            const frame = JSON.stringify(parsed);
            // A receipt minted at dispatch belongs to one socket's transaction and is never shared.
            if (!minted)
                frames.set(protocol, frame);
            return frame;
        };
        const ring = body.type === "call.ringing" ? body.call : undefined;
        // Sequential on purpose. Every production event() runs as one queued job per recipient (at most WORKERS at
        // once), so at most WORKERS socket-authorization transactions hold DB connections, however many sockets one
        // locked session has. Do not call event() outside the delivery queue without adding a bound.
        for (const account of accounts) {
            for (const send of [...(this.listeners.get(account) ?? [])])
                await send(serialize, authorize, ring, meta);
        }
    }
    standard(account, payload, eligible = async () => true) {
        this.enqueuePush(account, async (push, signal) => {
            const canSend = async () => !signal.aborted && await eligible().catch(() => {
                this.warnDropped();
                return false;
            }) && !signal.aborted;
            if (await canSend())
                await push.standard(account, StandardPushPayload.parse(payload), signal, canSend);
        });
    }
    voip(account, eligiblePayload) {
        this.enqueuePush(account, async (push, signal) => {
            const payload = await eligiblePayload();
            if (payload && !signal.aborted)
                await push.voip(account, VoipPushPayload.parse(payload), signal);
        });
    }
    enqueuePush(account, send) {
        const push = this.push;
        if (!push)
            return;
        this.pushes.enqueue({ account, run: async () => {
                if (this.outstanding.has(account) || this.outstanding.size >= WORKERS) {
                    this.warnDropped();
                    return;
                }
                this.outstanding.add(account);
                const controller = new AbortController();
                const pending = send(push, controller.signal).catch(() => {
                    if (!controller.signal.aborted)
                        this.warnDropped();
                }).finally(() => { this.outstanding.delete(account); });
                let timer;
                let grace;
                const timedOut = new Promise((resolve) => {
                    timer = setTimeout(() => {
                        controller.abort();
                        this.warnDropped();
                        resolve(true);
                    }, PUSH_TIMEOUT_MS);
                    timer.unref();
                });
                try {
                    if (!await Promise.race([pending.then(() => false), timedOut]))
                        return;
                    await Promise.race([pending, new Promise((resolve) => {
                            grace = setTimeout(resolve, PUSH_ABORT_GRACE_MS);
                            grace.unref();
                        })]);
                }
                finally {
                    clearTimeout(timer);
                    clearTimeout(grace);
                }
            } });
    }
}
const deliveryQueues = new WeakMap();
const pushPools = new WeakMap();
// The pool a push is checked on when it goes out: the one made for pushes, so that busy requests or a busy sweep do not
// cost a push (F-T-041-1421). A pool that no app registered is its own.
export const pushPool = (pool) => pushPools.get(pool) ?? pool;
/**
 * `stamps` (the notice job, F-T-029-1542): the exact generation pair (the two owners' write stamps, side a then side b) the push
 * was minted for. It is checked in the SAME statement as warm-up, status, membership, block and both consents, so an OFF then ON
 * that commits between two reads cannot be missed: a push of an earlier generation is refused.
 */
export async function friendshipPushEligible(pool, friendship, sender, recipient, requireMutual, warmup, stamps) {
    return Boolean(await one(pushPool(pool), `
    SELECT clock_timestamp()
    FROM friendships f
    JOIN accounts a ON a.id = $2 AND a.status = 'active'
    JOIN accounts b ON b.id = $3 AND b.status = 'active'
    WHERE f.id = $1 AND f.removed_at IS NULL
      AND ((f.account_a = $2 AND f.account_b = $3) OR (f.account_a = $3 AND f.account_b = $2))
      AND NOT EXISTS (SELECT 1 FROM blocks
        WHERE (blocker = $2 AND target = $3) OR (blocker = $3 AND target = $2))
      AND (NOT $4::boolean OR (${warmedSql("f.id", 5)}
        AND EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = $2)
        AND EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = $3)))
      AND ($7::bigint IS NULL OR (
        (SELECT write_stamp FROM consent_owners WHERE friendship_id = f.id AND account_id = f.account_a) = $7::bigint
        AND (SELECT write_stamp FROM consent_owners WHERE friendship_id = f.id AND account_id = f.account_b) = $8::bigint))
  `, [friendship, sender, recipient, requireMutual, ...warmupArgs(warmup), stamps?.a ?? null, stamps?.b ?? null]));
}
// A number as the third argument is `budgetMs`: the transaction then runs under the budget helper (every wait bounded by
// the time that remains). Main's commit hooks and `detach` are passed as an options object, as before.
// The post-commit delivery queue of one transaction: `deliver` collects, `dispatch` enqueues after COMMIT.
function deliveryCollector(pool) {
    const actions = [];
    const required = [];
    const deliver = Object.assign((accounts, action) => {
        for (const account of accounts)
            actions.push({ account, run: () => action(account) });
    }, { required: (action) => { required.push(action); } });
    function enqueueJobs() {
        for (const job of actions)
            deliveryQueues.get(pool)?.enqueue(job);
    }
    async function dispatch() {
        enqueueJobs();
        for (const action of required)
            await action();
    }
    return { actions, required, deliver, enqueueJobs, dispatch };
}
export async function change(pool, operation, budgetOrOptions) {
    const budgetMs = typeof budgetOrOptions === "number" ? budgetOrOptions : undefined;
    const options = typeof budgetOrOptions === "number" ? undefined : budgetOrOptions;
    const { actions, required, deliver, enqueueJobs, dispatch } = deliveryCollector(pool);
    const detach = options?.detach;
    if (detach) {
        return transact(pool, (db) => operation(db, deliver), {
            ...options,
            afterCommit(result) {
                options?.afterCommit?.(result);
                if (actions.length)
                    detach(enqueueJobs);
                for (const action of required)
                    detach(action);
            },
        });
    }
    let result;
    try {
        result = budgetMs === undefined
            ? await transact(pool, (db) => operation(db, deliver), options)
            : await transactWithin(pool, budgetMs, (db) => operation(db, deliver));
    }
    catch (error) {
        if (error instanceof HttpError && error.commit)
            await dispatch();
        throw error;
    }
    await dispatch();
    return result;
}
// A consent write under a W5 budget with caps: its deliveries are queued only after COMMIT and after `release` settles
// (the t+2 s release), so an echo never overtakes the reply it describes. A transaction that aborts queues nothing.
export async function changeWithin(pool, budget, operation) {
    const { deliver, dispatch } = deliveryCollector(pool);
    const result = await transactWithin(pool, budget.ms, (db) => operation(db, deliver), budget.caps);
    await budget.release();
    await dispatch();
    return result;
}
export function registerEvents(app, pools, delivery, rate, admit, v3, also) {
    const eventProtocol = eventProtocolFor(v3 !== undefined);
    const queue = deliveryQueues.get(pools.foreground) ?? new DeliveryQueue(delivery.warnDropped);
    for (const writer of [pools.foreground, pools.maintenance]) {
        deliveryQueues.set(writer, queue);
        pushPools.set(writer, pools.delivery);
    }
    const revocations = new Revocations(pools.preAuth, also);
    // Structural bound: socket-authorization transactions never hold more than WORKERS pool connections.
    const authorizations = new Admission(WORKERS);
    const recipientAuthorizations = new Admission(SOCKET_AUTHORIZATION_SLOTS);
    // Start releasing the LISTEN client in preClose without blocking it (F-T-051-463); app.ts awaits it before pool.end() (F-T-051-480).
    let revocationsClosing;
    const closeRevocations = () => (revocationsClosing ??= revocations.close());
    app.addHook("preClose", async () => { void closeRevocations(); });
    const sessions = new WeakMap();
    void app.register(websocket, {
        options: { maxPayload: 1024, handleProtocols: eventProtocol },
        errorHandler: (_error, socket) => socket.terminate(),
    });
    // Register after the plugin so it can intercept the upgrade.
    void app.register(async (routes) => {
        routes.get("/v1/events", {
            websocket: true,
            preValidation: async (request, reply) => admit(reply, async () => {
                const protocols = request.headers["sec-websocket-protocol"]?.split(",").map((value) => value.trim());
                const protocol = eventProtocol(new Set(protocols));
                const credential = SessionToken.safeParse(protocols?.find((value) => value !== protocol));
                if (protocols?.length !== 2 || !protocol || !credential.success ||
                    Object.keys(request.query).length)
                    throw new HttpError(401, "unauthorized");
                const token = credential.data;
                const session = await authenticate(pools.preAuth, token);
                await rate.check("events", session.accountId);
                await revocations.listen();
                sessions.set(request, { session, token, protocol });
            }),
        }, (socket, request) => {
            const { session, token, protocol } = sessions.get(request);
            if (socket.protocol !== protocol) {
                socket.terminate();
                return;
            }
            const connection = new AbortController();
            let sequence = Promise.resolve();
            let expiryTimer;
            const close = () => {
                unsubscribe();
                socket.close(1008);
            };
            const current = async (db) => {
                const checked = await authenticate(db, token);
                if (checked.accountId !== session.accountId)
                    throw new HttpError(401, "unauthorized");
                return checked;
            };
            const scheduleExpiry = ({ checkedAt, expiresAt }) => {
                clearTimeout(expiryTimer);
                if (socket.readyState !== socket.OPEN)
                    return;
                const delay = Math.min(2_147_483_647, Math.max(1, expiresAt.getTime() - checkedAt.getTime()));
                expiryTimer = setTimeout(() => { void current(pools.preAuth).then(scheduleExpiry).catch(close); }, delay);
                expiryTimer.unref();
            };
            const authorizeSocket = (operation) => {
                if (socket.readyState !== socket.OPEN)
                    return;
                const deadline = deadlineAfter(SOCKET_AUTHORIZE_BUDGET_MS);
                // Wait for the recipient's slot before claiming global capacity. Admission and the transaction share one budget.
                return recipientAuthorizations.run(session.accountId, connection.signal, deadline, () => authorizations.run("socket", connection.signal, deadline, () => transactWithin(pools.foreground, Math.floor(remainingMs(deadline)), operation)));
            };
            const send = (serialize, authorize, ring, meta) => {
                if (meta?.only && meta.only !== protocol)
                    return sequence;
                const mintFor = protocol === EVENT_PROTOCOL_V3 ? meta?.consentFriendship : undefined;
                sequence = sequence.then(() => authorizeSocket(async (client) => {
                    if (socket.readyState !== socket.OPEN)
                        return;
                    let mintOrdered;
                    if (mintFor !== undefined) {
                        // The mint takes the era row and pair keys (A, P) before the session row (design section 3), then reads its
                        // facts after the session wait so an own write committed during that wait is reflected (F-T-029-2461).
                        try {
                            mintOrdered = await v3.prepare(client, session.accountId, mintFor);
                        }
                        catch (error) {
                            if (error instanceof HttpError && error.status < 500)
                                return;
                            throw error;
                        }
                    }
                    else if (authorize?.pair)
                        await lockPairKeys(client, [...authorize.pair], "shared");
                    if (!await one(client, "SELECT 1 FROM sessions WHERE token_hash = $1 FOR SHARE", [session.tokenHash])) {
                        throw new HttpError(401, "unauthorized");
                    }
                    // Read the v3 offer facts after the session wait and before the producer's verdict (F-T-030-1921): the verdict
                    // is the last read before sending, so a rise revoked between the two is dropped rather than sent with mutual=false.
                    let minted;
                    if (mintOrdered) {
                        try {
                            minted = await mintOrdered();
                        }
                        catch (error) {
                            if (error instanceof HttpError && error.status < 500)
                                return;
                            throw error;
                        }
                    }
                    // The producer's verdict applies to every protocol (F-T-030-1302): a revoked rise never reaches a v3 socket. Only
                    // its offer is v2's: a v3 socket keeps the one minted above.
                    if (authorize) {
                        try {
                            const verdict = await authorize(client, protocol);
                            if (!verdict)
                                return;
                            if (typeof verdict === "object" && mintFor === undefined)
                                minted = verdict.offer;
                        }
                        catch (error) {
                            if (error instanceof HttpError && error.status < 500)
                                return;
                            throw error;
                        }
                    }
                    // Lock waits and the relationship checks above may have crossed a deadline.
                    const checked = await current(client);
                    if (ring && !ringIsLive(ring, checked.checkedAt))
                        return;
                    if (socket.readyState !== socket.OPEN)
                        return;
                    if (socket.bufferedAmount < 256_000)
                        socket.send(serialize(protocol, minted));
                    else
                        delivery.warnDropped();
                })).catch((error) => {
                    if (connection.signal.aborted)
                        return;
                    if (!(error instanceof HttpError && error.status < 500))
                        delivery.warnDropped();
                    close();
                });
                return sequence;
            };
            const unsubscribeEvents = delivery.subscribe(session.accountId, send);
            const unsubscribeRevoke = revocations.subscribe(session, close);
            const unsubscribe = () => {
                unsubscribeEvents();
                unsubscribeRevoke();
                clearTimeout(expiryTimer);
            };
            // A revocation may have committed between the HTTP check and subscription.
            sequence = current(pools.preAuth).then(scheduleExpiry).catch(close);
            socket.on("message", close);
            socket.on("error", () => socket.terminate());
            socket.once("close", () => {
                connection.abort();
                unsubscribe();
            });
        });
    });
    return closeRevocations;
}
