
// ---- An ending that comes under a friend's ring (screens design, section 9 point 2: "the ending shows once the ring was
// declined or ran out; if A accepted the ring, silent"). Older than P7c: `otherCallSlot` calls the ring's own ended screen "talking".
it.each(["call.cancelled", "call.expired"] as const)("OPEN: closed under a ring that then goes by %s: the ending shows", async (how) => {
  const t = await app("ios");
  t.practice.ask(CHOICE as never);
  await t.draw();
  await t.ring();
  await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
  expect(t.practice.snapshot().phase).toBe("noCall");
  await t.publish(callEvent(how) as never);
  await t.press("Close");
  expect(words(reachable(t.tree()))).toContain("No practice call this time. sam may be busy.");
});
