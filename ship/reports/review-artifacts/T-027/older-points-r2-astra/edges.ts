import { ApiError } from "../src/api/errors";

it.each(["12", "21", "34", "43", "3412", "3421"])("release in one turn %s", async order => {
  const a = await app();
  try {
    await a.open();
    const finish: Record<string, () => void> = {};
    const spy = jest.spyOn(a.own, "sendMessage");
    for (const key of [...order].sort()) {
      spy.mockImplementationOnce(() => new Promise((resolve, reject) => {
        finish[key] = () => {
          if (key === "1") reject(new ApiError("rate_limited", 429));
          else if (key === "3") reject(new ApiError("not_friends", 409));
          else resolve(makeMessage("good" + key, "2026-12-27T00:00:00.000Z", ME) as never);
        };
      }));
      await a.type("words " + key);
      await a.press("Send");
    }
    expect(spy).toHaveBeenCalledTimes(order.length);
    for (const key of order) finish[key]!();
    await a.shown.pass(100);
    for (const key of ["2", "4"]) if (order.includes(key)) expect(a.text()).toContain("hello good" + key);
    expect(a.text().includes(errorText("rate_limited"))).toBe(order.endsWith("1"));
    expect(a.text().includes(errorText("not_friends"))).toBe(order.endsWith("3"));
  } finally { a.shown.unmount(); }
});

it.each([true, false])("equal wording, successful send before history recovers %s", async (clear) => {
  const a = await app();
  try {
    a.no(HISTORY, 503);
    await a.open();
    const lost = errorText("internal");
    expect(a.text()).toContain(lost);
    await (await send(a, "lost", failed))();
    expect(a.sent(POST)).toHaveLength(1);
    expect(a.text().split(lost)).toHaveLength(2);
    const succeed = async () => {
      await (await send(a, "again", () => message("again")))();
      expect(a.text()).toContain("hello again");
    };
    if (clear) await succeed();
    expect(a.text().split(lost)).toHaveLength(2);
    a.good(HISTORY, { items: [makeMessage("read", "2026-12-24T00:00:00.000Z", FRIEND)] });
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.text()).toContain("hello read");
    expect(a.text().includes(lost)).toBe(!clear);
    if (!clear) await succeed();
    expect(a.text()).not.toContain(lost);
  } finally { a.shown.unmount(); }
});

it("rebuild during a pending send isolates old and new errors", async () => {
  const a = await app(true);
  try {
    await a.open();
    const old = await send(a, "old", failed);
    await (await send(a, "other", slow))();
    expect(a.text()).toContain(errorText("rate_limited"));
    await a.again();
    await a.open();
    expect(a.text()).not.toContain(errorText("rate_limited"));
    await (await send(a, "new", slow))();
    await old();
    expect(a.text()).not.toContain(errorText("internal"));
    expect(a.text()).toContain(errorText("rate_limited"));
    await (await send(a, "next", () => message("next")))();
    expect(a.text()).toContain("hello next");
    expect(a.text()).not.toContain(errorText("rate_limited"));
  } finally { a.shown.unmount(); }
});
