feat: one route that gives a file out, switched off (T-056 A7)

`GET /v1/files/*` gives a file to a signed-in person who may see it; what stands after `files/` is the id. Everything else
is the same 404, also an id of any length or form. It is a wildcard because the router answers a named part over 100
letters itself, with a 400, before the sign-in and the count. A broken percent sign stays the framework's 400.

**Switched off.** The route is there only with the pool for files, which only `FILES=on` makes, and `FILES=on` still does
not start. The server's list of kinds is empty.

- One statement decides and reads. A kind brings its type and its read rule; a kind without one stops the start.
- Limits an hour for each person: 1,000 questions before the statement; after it 100 for a stranger's files, 600 for
  one's own and a friend's together.
- 2 places for a person and 16 on the server, held until the statement has settled and the answer is out or cut. Every
  answer that holds a place has 3 s, plus the file's size at 20 kB/s, then the connection is cut.
- The database connection is back before the first byte goes out.

No migration, no package, no change in `packages/shared`.

**Comes with A7b, which follows directly; nothing is switched on before it.** Tests of: the start check of kinds; the
wait and 503 for a person's third place; the 16 places of the server; an answer queued on a connection that goes; the
time of 3 s plus size; no byte of a refused file read; one statement decides and reads; nothing of a database error in
the answer or the log. The code for all of these is in this change.

**Open.** `GET /v1/files/*` is not yet in `OPEN_TO_OLD_APPS`: a guard test wants every entry to be a registered
route. It goes in with the first slice that brings a kind (C1).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
