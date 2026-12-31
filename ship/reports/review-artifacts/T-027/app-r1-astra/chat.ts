const historyPath = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const incoming = () => mockSockets.at(-1)!.onEvent({
  type: "chat.message", message: makeMessage("late", "2026-12-25T00:00:00.000Z", FRIEND)
});
const ok = () => new Response(null, {status:204});
import { AppState, AccessibilityInfo, Platform, PixelRatio } from "react-native";
it("368: a chat event cannot erase a definitive history 404 while removal is pending",async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE,()=>jsonResponse({error:"internal"},503));
    await a.remove();
    a.no(historyPath,404);
    a.no(LIST,503);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.sent(historyPath)).toHaveLength(2);
    incoming();
    await a.shown.pass(200);
    release();
    await a.shown.pass(200);
    expect(a.text()).not.toContain("hello late");
    expect(a.text()).toContain(REMOVED);
  } finally {a.shown.unmount();}
});
it("a success in the background survives foreground refresh", async () => {
  const listeners: Function[]=[];
  jest.spyOn(AppState,"addEventListener").mockImplementation(((_,fn)=>{listeners.push(fn);return {remove:()=>{}};}) as never);
  const a=await app();
  try {
    await a.open();
    const release=a.held(REMOVE,ok);
    await a.remove();
    listeners.forEach(fn=>fn("background"));
    a.good(LIST,{items:[OWL]});
    release();
    await a.shown.pass(100);
    const count=a.sent(LIST).length;
    listeners.forEach(fn=>fn("active"));
    await a.shown.pass(100);
    expect(a.sent(LIST).length).toBeGreaterThan(count);
    expect(a.text()).toContain(REMOVED);
    expect(a.text().replace(REMOVED,"")).not.toContain(FOX.friendHandle);
  } finally {a.shown.unmount();}
});
it("iOS speaks the question once with large fonts",async()=>{
  jest.replaceProperty(Platform,"OS","ios");
  jest.spyOn(PixelRatio,"getFontScale").mockReturnValue(2);
  const said=jest.spyOn(AccessibilityInfo,"announceForAccessibilityWithOptions").mockImplementation(()=>undefined);
said.mockClear();
  const a=await app();
  try {
    await a.open();
    await a.press("Remove friend");
    incoming();
    await a.shown.pass(200);
    expect(said.mock.calls.filter(([words])=>words.includes(BLOCK_CHAT_TEXT))).toHaveLength(1);
    expect(a.buttons("Keep")).toHaveLength(1);
    expect(a.buttons("Remove friend")).toHaveLength(1);
    expect(a.buttons("Block")).toHaveLength(0);
  } finally {a.shown.unmount();}
});
it("369: a call starting before confirm is processed cancels the question",async()=>{
  const s=server();
  let up=false;
  const heard:Function[]=[];
  const calls={snapshot:()=>up?{phase:"active",overlay:true}:{phase:"idle",overlay:false},subscribe:(fn:Function)=>{heard.push(fn);return ()=>{};}};
  const chat=React.createElement(ChatScreen,{api:s.api.forSession(sessionOf("A").sessionToken),me:ME,friendship:FOX as never,bus:new EventBus(),onBack:jest.fn(),onBlocked:jest.fn()});
  const shown=mount(React.createElement(Underneath,{calls:calls as never,children:chat}));
  try {
    await shown.pass(100);
    tap(shown,"Remove friend");
    await shown.pass(1000);
    const go=reachable(shown,"Remove friend")[0]!;
    up=true;
    heard.forEach(fn=>fn());
    go.props.onClick!(EVENT);
    await shown.pass(100);
    expect(s.sent(REMOVE).length).toBe(0);
  } finally {shown.unmount();}
});

it("361: reopening a chat cannot send a second simultaneous removal", async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE, ok);
    await a.remove();
    expect(a.sent(REMOVE)).toHaveLength(1);
    await a.press("Back");
    await a.open();
    if (a.buttons("Remove friend").length) await a.remove();
    expect(a.sent(REMOVE)).toHaveLength(1);
    release();
  } finally { a.shown.unmount(); }
});

it("362: a history failure cannot suppress an unclear removal answer", async () => {
  const a = await app();
  try {
    a.no(historyPath, 503);
    await a.open();
    expect(a.sent(historyPath)).toHaveLength(1);
    a.no(REMOVE, 503);
    await a.remove();
    expect(a.sent(REMOVE)).toHaveLength(1);
    expect(a.text()).toContain(UNKNOWN);
  } finally { a.shown.unmount(); }
});

it("363: an old success must not contradict the new friendship", async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    const fresh = {...FOX, id:"fshp_HHHHHHHHHHHHHHHHHHHHHH"};
    a.good(LIST, {items:[fresh, OWL]});
    await a.catchUp();
    expect(a.text()).toContain(FOX.friendHandle);
    release();
    await a.shown.pass(100);
    expect(a.text().replace(REMOVED, "")).toContain(FOX.friendHandle);
    expect(a.text()).not.toContain(REMOVED);
  } finally { a.shown.unmount(); }
});

it("364: a repeated late success does not announce a second time", async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE, ok);
    await a.remove();
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(UNKNOWN);
    a.good(LIST, {items:[OWL]});
    await a.remove();
    expect(a.text()).toContain(REMOVED);
    await a.tab("Settings");
    await a.tab("Friends");
    expect(a.text()).not.toContain(REMOVED);
    release();
    await a.shown.pass(100);
    expect(a.text()).not.toContain(REMOVED);
  } finally { a.shown.unmount(); }
});

it("a message while waiting, a failed list and reconnect cannot bring it back", async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE, ok);
    await a.remove();
    incoming();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello late");
    a.no(LIST,503);
    release();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    a.good(LIST,{items:[FOX,OWL]});
    mockSockets.at(-1)!.onStatus("open");
    incoming();
    await a.shown.pass(1000);
    expect(a.text().replace(REMOVED,"")).not.toContain(FOX.friendHandle);
    expect(a.text()).toContain(OWL.friendHandle);
  } finally { a.shown.unmount(); }
});

it.each([403,503])("chat works after %i", async status => {
  const a = await app();
  try {
    await a.open();
    a.no(REMOVE,status);
    await a.remove();
    incoming();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello late");
    const send = historyPath.replace("GET","POST");
    a.good(send,makeMessage("test","2026-12-26T00:00:00.000Z"));
    await a.type("hello test");
    await a.press("Send");
    expect(a.sent(send)).toHaveLength(1);
    expect(a.text()).toContain("hello test");
    await a.press("Report message");
    expect(a.text()).toContain("About this message:");
    await a.shown.pass(1000);
    await a.press("Back");
    await a.press("Block");
    expect(a.text()).toContain(BLOCK_CONFIRM_TEXT);
    await a.press("Go back");
    await a.shown.pass(1000);
    await a.press("Back");
    expect(a.text()).toContain(OWL.friendHandle);
  } finally { a.shown.unmount(); }
});

it("touch down early, lift late",async () => {
  const a = await app();
  try {
    await a.open();
    await a.press("Remove friend");
    const go = a.shown.find("confirm",({props})=>props.label==="Remove friend" && props.kind==="danger").props;
    (go.onTouchStart as Function)();
    await a.shown.pass(1000);
    (go.onTouchEnd as Function)();
    tap(a.shown,"Remove friend");
    await a.shown.pass(50);
    expect(a.sent(REMOVE)).toHaveLength(0);
  } finally { a.shown.unmount(); }
});
