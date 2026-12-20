// PR #123 at 0c763b6. Insert in services/backend/src/sweep.test.ts immediately before the first F-T-019-7 test.
// From projects/yaarian after npm ci --ignore-scripts and npm run build:shared, with local compose available:
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t F-T-019-2022
  it("F-T-019-2022 deduplicates a removal committed during a sweep decision", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    removeWorks = false;
    // A previous sweep stopped after committing a check. Maintenance resumes it
    // between this sweep's duplicate lookup and denial commit.
    const prior = "swp_ev_" + randomUUID();
    await sql(`INSERT INTO livekit_inbox(event_id,kind,event_created_at,room_name,room_sid,identity,participant_sid)
      VALUES ($1,'participant_joined',1,$2,$3,$4,$5)`, [prior,w.id,w.sid,w.identity.callee,sid]);
    const { processInboxEvent } = await import("./rooms/join-check.js");
    let raced = false;
    const interleave: Media = { ...media, rooms: async names => {
      if (!raced && names.length && listed.length) {
        raced = true;
        expect(await processInboxEvent(services(), prior)).toBe("denied");
      }
      return media.rooms(names);
    } };
    await sweepPass({ ...services(), media: interleave });
    expect(raced).toBe(true);
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
  });
