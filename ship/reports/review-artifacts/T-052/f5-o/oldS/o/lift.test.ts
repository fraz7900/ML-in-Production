// Review only (de22ac49): what a profile offers to somebody I have asked, who has asked me, or who is my friend. The real app, the real React.
import { app, fakes, unfake, press, turn, deferred, jsonResponse, FRIEND, no, PROFILE } from "../a10/app";
import { makeRequest } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(() => fakes("android"));
afterEach(() => unfake());
type Held = ReturnType<typeof deferred<Response>>;
const ME = PROFILE.accountId;
const CARD = { accountId: FRIEND, handle: "quiet_owl", languages: ["en"], interests: ["music"] };
const mine = (status = "pending") => makeRequest({ from: ME as never, to: FRIEND as never, status: status as never });
const theirs = () => makeRequest({ from: FRIEND as never, to: ME as never });
const SENT = /You've sent a request|Friend request sent/;
const OFFER = "Send friend request";
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };

/** `list` is what the server says for my requests; a held one when it is a function. */
async function person(list: () => Response | Promise<Response>) {
  const a = await app();
  const now = { list };
  a.good("GET /v1/friendships", { items: [] });
  a.good(`GET /v1/profiles/${FRIEND}`, CARD);
  a.answers.set("GET /v1/friend-requests", () => now.list());
  const get = a.answers.get.bind(a.answers);
  a.answers.get = (line) => (line.startsWith("GET /v1/discovery") ? () => jsonResponse({ items: [CARD], nextCursor: null }) : get(line));
  const posts: Held[] = [];
  a.answers.set("POST /v1/friend-requests", () => { const one = deferred<Response>(); posts.push(one); return one.promise; });
  const s = await a.start();
  await press(s, "Find friends"); await press(s, "Music"); await press(s, "Browse");
  const open = async () => {
    const tile = s.hosts().find((h) => typeof h.props.onClick === "function" && s.words(h).includes("quiet_owlYou"))!;
    (tile.props as any).onClick(event); await turn(); await turn();
  };
  return { a, s, posts, now, open, end: () => s.render(null) };
}
const items = (...all: unknown[]) => () => jsonResponse({ items: all });



test.each(["sent","held","off"])("same sign-in suspension then active, POST %s", async how=>{
 const q=await person(items());
 try{
 await q.open(); await press(q.s,OFFER);
 if(how==="sent"){q.posts[0].resolve(jsonResponse(mine(),201));await turn();await turn()}
 q.now.list=()=>no(500,"internal");
 const scope=q.a.owner.scopes.current(), auth=q.a.auth;
 const token=auth.getView().state.session.sessionToken;
 if(how==="off"){
 await auth.signOut();await turn();
 q.posts[0].resolve(jsonResponse(mine(),201));await turn();await turn();
 await auth.register({handle:"nice_owl",declaredAdult:true,acceptedTerms:true});await turn();await turn();
 expect(q.a.owner.scopes.current()).not.toBe(scope);
 }else{
 q.a.server.barred={status:"suspended",until:null,reason:"spam"};
 auth.suspended(token,auth.currentAsked());await turn();await turn();
 expect(auth.getView().barred).not.toBeNull();
 q.a.server.barred=null;await auth.checkAccount();await turn();await turn();
 expect(auth.getView().barred).toBeNull();expect(q.a.owner.scopes.current()).toBe(scope);
 }
 q.now.list=()=>no(500,"internal");
 await press(q.s,"Find friends");await press(q.s,"Music");await press(q.s,"Browse");await q.open();
 if(how==="held"){q.posts[0].resolve(jsonResponse(mine(),201));await turn();await turn()}
 console.log(how,q.s.text());
 if(how==="off"){expect(q.s.button(OFFER)).toBeDefined();return}
 if(q.s.button(OFFER))await press(q.s,OFFER);
 expect(q.posts.length).toBe(1);
 }finally{q.end()}
});
