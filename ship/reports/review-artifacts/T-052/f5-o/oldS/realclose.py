from pathlib import Path
p=Path("q/real.test.ts").read_text().split('test.each')[0]
Path("q/empty.test.ts").write_text(p+r"""
test.each(["chat","profile"])("empty practice Close after another %s form typed the same words",async context=>{
 const outbox = new SafetyOutbox({block:jest.fn(),report:jest.fn()},new EventBus());const api={block:jest.fn(),report:jest.fn()};
 const card=mount(React.createElement(PracticeReport,{reporting:{api,outbox,blockPeer:async()=>"ok",open:null,set:jest.fn()},reported:{requestId:"r1",accountId:FRIEND,name:"calm_fox"},covered:()=>false}));
 await turn();card.tap("Report");await turn();input(card).onChangeText("same");await turn();expect(input(card).value).toBe("same");
 input(card).onChangeText("");await turn();expect(input(card).value).toBe("");
 card.tap("Report");await turn();expect(card.hosts().some(h=>typeof h.props.onChangeText==="function")).toBe(false);
 const other=mount(React.createElement(SafetyPanel,{api,outbox,openOnly:true,onBlocked:jest.fn(),target:{accountId:FRIEND,context,...(context==="chat"?{messageId:"m1"}:{})}}));
 try {
 await turn();input(other).onChangeText("same");await turn();expect(input(other).value).toBe("same");
 card.tap("Close");await turn();console.log("other draft and fallback",context,[input(other).value,outbox.draft(FRIEND)]);
 expect([input(other).value,outbox.draft(FRIEND)]).toEqual(["same","same"]);
 }finally{other.render(null);card.render(null)}
});
""")
