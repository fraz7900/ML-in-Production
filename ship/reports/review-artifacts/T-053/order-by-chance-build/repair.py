base = "projects/yaarian/services/backend/src/"
def swap(name, old, new):
    body = open(base + name).read()
    assert body.count(old) >= 1, (name, old)
    open(base + name, "w").write(body.replace(old, new, 1))

swap("staff/truth.test.ts", '''  async function report(by: Person, about: Person, body: object = {}): Promise<string> {
''', '''  const reportIds = async () => (await sql("SELECT id FROM reports")).map((row) => row.id as string);
  async function report(by: Person, about: Person, body: object = {}): Promise<string> {
    const before = new Set(await reportIds());
''')
swap("staff/truth.test.ts", '''    return (await sql("SELECT id FROM reports ORDER BY created_at DESC, id LIMIT 1"))[0].id as string;
''', '''    // The id this request added: the newest time is not certain to be its row.
    const added = (await reportIds()).filter((id) => !before.has(id));
    expect(added).toHaveLength(1);
    return added[0]!;
''')
first = '''    expect((await report(a, b, "profile")).statusCode).toBe(204);
'''
swap("bio-opener.test.ts", first, first + '''    // Two reports can share a millisecond: the first is moved back so that their order is certain.
    await sql("UPDATE reports SET created_at = created_at - interval '1 second'");
''')
received = '''    expect(received.statusCode).toBe(201);
'''
swap("safety/erase/f7-story.test.ts", received, received + '''    // Two messages can share a millisecond: the first is set before the second so that their order is certain.
    await pool.query("UPDATE messages SET sent_at = (SELECT sent_at FROM messages WHERE id = $2) - interval '1 second' WHERE id = $1",
      [sent.json<{ id: string }>().id, received.json<{ id: string }>().id]);
''')
