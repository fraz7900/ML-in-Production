# Adds ("on") or removes ("off") the forcing lines in the three tests; they are never committed.
import sys
mode = sys.argv[1]
base = "projects/yaarian/services/backend/src/"
def put(name, anchor, text, before=False):
    path = base + name
    body = open(path).read()
    done = text + anchor if before else anchor + text
    old, new = (anchor, done) if mode == "on" else (done, anchor)
    assert old in body, (mode, name, anchor)
    open(path, "w").write(body.replace(old, new, 1))

# truth: the row of this request gets a time just before every other row.
put("staff/truth.test.ts", "  async function report(by: Person, about: Person, body: object = {}): Promise<string> {\n",
    '    const forced = (await sql("SELECT id FROM reports")).map((row) => row.id);\n')
put("staff/truth.test.ts", "      { targetAccountId: about.accountId, context: \"profile\", category: \"other\", ...body });\n    expect(reply.statusCode).toBe(204);\n",
    '    await sql("UPDATE reports SET created_at = (SELECT min(created_at) FROM reports) - interval \'1 ms\' WHERE NOT id = ANY($1)", [forced]);\n')
# bio: the second report gets the first one's time of writing, less a millisecond.
first = '    expect((await report(a, b, "profile")).statusCode).toBe(204);\n'
put("bio-opener.test.ts", first, '    const [forced] = await sql("SELECT created_at::text AS at FROM reports");\n')
put("bio-opener.test.ts", '    expect(await reports()).toEqual([{ context: "profile", bio: "What I said then." }',
    '    await sql("UPDATE reports SET created_at = $1::timestamptz - interval \'1 ms\' WHERE bio IS NULL", [forced!.at]);\n', before=True)
# story: the second message gets the first one's time, less a millisecond.
put("safety/erase/f7-story.test.ts", "    expect(received.statusCode).toBe(201);\n",
    '    await pool.query("UPDATE messages SET sent_at = (SELECT sent_at FROM messages WHERE id = $1) - interval \'1 ms\' WHERE id = $2",\n'
    '      [sent.json<{ id: string }>().id, received.json<{ id: string }>().id]);\n')
