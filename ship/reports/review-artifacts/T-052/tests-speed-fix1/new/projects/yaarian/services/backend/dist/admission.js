import { AsyncLocalStorage } from "node:async_hooks";
import { plant } from "./plant.js";
import { budgetExpired, deadlineAfter, remainingMs } from "./auth/deadline.js";
import { POOL_CHECKOUT_TIMEOUT_MS } from "./db.js";
export class Admission {
    slots;
    accounts = new Map();
    constructor(slots) {
        this.slots = slots;
    }
    async run(account, signal, deadline, task) {
        const release = await this.acquire(account, signal, deadline);
        try {
            return await task();
        }
        finally {
            release();
        }
    }
    async acquire(account, signal, deadline) {
        const expired = () => signal.aborted || remainingMs(deadline) <= 0;
        if (expired())
            throw budgetExpired();
        const bucket = this.accounts.get(account) ?? { active: 0, waiting: new Set() };
        this.accounts.set(account, bucket);
        const release = () => {
            if (plant("noSlot"))
                return;
            if (plant("lateSlot")) {
                setTimeout(giveBack, 200);
                return;
            }
            giveBack();
        };
        const giveBack = () => {
            // Hand the slot directly to the oldest live waiter so another arrival cannot take it in between.
            for (const grant of bucket.waiting)
                if (grant())
                    return;
            if (--bucket.active === 0)
                this.accounts.delete(account);
        };
        if (bucket.active < this.slots) {
            ++bucket.active;
            return release;
        }
        return new Promise((resolve, reject) => {
            function finish() {
                clearTimeout(timer);
                signal.removeEventListener("abort", fail);
                bucket.waiting.delete(grant);
            }
            function fail() {
                finish();
                reject(budgetExpired());
            }
            function grant() {
                if (expired()) {
                    fail();
                    return false;
                }
                finish();
                resolve(release);
                return true;
            }
            const timer = setTimeout(fail, remainingMs(deadline));
            bucket.waiting.add(grant);
            signal.addEventListener("abort", fail, { once: true });
        });
    }
}
const requests = new AsyncLocalStorage();
// Aborted when the client of the request being handled has gone.
export const requestSignal = () => requests.getStore()?.signal ?? new AbortController().signal;
// Wrapped around the foreground route handler and around the WebSocket upgrade's preValidation.
// A disconnected request stops waiting for admission. An admitted handler owns its slot until its work settles.
export function registerAdmission(app, pools, slots) {
    const admission = new Admission(slots);
    const around = async (reply, run) => {
        const abort = new AbortController();
        const close = () => abort.abort();
        reply.raw.once("close", close);
        if (reply.raw.destroyed)
            close();
        const scope = { pools, admission, signal: abort.signal };
        try {
            return await requests.run(scope, run);
        }
        finally {
            scope.finished = true;
            reply.raw.off("close", close);
            close();
            const release = await scope.slot?.catch(() => undefined);
            release?.();
        }
    };
    app.addHook("onRoute", (route) => {
        // The WebSocket plugin receives the socket handler here. Its HTTP upgrade uses preValidation instead.
        if (route.websocket || route.wsHandler)
            return;
        const handler = route.handler;
        route.handler = function (request, reply) {
            return around(reply, () => handler.call(this, request, reply));
        };
    });
    return around;
}
export async function admitAuthenticated(db, deadline, lookup) {
    const scope = requests.getStore();
    if (!scope || scope.finished || (db !== scope.pools.foreground && db !== scope.pools.preAuth))
        return lookup(db);
    if (scope.signal.aborted)
        throw budgetExpired();
    const session = await lookup(scope.pools.preAuth);
    scope.slot ??= scope.admission.acquire(session.accountId, scope.signal, deadline ?? deadlineAfter(POOL_CHECKOUT_TIMEOUT_MS));
    await scope.slot;
    if (scope.signal.aborted || (deadline && remainingMs(deadline) <= 0))
        throw budgetExpired();
    return session;
}
