from test import *
p=d/'jest.config.js'
p.write_text(p.read_text().replace('t-041-197-review-opus','t-[^/]+-review-opus'))
old=(d/'a14.test.ts').read_text()
header=old[:old.index('it("control')].replace('status:"accepted"})','status:"accepted",friendship:fresh})')
(d/'sizes.test.ts').write_text(header+'''it.each([0,1,199,200,201])("P2 with %i prior friends",async n=>{
'''+old.split('gets the question too",async()=>{')[1].split('it("a profile')[0].replace('length:200','length:n').replace('toBe(2)','toBe(1)')+'''
it("hello does not land",async()=>{await accept({hello:true});expect(app.text()).not.toContain("asked:")})
''')
p=d/'sizes.test.ts'
p.write_text(p.read_text().replace('makeRequest({introPromptId:"ask_tea"','makeRequest({introPromptId:w.hello?"hi_connect":"ask_tea"'))
a=(d/'s/more.test.ts').read_text()
b=(d/'o/asked.test.ts').read_text()
c=(d/'s/landing.test.ts').read_text()
(d/'s/tab.test.ts').write_text(a[:a.index('test("manual')]+a[a.index('test("Android save'):a.index('test("Android Block')].replace('expect(await pressBack()).toBe(true);','s.tap("Friends");'))
(d/'o/session.test.ts').write_text(b[:b.index('test("A1')]+'''
test("return before POST answers, list still out",async()=>{
 const q=await person(items());
 try{
 await q.open();await press(q.s,OFFER);await press(q.s,"Back");
 const held=deferred<Response>();q.now.list=()=>held.promise;await q.open();
 q.posts[0].resolve(jsonResponse(mine(),201));await turn();await turn();
 console.log(q.s.text());if(q.s.button(OFFER))await press(q.s,OFFER);
 expect(q.posts.length).toBe(1);
 held.resolve(jsonResponse({items:[]}));await turn();expect(q.s.button(OFFER)).toBeUndefined();
 }finally{q.end()}
});
''')
(d/'s/fallback.test.ts').write_text(c[:c.index('test("no loaded')]+'''
test("failed accept read with earlier read still out must not navigate later",async()=>{
 const q=await requests();try{
 await q.a.front(); await press(q.s,"Accept");await q.yes(0,0);
 expect(q.reads.length).toBe(2);q.reads[1].reject(new Error("offline"));await turn();await turn();
 await q.a.front();await q.list(2,F[0]);console.log(q.s.text());expect(q.s.text()).not.toMatch(ASKED);
 }finally{q.end()}
})
''')
run('own','last5-astra/(s/tab|s/fallback|o/session|sizes|extra).test')
