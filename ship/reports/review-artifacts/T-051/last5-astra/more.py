from test import *
p=d/'s'
b=(d/'o/session.test.ts').read_text()
(d/'o/remount.test.ts').write_text(b[:b.index('test("return')]+'''
test("session memory across AppRoot remount",async()=>{
 const q=await person(items());
 try{
 await q.open();await press(q.s,OFFER);q.posts[0].resolve(jsonResponse(mine(),201));await turn();await turn();
 expect(q.s.text()).toContain("Friend request sent.");
 const scope=q.a.owner.scopes.current();q.end();await turn();q.now.list=()=>no(500,"internal");
 q.s.render(q.a.element);await turn();await turn();
 expect(q.a.owner.scopes.current()).toBe(scope);
 await press(q.s,"Find friends");await press(q.s,"Music");await press(q.s,"Browse");await q.open();
 console.log(q.s.text());expect(q.s.button(OFFER)).toBeUndefined()
 }finally{q.end()}
});
''')
b=(p/'reads2.test.ts').read_text()
(p/'history.test.ts').write_text(b[:b.index('test("FRIENDS')]+'''
test("new definitive gone with older chat refresh outstanding",async()=>{
 const a=await app();const s=await a.start();
 try{
 await press(s,"calm_fox");const reads=hold(a,MSG);
 await a.front();await a.online();expect(reads.length).toBe(2);
 reads[1].resolve(no(404,"not_found"));await turn();
 reads[0].resolve(jsonResponse({items:[makeMessage("prev","2026-12-24T00:00:00.000Z",FRIEND)]}));await turn();await turn();
 console.log(s.text());expect(s.text()).toMatch(/no longer/)
 }finally{s.render(null)}
})
''')
a=(p/'meet2.test.ts').read_text()
(p/'thanks.test.ts').write_text(a[:a.index('test("R1')]+'''
test.each(["chat","Friends","Settings","Find friends","Requests"])("receipt on %s",async tab=>{
 const c=await chat();try{
 c.t.w.wait.set(REPORTS,3000);await c.e.tap("Report message",1);await step(650);await c.e.tap("Harassment");await c.e.type(WORDS,"held");await c.e.tap("Send report");await step(700);await c.e.tap("Back");
 if(tab!=="chat"){await c.e.tap("Back");if(tab!=="Friends")await c.e.tap(tab)}
 await step(4000);
 const live=c.t.s.hosts().filter(h=>h.props.accessibilityLiveRegion==="polite"&&c.t.s.words(h).includes(THANKS));
 console.log(tab,c.e.text(),said,live.length);expect(c.e.text().split(THANKS)).toHaveLength(2);
 if(tab==="Settings"){await c.e.tap("Edit your profile");await step(300);console.log("edit",c.e.text());expect(c.e.text()).not.toContain(THANKS)}
 }finally{c.done()}
})
''')
a=(p/'astra.test.ts').read_text()
(p/'long.test.ts').write_text(a[:a.index('test("draft')].replace('await step(4000)','await step(6500)'))
a=(p/'practice.test.ts').read_text()
(p/'touches.test.ts').write_text(a[:a.index('test("control')]+'''
test("combined end with actual empty touches allows fresh tap",async()=>{
 const c=await card();c.f.down();c.f.second();c.get().onTouchEnd({nativeEvent:{touches:[]}});c.clock.advance(1100);await turn();
 c.f.down();c.f.up();await turn();expect(c.door.yes).toHaveBeenCalled();c.end()
})
''')
a=(d/'sizes.test.ts').read_text()
(d/'answers.test.ts').write_text(a[:a.index('it.each')].replace('app=mount(React.createElement(SignedInApp,{api,','function Host(){const [cover,set]=React.useState(null);w.set=set;return React.createElement(SignedInApp,{api,cover,').replace('onSignOut:jest.fn()}));','onSignOut:jest.fn()})}app=mount(React.createElement(Host));').replace('w.accepted=true;if(w.hold)','if(w.lost){if(w.accepted)return jsonResponse({error:"conflict"},409);w.accepted=true;throw new Error("lost")};w.accepted=true;if(w.hold)').replace('if(w.accepted&&++w.reads===2)','if(w.accepted&&++w.reads===1)')+'''
it("cover stays when answer arrives",async()=>{
 const w=await accept({hold:waitFor()});w.set(React.createElement("Text",null,"COVER"));await app.pass();w.hold.go();await app.pass();w.set(null);await app.pass();expect(app.text()).not.toContain("asked:");
});
it("lost and 409",async()=>{const w=await accept({lost:true});await tap("Accept");expect(app.text()).not.toContain("asked:")});
it("failed post read then successful silent disappearance",async()=>{
 const w=await accept({fault:true});expect(app.text()).toContain("asked:");w.gone=true;await w.returned();expect(app.text()).toContain("no longer");
});
''')
(d/'bursts.test.ts').write_text((d/'extra.test.ts').read_text().split('test("662')[0]+(d/'statuscases.ts').read_text())
run('added','last5-astra/(o/remount|s/(history|thanks|long|touches)|answers|bursts).test')
