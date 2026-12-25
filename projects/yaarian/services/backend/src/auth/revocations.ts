import type { Notification, Pool, PoolClient } from "pg";

import type { Session } from "./routes.js";

export class Revocations {
  private readonly subscriptions = new Map<string, Set<() => void>>();
  private client: PoolClient | undefined;
  private connecting: Promise<void> | undefined;

  // `also`: a second channel heard on the same connection, for as long as sockets have made it listen (T-053 K2b).
  constructor(private readonly pool: Pool, private readonly also?: { channel: string; heard: (payload: string) => void }) {}

  async listen(): Promise<void> {
    if (this.client) return;
    this.connecting ??= this.connect().finally(() => { this.connecting = undefined; });
    await this.connecting;
  }

  private async connect(): Promise<void> {
    const client = await this.pool.connect();
    const failed = (error: Error) => {
      if (this.client !== client) return;
      this.client = undefined;
      client.release(error);
      for (const group of this.subscriptions.values()) for (const close of group) close();
    };
    try {
      await client.query("LISTEN yaarian_session_revocation");
      if (this.also) await client.query(`LISTEN ${this.also.channel}`);
      client.on("error", failed);
      client.on("notification", (notice: Notification) => {
        if (notice.channel === this.also?.channel && notice.payload) this.also.heard(notice.payload);
        if (notice.channel !== "yaarian_session_revocation" || !notice.payload) return;
        for (const close of this.subscriptions.get(notice.payload) ?? []) close();
      });
      this.client = client;
    } catch (error) {
      client.release(true);
      throw error;
    }
  }

  subscribe(session: Session, close: () => void): () => void {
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
        if (!group?.size) this.subscriptions.delete(key);
      }
    };
  }

  async close(): Promise<void> {
    await this.connecting?.catch(() => undefined);
    this.client?.release(true);
    this.client = undefined;
  }
}
