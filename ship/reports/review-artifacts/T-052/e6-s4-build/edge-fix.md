# S4: the line passing the pair in the middle of one call (found by the builder, NOT in the branch)

Each statement of `eraseConsentStep` asks "due" for itself (its own `statement_timestamp()`, and under READ
COMMITTED its own reading of `erase_line`). If the pair becomes due between two statements of the last group, the
group commits in part, for example `consent_owners` stays while `consents`, `pair_notice` and the row's columns go.
With writers left it ends in a foreign-key error and a rollback instead. The next call finishes the job, and the
pair is one that ended for good, so nobody can reach it. A loop that only picks due pairs (S6) cannot hit it,
because "due" does not turn back to false while the line and the clock only move forward.

Red on the branch head: `AssertionError: expected 'erased' to be 'not_due'`. With the fix: 12 of 12 passed.
Size with both: 446 added lines (limit 420).

## Test (before `it("has no caller in src/ yet", ...)`)

```ts
  it("leaves no part of the last group behind when the line passes the pair in the middle of a call", async () => {
    const { id } = await pair();
    await end(id);
    await lineNow("-50 hours");
    await sql(`CREATE FUNCTION move_line() RETURNS trigger LANGUAGE plpgsql AS
      'BEGIN UPDATE erase_line SET line = clock_timestamp(); RETURN NULL; END'`);
    await sql("CREATE TRIGGER move_line BEFORE DELETE ON consent_owners FOR EACH STATEMENT EXECUTE FUNCTION move_line()");
    const before = await everything(id);
    expect((await step(id)).status).toBe("not_due");
    expect(await everything(id)).toEqual(before);
  });
```

## Fix (`consent-step.ts`)

1. Right after `lockPairKeys(...)`:

```ts
    // Asked before anything goes, so the line cannot pass the pair between two statements below. Each still asks again.
    const due = `EXISTS (SELECT 1 FROM friendships f WHERE f.id = $1 AND ${dueForChatEraseSql("f")})`;
    if (!await one(db, `SELECT 1 WHERE ${due}`, [friendshipId])) return { status: "not_due", deleted: 0 };
```

2. Delete the later `const due = ...` line.
3. Replace the two lines of the return by `return { status: changed ? "erased" : "nothing_left", deleted: 0 };`.

With this fix, taking `due` out of the last group's statements alone no longer turns a test red (the early question
covers it). The fault "due not asked again in the last transaction" then means taking out both.
