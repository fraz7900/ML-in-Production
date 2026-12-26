// From apps/mobile/__tests__ use ../ instead of ../../../projects/yaarian/apps/mobile/.
import { mount, type Drawn } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/realApp/mount";
import * as React from "react";
import { SignedInApp } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/SignedInApp";
import { TOKEN, ME, FRIEND } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
import { INTRO_PROMPTS } from "@yaarian/shared";

it("does not substitute a default request during an active touch", async () => {
  jest.useFakeTimers();
  const socket = globalThis.WebSocket;
  globalThis.WebSocket = class { close() {} } as never;
  const mine = {accountId: ME, handle: "me_here", languages: ["en","ur"], interests: ["music"]};
  const other = {...mine, accountId: FRIEND, handle: "quiet_owl"};
  const sent: unknown[] = [];
  let finish: (() => void) | undefined;
  const api = {
    forSession: () => api,
    getMyProfile: async () => mine, getProfile: async () => other,
    listFriends: async () => ({items: []}),
    getCatalog: async () => ({interests: mine.interests, languages: mine.languages}),
    discover: async () => ({items: [other], nextCursor: null}),
    saveMyProfile: (input: object) => new Promise(resolve => {finish = () => resolve({...mine,...input});}),
    sendFriendRequest: async (body: unknown) => {sent.push(body);},
  };
  const app = mount(React.createElement(SignedInApp,{api: api as never, session:{accountId: ME,sessionToken:TOKEN} as never,wsOrigin:"wss://api.example.test", onSignOut:()=>{}}));
  const button = (label: string) => app.find(label, b => typeof b.type === "string" && b.touchable && typeof b.props.onClick==="function" && b.words.startsWith(label));
  const touch = {persist:()=>{},currentTarget:{measure:()=>{}},nativeEvent:{touches:[{pageX:2,pageY:2}],changedTouches:[{pageX:2,pageY:2}]}};
  const down = (b: Drawn) => {
    const props = b.props as Record<string, (e: object)=>unknown>;
    expect(props.onStartShouldSetResponder!(touch)).toBe(true);
    props.onResponderGrant!(touch);
    return () => props.onResponderRelease!(touch);
  };
  const preview = () => {
    const lines = app.drawn().filter(b=>typeof b.type==="string"&&b.type.endsWith("Text")).map(b=>b.words);
    return lines[lines.indexOf("Send friend request")-1];
  };
  try {
    await app.pass();
    for (const label of ["Settings","Edit your profile","English","Save profile","Back","Find friends","Music","Browse","quiet_owl","Choose other words","We both speak English!","Choose other words"]) {
      down(button(label))();
      await app.pass();
    }
    expect(finish).toBeDefined();
    expect(preview()).toBe("We both speak English!");
    const release = down(button("Send friend request"));
    finish!();
    await app.pass();
    if (process.env.FAULT === "original") {
      expect(button("Send friend request").props.accessibilityState).toMatchObject({disabled:true});
    } else expect(preview()).toBe(INTRO_PROMPTS.hi_connect.text);
    expect(sent).toHaveLength(0);
    release();
    await app.pass();
    expect(app.problems).toEqual([]);
    expect(sent).toEqual([]);
  } finally {
    app.unmount();
    globalThis.WebSocket=socket;
    jest.useRealTimers();
  }
});
