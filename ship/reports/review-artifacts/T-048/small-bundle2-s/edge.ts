test("Edge later message ID notice nested in a direct start",()=>{
 const {box,a}=fixture();
 let closed=false;
 const off=box.subscribe(()=>{if(box.messageReported(a.report.messageId)){off(); closed=true; box.close();}});
 const since=box.started(a);
 box.settled(since);box.keep(a,"One",since);
 console.log("direct attempt",closed,since,Object.keys(held(box)));
 expect(closed).toBe(true);empty(box);
 expect(since).toBe(0);
});
test.each(["reject","resolve"])("Edge retry releases lock after close and %s",async how=>{
 const {box,a,api,keep}=fixture();keep(a);box.hold();
 const gate=deferred<void>();
 api.report.mockImplementationOnce(()=>gate.promise);
 const retry=box.retry(FRIEND);
 box.close();
 expect(box.getReportOnWay()).toBe(true);
 expect(box.reportUnderWay(true)).toBe(false);
 if(how==="reject")gate.reject(Error("test"));else gate.resolve();
 await retry;
 expect(box.getReportOnWay()).toBe(false);empty(box);
});
