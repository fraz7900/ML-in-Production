#!/usr/bin/env bash
# From the reviewed worktree root after npm ci --ignore-scripts and npm run build:shared
# Usage: bash pr195-astra-r1.sh interest|cursor|revision|privacy|size
# The six touched suites stay green. The added check must fail only for the changed copy.
set -eu
d=$(mktemp -d "$PWD/data/pr195.XXXXXXXX")
cd projects/yaarian/apps/mobile
mkdir "$d/__tests__"
ln -s "$PWD/src" "$d/src"
ln -s "$PWD/test-support" "$d/test-support"
ln -s "$PWD/../../node_modules" "$d/node_modules"
cp __tests__/unknownFields.test.ts "$d/__tests__/extended.test.ts"
cat >> "$d/__tests__/extended.test.ts" <<'TESTS'
it("review optional",async()=>{
 const {introLanguage,...plain}=request;
 const byInterest={...plain,introPromptId:"shared_interest",introInterest:"cricket"};
 const invalid={...byInterest,introPromptId:"hi_connect"};
 await expect(clientFor(everywhere({items:[invalid]})).listFriendRequests()).rejects.toMatchObject({code:'invalid_response'});
 await expect(clientFor(everywhere({items:[byInterest]})).listFriendRequests()).resolves.toStrictEqual({items:[byInterest]});
 for(const {v,parse} of VERSIONS){
 const frame={v,eventId:EVENT_ID,type:'friend.request.updated',request:byInterest};
 expect(parse(JSON.stringify(everywhere(frame)))).toStrictEqual({kind:'event',event:frame});
 expect(parse(JSON.stringify(everywhere({...frame,request:invalid})))).toStrictEqual({kind:'ignored'});
 }
});
it("review cursor",async()=>{
 const body={items:[profile],nextCursor:'abc'};
 await expect(clientFor(everywhere(body)).discover({languages:['ur']})).resolves.toStrictEqual(body);
 await expect(clientFor(everywhere({...body,nextCursor:" "})).discover({languages:['ur']})).rejects.toMatchObject({code:'invalid_response'});
});
it("review privacy",()=>{
 const log=jest.spyOn(console,'log').mockImplementation(()=>{});
 parseServerFrameV2(JSON.stringify(everywhere({v:2,eventId:EVENT_ID,type:'chat.message',message})));
 expect(log).not.toHaveBeenCalled();
});
it("review max",async()=>{
 const suffix='a'.repeat(64);
 const m={...message,from:'acct_'+suffix,id:'msg_'+suffix,friendshipId:'fshp_'+suffix,text:'\u0001'.repeat(1000)};
 const body={items:Array(200).fill(m)};
 const full=JSON.stringify(body).replace(/"(?:[^"\\]|\\.)*"/g,t=>'"'+Array.from(JSON.parse(t) as string,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')).join('')+'"');
 console.log('normal/maximally escaped',JSON.stringify(body).length,full.length);
 const c=new ApiClient({baseUrl:'https://api.example.invalid', getToken:()=>TOKEN,fetchImpl:async()=>new Response(full)});
 expect((await c.listMessages(FRIENDSHIP as never)).items).toHaveLength(200);
});
it("review revision",async()=>{
 await expect(clientFor(everywhere({...settings,revision:0})).getCallSettings()).rejects.toMatchObject({code:"invalid_response"});
});
it("review special names and duplicate fields",async()=>{
 const client=(t:string)=>new ApiClient({baseUrl:"https://api.example.invalid", getToken:()=>TOKEN,fetchImpl:async()=>new Response(t)});
 const raw='{"__proto__":{"receiveCalls":false},"constructor":{"prototype":{"receiveCalls":false}},"receiveCalls":false,"receiveCalls":true,"quietHours":null}';
 await expect(client(raw).getCallSettings()).resolves.toStrictEqual(settingsInput);
 await expect(client(raw.replace('"receiveCalls":false,"receiveCalls":true,','')).getCallSettings()).rejects.toMatchObject({code:"invalid_response"});
 for(const k of ["__proto__","constructor","ip","toString"]) {
 const urls:string[]=[];
 const obj=JSON.parse('{"receiveCalls":true,"quietHours":null,"'+k+'":1}');
 await expect(clientFor(settings,urls).setCallSettings(obj)).rejects.toBeDefined();
 expect(urls).toHaveLength(0);
 }
 for(const {parse,v} of VERSIONS){
 const wire='{"v":'+v+',"eventId":"'+EVENT_ID+'","type":"call.declined","type":"call.accepted","callId":"'+CALL_ID+'","constructor":42,"__proto__":{"type":"call.ended"}}';
 expect(parse(wire)).toStrictEqual({kind:"event",event:{v,eventId:EVENT_ID,type:"call.accepted",callId:CALL_ID}});
 expect(parse(wire.replace('"call.accepted"','"future"'))).toStrictEqual({kind:"ignored"});
 }
});
it('review malformed values',async()=>{
 for(const val of ['{"toString":1,"constructor":2,"valueOf":0}', '['.repeat(12000)+']'.repeat(12000)]){
 const base='{"v":1,"eventId":"'+EVENT_ID+'","type":"call.ended","callId":"'+CALL_ID+'","reason":'+val+'}';
 expect(parseServerFrame(base)).toStrictEqual({kind:"ignored"});
 expect(parseServerFrame(base.replace('"call.ended"',val))).toStrictEqual({kind:"ignored"});
 }
});
TESTS
case "$1" in
 interest) expr='s/\.filter((\[key\]) => /\.filter(([key]) => key !== "introInterest" \&\& /' ;;
 cursor) expr='/const parsed = schema.safeParse/i\  if (typeof (raw as any)?.nextCursor === "string") (raw as any).nextCursor=null;' ;;
 revision) expr='/const parsed = schema.safeParse/i\  if ((raw as any)?.revision === 0 \&\& (raw as any)?.receiveCalls !== undefined) (raw as any).revision=1;' ;;
 privacy) expr='/const parsed = schema.safeParse/i\  if ((raw as any)?.v === 2 \&\& (raw as any)?.type === "chat.message") console.log(Object.keys(raw as any));' ;;
 size) expr='s/2 \* 1024 \* 1024/1250000/' ;;
 *) exit 2 ;;
esac
sed "$expr" src/serverData.ts > "$d/mutant.ts"
map="--moduleNameMapper={\"/serverData$\":\"$d/mutant.ts\"}"
runner=../../node_modules/.bin/jest
extended=(--runInBand --roots "$PWD" "$d" --runTestsByPath "$d/__tests__/extended.test.ts" -t 'review ')
"$runner" "${extended[@]}"
"$runner" --runInBand "$map" --runTestsByPath __tests__/{apiClient,callApi,consentContract,handleBookSession,profileSetup,unknownFields}.test.ts
"$runner" "$map" "${extended[@]}"
