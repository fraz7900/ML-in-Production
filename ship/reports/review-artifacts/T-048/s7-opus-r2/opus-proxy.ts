// Reviewer scratch (T-048 S7, Opus): a TCP proxy on 127.0.0.1 in front of the local Postgres, inside the probe's process.
import net from "node:net";

interface Link { down: net.Socket; up: net.Socket }

// A FATAL 57P01 ErrorResponse, as Postgres sends when it shuts down.
export function fatal(): Buffer {
  const fields = Buffer.from("SFATAL\0VFATAL\0C57P01\0Mterminating connection due to administrator command\0\0", "utf8");
  const head = Buffer.alloc(5);
  head.write("E", 0);
  head.writeInt32BE(fields.length + 4, 1);
  return Buffer.concat([head, fields]);
}

export class Proxy {
  private readonly links = new Set<Link>();
  private server: net.Server | undefined;
  port = 0;
  accepted = 0;
  // Called with each client chunk; return "swallow-reply" to forward it, drop what the server answers, then cut.
  onClientData: ((chunk: Buffer, link: Link) => "swallow-reply" | undefined) | undefined;
  // Called with each server chunk; may return a replacement.
  onServerData: ((chunk: Buffer, link: Link) => Buffer | undefined) | undefined;
  onAccept: ((down: net.Socket) => boolean) | undefined;

  constructor(private readonly host: string, private readonly upstream: number) {}

  async open(): Promise<void> {
    const server = net.createServer((down) => this.accept(down));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.port, "127.0.0.1", resolve);
    });
    this.server = server;
    this.port = (server.address() as net.AddressInfo).port;
  }

  private accept(down: net.Socket): void {
    this.accepted += 1;
    down.on("error", () => undefined);
    if (this.onAccept && !this.onAccept(down)) return;
    const up = net.connect(this.upstream, this.host);
    const link: Link = { down, up };
    this.links.add(link);
    let swallow = false;
    up.on("error", () => undefined);
    down.on("data", (chunk: Buffer) => {
      if (this.onClientData?.(chunk, link) === "swallow-reply") swallow = true;
      up.write(chunk);
    });
    up.on("data", (chunk: Buffer) => {
      if (swallow) { down.destroy(); up.end(); return; }
      down.write(this.onServerData?.(chunk, link) ?? chunk);
    });
    const done = () => { this.links.delete(link); down.end(); up.end(); };
    down.on("close", done);
    up.on("close", done);
  }

  count(): number { return this.links.size; }

  // "fin": plain end; "rst": reset; "fatal": the server's shutdown message and an end, as a real restart.
  cutAll(how: "fin" | "rst" | "fatal"): number {
    const cut = [...this.links];
    for (const { down, up } of cut) {
      if (how === "fatal") down.end(fatal());
      else if (how === "fin") down.end();
      else down.resetAndDestroy();
      up.destroy();
    }
    return cut.length;
  }

  // New connections get ECONNREFUSED until open() is called again (same port).
  async refuse(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server) server.close();
    await new Promise((resolve) => setImmediate(resolve));
  }

  async close(): Promise<void> {
    await this.refuse();
    this.cutAll("rst");
  }
}

export function through(databaseUrl: string, proxyPort: number, appName: string): string {
  const url = new URL(databaseUrl);
  url.hostname = "127.0.0.1";
  url.port = String(proxyPort);
  url.searchParams.set("application_name", appName);
  return url.href;
}

export const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

export async function until(check: () => boolean | Promise<boolean>, ms: number): Promise<number | undefined> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await check()) return Date.now() - start;
    await sleep(25);
  }
  return undefined;
}
