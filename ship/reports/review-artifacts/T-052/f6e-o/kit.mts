// Shared by my probes: a traced pool (every SQL text, its query_timeout, every release) with places to plant a fault.
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export interface Trace { sql: Array<[string, number | undefined]>; releases: unknown[] }
type Hook = (text: string, client: any, run: () => Promise<any>) => Promise<any> | undefined;
export function traced(pool: any, hook: Hook = () => undefined) {
  const t: Trace = { sql: [], releases: [] };
  const wrapped = new Proxy(pool, {
    get(target, prop) {
      if (prop !== "connect") { const v = Reflect.get(target, prop, target); return typeof v === "function" ? v.bind(target) : v; }
      return async () => {
        const client = await target.connect();
        return new Proxy(client, {
          get(c, cp) {
            if (cp === "query") return (req: any, values?: any) => {
              const text = typeof req === "string" ? req : req.text;
              t.sql.push([text.trim().split("\n")[0].slice(0, 70), typeof req === "string" ? undefined : req.query_timeout]);
              const run = () => (values === undefined ? c.query(req) : c.query(req, values));
              return hook(text, c, run) ?? run();
            };
            if (cp === "release") return (e: any) => { t.releases.push(e instanceof Error ? `Error(${e.message})` : e ?? "healthy"); return c.release(e); };
            const v = Reflect.get(c, cp, c);
            return typeof v === "function" ? v.bind(c) : v;
          },
        });
      };
    },
  });
  return { pool: wrapped, t };
}
export const describe = (e: any) => (e ? `${e.constructor.name}/${e.code ?? "-"}/${e.message}` : "no error");
