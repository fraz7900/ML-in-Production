
// ---- Round 2's own cases (P7c at 494108ec) ----
const CARD2 = req({ id: `treq_${"W".repeat(22)}`, requester: OTHER as never, recipient: ME, createdAt: "2026-12-16T12:00:01.000Z" as never });
const CARD_WORDS = "kite_runner asks for a practice call.";
const count = (text: string) => said.filter((one) => one === text).length;

describe.each(["ios", "android"] as const)("P7c on %s", (platform) => {
  it("the asker's whole way: each text once, no live region; under the ring nothing; seen again it is said again", async () => {
    const t = await app(platform);
    t.practice.ask(CHOICE as never);
    await t.draw();
    await t.draw();
    expect(seen(t.tree()).live).toEqual([]);
    expect(said.filter((one) => one === WAITING)).toHaveLength(1);
    const before = said.length;
    await t.ring();
    await t.draw();
    expect(said.slice(before)).toEqual(platform === "ios" ? ["sam is calling you"] : []);
    expect(seen(t.tree()).live).toEqual(expect.arrayContaining([expect.stringContaining("calling")]));
    await t.publish(callEvent("call.cancelled") as never);
    const beforeClose = said.length;
    await t.press("Close");
    await t.draw();
    expect(said.slice(beforeClose)).toEqual([WAITING]);
    await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
    await t.draw();
    expect(count("No practice call this time. sam may be busy.")).toBe(1);
  });

  it("the ending that comes while a friend's call lies over it is said once, when it is seen", async () => {
    const t = await app(platform);
    t.practice.ask(CHOICE as never);
    await t.draw();
    await t.ring();
    await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
    await t.draw();
    process.stdout.write(`DURING ${platform} ${JSON.stringify(t.practice.snapshot())}\n`);
    expect(count("No practice call this time. sam may be busy.")).toBe(0);
    await t.publish(callEvent("call.cancelled") as never);
    process.stdout.write(`BEFORE CLOSE ${platform} ${JSON.stringify([t.practice.snapshot().phase, t.calls.controller.snapshot().phase])}\n`);
    await t.press("Close");
    await t.draw();
    process.stdout.write(`UNDER ${platform} ${JSON.stringify([t.practice.snapshot(), seen(t.tree()).words])}\n`);
    expect(count("No practice call this time. sam may be busy.")).toBe(1);
  });

  it("two requests of the same person: both cards are said, with the same words, each once", async () => {
    const t = await app(platform);
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.publish({ type: "talk.request.received", request: CARD2 });
    await t.pass(1500);
    await t.draw();
    expect(count(CARD_WORDS)).toBe(1);
    await t.press("Not now");
    await t.pass(1500);
    await t.draw();
    expect(seen(t.tree()).buttons).toContain("Not now");
    expect(count(CARD_WORDS)).toBe(2);
  });

  it("a card that comes during a friend's ring is said once, after it; a card said before the ring is not said again", async () => {
    const t = await app(platform);
    t.answers[`GET ${PATHS.talkRequests}`] = () => ({ items: [CARD] });
    t.answers[`GET ${PATHS.talkRequests}/${CARD.id}`] = () => CARD;
    await t.ring();
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.draw();
    expect(count(CARD_WORDS)).toBe(0);
    await t.publish(callEvent("call.cancelled") as never);
    await t.press("Close");
    await t.pass(8000);
    await t.draw();
    process.stdout.write(`AFTER ${platform} ${JSON.stringify([t.practice.answer.snapshot(), t.sent.slice(-4), said])}\n`);
    expect([seen(t.tree()).buttons.includes("Not now"), count(CARD_WORDS)]).toEqual([true, 1]);
  });

  it("a card said before a friend's ring is not said again after it", async () => {
    const t = await app(platform);
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.draw();
    t.answers[`GET ${PATHS.talkRequests}`] = () => ({ items: [CARD] });
    t.answers[`GET ${PATHS.talkRequests}/${CARD.id}`] = () => CARD;
    await t.ring();
    await t.publish(callEvent("call.cancelled") as never);
    await t.press("Close");
    await t.pass(8000);
    await t.draw();
    process.stdout.write(`AFTER ${platform} ${JSON.stringify([t.practice.answer.snapshot(), t.sent.slice(-4), said])}\n`);
    expect([seen(t.tree()).buttons.includes("Not now"), count(CARD_WORDS)]).toEqual([true, 1]);
  });

  it("the panel over the card: what is said when it opens and closes", async () => {
    const t = await app(platform);
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.pass(1500);
    await t.draw();
    await t.press("Report or block");
    const before = said.length;
    expect(back.at(-1)?.()).toBe(true);
    await t.draw();
    await t.draw();
    process.stdout.write(`PANEL ${platform} ${JSON.stringify([said.slice(0, before), said.slice(before)])}\n`);
    expect(seen(t.tree()).buttons).toContain("Not now");
  });

  it("the practice call after the yes: what is said and what is a live region", async () => {
    const t = await app(platform);
    t.answers[`POST ${PATHS.talkRequestAction(CARD.id)} accept`] = () => ACCEPTED;
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.pass(1500);
    await t.draw();
    await t.press("Yes, start the call");
    await t.draw();
    process.stdout.write(`YES ${platform} ${JSON.stringify([said, seen(t.tree()).live, seen(t.tree()).words])}\n`);
  });
});
