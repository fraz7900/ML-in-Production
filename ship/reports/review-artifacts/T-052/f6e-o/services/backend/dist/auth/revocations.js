import { HttpError } from "../http.js";
export class Revocations {
    pool;
    also;
    subscriptions = new Map();
    client;
    connecting;
    closed = false;
    // `also`: a second channel heard on the same connection, for as long as sockets have made it listen (T-053 K2b).
    constructor(pool, also) {
        this.pool = pool;
        this.also = also;
    }
    async listen() {
        this.refuseIfClosed();
        if (this.client)
            return;
        this.connecting ??= this.connect().finally(() => { this.connecting = undefined; });
        await this.connecting;
        this.refuseIfClosed();
    }
    // Once a close has begun no connection is taken or kept: nothing would give it back, and the pool's end waits for it
    // (F-T-051-326). A sign-in that is on its way ends with the 503 of a stop.
    refuseIfClosed() {
        if (this.closed)
            throw new HttpError(503, "internal");
    }
    async connect() {
        const client = await this.pool.connect();
        if (this.closed) {
            client.release();
            this.refuseIfClosed();
        }
        const failed = (error) => {
            if (this.client !== client)
                return;
            this.client = undefined;
            client.release(error);
            for (const group of this.subscriptions.values())
                for (const close of group)
                    close();
        };
        try {
            await client.query("LISTEN yaarian_session_revocation");
            if (this.also)
                await client.query(`LISTEN ${this.also.channel}`);
            client.on("error", failed);
            client.on("notification", (notice) => {
                if (notice.channel === this.also?.channel && notice.payload)
                    this.also.heard(notice.payload);
                if (notice.channel !== "yaarian_session_revocation" || !notice.payload)
                    return;
                for (const close of this.subscriptions.get(notice.payload) ?? [])
                    close();
            });
            this.client = client;
        }
        catch (error) {
            client.release(true);
            throw error;
        }
    }
    subscribe(session, close) {
        const keys = [`session:${session.tokenHash}`, `account:${session.accountId}`];
        for (const key of keys) {
            const group = this.subscriptions.get(key) ?? new Set();
            group.add(close);
            this.subscriptions.set(key, group);
        }
        return () => {
            for (const key of keys) {
                const group = this.subscriptions.get(key);
                group?.delete(close);
                if (!group?.size)
                    this.subscriptions.delete(key);
            }
        };
    }
    async close() {
        this.closed = true;
        await this.connecting?.catch(() => undefined);
        this.client?.release(true);
        this.client = undefined;
    }
}
