// T-041: what the asker reads of a request, without what must differ from one request to the next. How long a request
// lasts stays (expiresAt minus createdAt): another length would tell one end from another (F-T-041-2003, 2022, 2042).
export function bareText(body: string): string {
  const times = (name: string) => [...body.matchAll(new RegExp(`"${name}":"([^"]+)"`, "g"))]
    .map((found) => Date.parse(found[1]!));
  const made = times("createdAt");
  return JSON.stringify([times("expiresAt").map((end, i) => end - made[i]!),
    body.replace(/(treq|acct)_[\w-]+/g, "$1").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time")]);
}

export function bareReply(reply: { statusCode: number; body: string; headers: object }): string {
  const headers = Object.entries(reply.headers).filter(([name]) => name !== "date" && name !== "content-length");
  return JSON.stringify([reply.statusCode, headers, bareText(reply.body)]);
}
