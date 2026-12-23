
const said = async () => (await jest.requireActual("../src/viewmodel/callUi")) as typeof import("../src/viewmodel/callUi");
const statusOf = async (phone: Awaited<ReturnType<typeof world>>["a"]) => (await said()).callOverlayModel(phone.state(), { peerLabel: "Your friend", acceptEnabled: true })?.status ?? null;

test("the microphone takes 0.7 s to publish and the other person is already there: which sentence stands on the screen", async () => {
  const w = await world();
  const push = w.a.rooms.push.bind(w.a.rooms);
  w.a.rooms.push = (...rooms) => (rooms.forEach((room) => ((room.holdPublish = true), (room.hasPeer = true))), push(...rooms));
  w.a.panel.call();
  await settle();
  w.b.accept();
  await wait(1);
  const during = await statusOf(w.a);
  w.a.rooms[0]!.completePublish();
  await settle();
  expect([during, await statusOf(w.a)]).toEqual(["Connecting audio…", "On a call with Your friend"]);
});

test.each([["the event first", false], ["the room closed first", true]])("a good End on A, %s: what B says", async (_name, roomFirst) => {
  const w = await world();
  await connect(w);
  if (roomFirst) w.b.rooms[0]!.emitDisconnected(); // the server deletes the room at End; here that arrives before `call.ended`
  w.a.end();
  await wait(1);
  w.b.close();
  const { lost } = w.b.view();
  await wait(1);
  expect([w.a.state().endedReason, lost]).toEqual(["hangup", false]);
});

test("every end of the table, word for word", async () => {
  const ends: Record<string, (string | null)[]> = {};
  const run = async (name: string, act: (w: Awaited<ReturnType<typeof world>>) => void, ringing = false) => {
    const w = await world();
    if (ringing) {
      w.a.panel.call();
      await settle();
    } else await connect(w);
    act(w);
    await wait(1);
    ends[name] = [await statusOf(w.a), await statusOf(w.b)];
  };
  await run("End on A", (w) => w.a.end());
  await run("Block on B", (w) => void w.b.controller.blockPeer(A));
  await run("A loses the connection", (w) => w.a.rooms[0]!.emitDisconnected());
  await run("Decline on B", (w) => w.b.end(), true);
  await run("Cancel on A", (w) => w.a.end(), true);
  expect(ends).toEqual({
    "End on A": ["The call ended.", "The call ended."],
    "Block on B": ["The call ended.", "This call can't continue."],
    "A loses the connection": ["The call lost its connection.", "The call ended."],
    "Decline on B": ["The call was declined.", "The call was declined."],
    "Cancel on A": ["The call was cancelled.", "The call was cancelled."],
  });
});
