// Reviewer O, T-027 round 3: one answer about an ended friendship, or about its old call, is wrong in the same way whether a
// removal or a block ended it. 0 to 13: the friendship, in the order of the test; 14 to 19: the old call.
const consent = (version, method, enabled) => (r) => r.method === method && r.url.startsWith(`/${version}/friendships/`)
  && r.url.endsWith("/call-consent") && (enabled === undefined || r.body?.enabled === enabled);
const chat = (method) => (r) => r.method === method && /^\/v1\/friendships\/[^/]+\/messages/.test(r.url);
const confirm = (version) => (r) => r.url.startsWith(`/${version}/friendships/`) && r.url.endsWith("/confirm");
const action = (name) => (r) => /^\/v1\/calls\/[^/]+\/actions$/.test(r.url) && r.body?.action === name;
const QUESTIONS = [
  chat("GET"), chat("POST"), consent("v1", "GET"), consent("v2", "GET"), consent("v3", "GET"),
  consent("v1", "PUT", true), consent("v2", "PUT", true), consent("v1", "PUT", false), consent("v3", "PUT", true),
  consent("v2", "PUT", false), consent("v3", "PUT", false), confirm("v2"), confirm("v3"),
  (r) => r.method === "POST" && r.url === "/v1/calls",
  (r) => r.method === "GET" && /^\/v1\/calls\/[^/]+$/.test(r.url),
  action("accept"), action("decline"), action("cancel"), action("end"),
  (r) => /^\/v1\/calls\/[^/]+\/token$/.test(r.url),
];

export function plant(app, pool, number, shape) {
  const asked = QUESTIONS[number];
  app.addHook("onSend", async (request, reply, payload) => {
    if (!asked(request)) return payload;
    const id = /(?:fshp|call)_[\w-]+/.exec(request.url)?.[0] ?? request.body?.friendshipId;
    const { rowCount } = await pool.query(`SELECT 1 FROM friendships f WHERE f.removed_at IS NOT NULL
      AND (f.id = $1 OR f.id = (SELECT friendship_id FROM calls WHERE id = $1))`, [id]);
    if (!rowCount) return payload;
    process.stdout.write(`WRONG ${number} ${shape}: ${request.method} ${request.url.replace(/_[\w-]{10,}/g, "")} was ${reply.statusCode}\n`);
    reply.removeHeader("content-length");
    if (shape === "ok") { reply.code(200); return '{"enabled":false,"mutual":false}'; }
    if (shape === "code") return '{"error":"not_friends"}';
    if (shape === "status") { reply.code(reply.statusCode === 403 ? 409 : 403); return payload; }
    return String(payload).replace(/}$/, ',"removed":true}');       // field: the right answer and one key more
  });
}
