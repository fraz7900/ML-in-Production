"""Rewrites acrossTheHour and its two tests in report.test.ts. Every old text must stand there exactly once."""
from pathlib import Path

path = Path("src/safety/erase/report.test.ts")
text = path.read_text()


def put(old: str, new: str) -> None:
    global text
    assert text.count(old) == 1, old
    text = text.replace(old, new)


def block(first: str, after: str, new: str) -> None:
    start = text.index(first)
    end = text.index(after, start)
    put(text[start:end], new)


block("  /**\n   * Runs a report that has to wait", "  // F-T-052-1924:", """  /**
   * Runs a report that has to wait for friend_requests until the hour that `set` chose has struck. Every run's counts
   * have to agree with each other (F-T-052-2071). The counts of a run whose statement began before the hour are returned;
   * after a late start the hour is set anew, with more room.
   */
  async function acrossTheHour(set: (hour: Date) => Promise<unknown>, start: () => ReturnType<typeof erase>,
    counts: (report: { lines: string[] }) => unknown[]) {
    for (const ahead of [2, 4, 6]) {
      // F-T-052-2042: one time from the database, and both the rows and the limits come from it.
      const [{ hour, after }] = await sql<{ hour: Date; after: Date }>(`SELECT t + make_interval(secs => $1) AS hour,
        t + make_interval(secs => $1 + 1) AS after FROM (SELECT clock_timestamp() AS t) c`, [ahead]) as [{ hour: Date; after: Date }];
      await set(hour);
      const holder = await world.pool.connect();
      let running: ReturnType<typeof erase> | undefined;
      let early = false;
      try {
        await holder.query("BEGIN");
        await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
        running = start();
        await vi.waitFor(async () => {
          // By the lock and not by the statement's text, which the server cuts short long before the table's name. Its
          // start is the time it judges by, however late it is looked at.
          const [seen] = await sql<{ early: boolean }>(`SELECT a.query_start < $1 AS early FROM pg_locks l
            JOIN pg_stat_activity a ON a.pid = l.pid WHERE l.relation = 'friend_requests'::regclass AND NOT l.granted
              AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())`, [hour]);
          expect(seen).toBeDefined();
          early = seen!.early;
        }, { timeout: 10_000 });
        await sql("SELECT pg_sleep(EXTRACT(EPOCH FROM ($1::timestamptz - clock_timestamp())))", [after]);
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
      const seen = counts(await running);
      expect(new Set(seen).size, `one report, two times: ${seen}`).toBe(1);
      if (early) return seen;
    }
    throw new Error("the report never began to wait before its hour");
  }

""")

put("""    const late = (lines: string[]) => [lines[0], lines[2]].map((line) => / late=(\\d+)/.exec(line!)?.[1]);""",
    """    // The chats, requests, consents and calls of the pair, which all come to their late hour together.
    const late = ({ lines }: { lines: string[] }) => [0, 2, 3, 4].map((at) => / late=(\\d+)/.exec(lines[at]!)?.[1]);""")
block("    const across = await acrossTheHour(async (ahead) => {", "    // F-T-052-2000: nor now()",
      """    const across = await acrossTheHour(async (hour) => {
      await sql("UPDATE friendships SET removed_at = $1::timestamptz - interval '60 hours'", [hour]);
      await sql("UPDATE friend_requests SET expires_at = $1::timestamptz - interval '60 hours'", [hour]);
    }, () => { texts.length = 0; return erase("check", {}, pool); }, late);
    expect(across).toEqual(["0", "0", "0", "0"]);
    expect(late(await erase("check"))).toEqual(["1", "1", "1", "1"]); // the hour has passed by now
""")
block("    const across = await acrossTheHour((ahead) => sql(", "  // D-400:",
      """    const across = await acrossTheHour((hour) => sql(
      "UPDATE friendships SET removed_at = $1::timestamptz - interval '48 hours'", [hour]),
    () => erase("dry-run"), counts);
    expect(across).toEqual([0, 0, 0, 0]);
    expect(counts(await erase("dry-run"))).toEqual([1, 1, 1, 1]); // the hour has passed by now
  });

""")
put("though one turn takes no more than 500\"", "though one turn takes up no more than 500 requests\"")
put("// F-T-052-1924: a chat and a request come to their late hour", "// F-T-052-1924: a pair and a request come to their late hour")
path.write_text(text)
