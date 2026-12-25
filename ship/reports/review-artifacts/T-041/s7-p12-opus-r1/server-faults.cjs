// Faults in what the server answers, put between the app's client and the real server (jest setup file of my copies).
const fault = process.env.P12_SERVER_FAULT;
const real = globalThis.fetch;
/** Whose requests are held now: the accounts that switched "practice requests" off. */
let off = false;
let heldAt = 0;
const heldIds = new Set();

globalThis.fetch = async (input, init = {}) => {
  const url = String(input?.url ?? input);
  const path = new URL(url).pathname;
  const method = (init.method ?? input?.method ?? "GET").toUpperCase();
  if (path === "/v1/me/practice" && method === "PUT") off = JSON.parse(String(init.body)).requestsOn === false;
  const reply = await real(input, init);
  const change = async (edit) => {
    const body = await reply.clone().json();
    return new Response(JSON.stringify(edit(body)), { status: reply.status, headers: { "content-type": "application/json" } });
  };
  if (fault === "heldClosedAtOnce" && reply.ok) {
    if (path === "/v1/talk-requests" && method === "POST" && off) {
      // Really over at once on the server too (the asker's own cancel is the only way in from here), and told as "closed".
      const { id } = await reply.clone().json();
      heldIds.add(id);
      const headers = new Headers(init.headers);
      const over = await real(`${url}/${id}/actions`, { method: "POST", headers, body: JSON.stringify({ requestId: id, action: "cancel" }) });
      console.log(`fault: held request ended at once, ${over.status}`);
      heldAt = Date.now();
    }
    const id = path.split("/")[3];
    if (method === "GET" && id === undefined && path === "/v1/talk-requests") {
      return change((body) => ({ ...body, items: body.items.map((item) => (heldIds.has(item.id) ? { ...item, status: "closed" } : item)) }));
    }
    if (method === "GET" && heldIds.has(id)) console.log(`fault: the asker reads "closed" after ${Date.now() - heldAt} ms`);
    if (method === "GET" && heldIds.has(id)) return change((body) => ({ ...body, status: "closed" }));
  }
  if (fault === "acceptNotMine" && reply.ok && path.endsWith("/actions")) {
    return change((body) => ("acceptedByThisSession" in body ? { ...body, acceptedByThisSession: false } : body));
  }
  return reply;
};
