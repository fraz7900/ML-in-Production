import { randomUUID } from "node:crypto";

import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { HttpError } from "@src/http.js";
import { skipDbTests } from "@src/test-db.js";
import { decisionsOn, type Decisions } from "@src/staff/decisions.js";
import { runMenu } from "@src/staff/menu.js";
import { readReport } from "@src/staff/report.js";
import { readFixtures } from "@src/staff/test-read-fixtures.js";

type Input = string | ((prompt: string, clear: () => void) => string | Promise<string>);
const MENU = "q leave";
const CODE_MADE = "A code was made.";
const READER_GONE = "Your account is gone. Nothing could be read. Start the command again.";
const makeCode = ["3", "no", "new", ""];
const count = (page: string, sentence: string) => page.split(sentence).length - 1;

describe.skipIf(skipDbTests)("staff command K3s menu and decision notices", () => {
  const t = readFixtures();
  const colleague = () => decisionsOn(t.pool, "s2");

  async function play(inputs: Input[], { pool = t.pool, account, width = () => 120, act }: {
    pool?: Pool; account?: string; width?: () => number; act?: Partial<Decisions>;
  } = {}) {
    const screens: string[] = [];
    let page = "";
    const clear = () => { page = ""; };
    await runMenu({
      pool, reader: { staff: "s1", ...(account ? { account } : {}) },
      retentionDays: 30, adultsOnly: false, invitationRequired: true,
      act: { ...decisionsOn(pool, "s1"), ...act },
      terminal: {
        width, clear,
        print: (lines) => { page += lines.join("\n") + "\n"; },
        ask: async (prompt) => {
          screens.push(page + prompt);
          const input = inputs.shift();
          if (input === undefined) throw new Error(`Unexpected question: ${prompt}`);
          return typeof input === "string" ? input : input(prompt, clear);
        },
      },
    });
    expect(inputs).toHaveLength(0);
    return screens;
  }


  it.each(["live read","busy read","slow read","no typo","no receipt"])("783 restart after a decision + unknown handle: %s",async (mode)=>{
    const line=randomUUID(), reader=await t.account(line)
    let hit=0, armed=false, since=0
    const pool={connect:async()=>{
      if(armed){
        hit++; armed=false
        if(mode==="busy read")throw new HttpError(503,"internal")
        if(mode==="slow read")return new Promise(()=>{})
      }
      return t.pool.connect()
    }} as Pool
    const pages=await play([...(mode==="no receipt"?[]:makeCode),...(mode==="no typo"?[]:["4","no_such_handle"]),
      async()=>{expect((await colleague().closeAccount(reader.id)).answer).toBe("done");return "1"},
      ()=>{armed=true;since=Date.now();return ""},async()=>{
        console.log("Refresh",mode,"elapsed",Date.now()-since,"hits",hit)
        armed=false;await t.account(line);return ""
      },"q"],{account:reader.id,pool})
    const end=pages.slice(-3)
    console.log(mode,end,await t.lines())
    expect.soft(end.slice(0,2).map(s=>count(s,READER_GONE))).toEqual([1,1])
    expect.soft(end[2]).not.toContain(READER_GONE)
    if(mode!=="no receipt")expect.soft(end.map(s=>count(s,CODE_MADE))).toEqual([1,1,1])
    expect.soft((await t.lines()).filter(l=>l.action==="list")).toHaveLength(mode==="no typo"?0:1)
  })
  it.each(["arrives","both closed","current closed","pair fails","pair fails and sibling closed","reread fails"])("762: %s",async mode=>{
    const a=await t.account(), b=await t.account()
    const current=await t.report(a,b,{text:"First report",created_at:new Date(Date.now()-60000)})
    const other=await t.report(a,b,{text:"Other report",created_at:new Date(Date.now()-30000)})
    const close=async(id:string)=>{
      expect((await readReport(t.pool,{staff:"s2"},id,{confirmed:true})).answer).toBe("shown")
      expect((await colleague().close(id,"no_breach","Checked.")).answer).toBe("closed")
    }
    let n=0,armed=false
    const pool={connect:async()=>{
      if(armed){
        n++
        if(n===1 && mode.startsWith("pair fails"))throw new Error("pair failure")
        if(n===2 && mode==="arrives")await t.report(a,b,{text:"New report"})
        if(n===2 && mode==="reread fails")throw new Error("reread failure")
      }
      return t.pool.connect()
    }} as Pool
    const pages=await play(["1","1",async prompt=>{
      expect(prompt).toContain("m more reports (1)")
      if(mode!=="current closed"&&mode!=="pair fails")await close(other)
      if(mode==="current closed"||mode==="both closed")await close(current)
      armed=true;return "m"
    },...(mode==="reread fails"?[]:["b"]),"b","q"],{pool})
    const opened=(await t.sql("SELECT report_id FROM staff_log WHERE staff='s1' AND action='open_report' ORDER BY n")).map(r=>r.report_id===current?"first":"other")
    console.log(mode,n,opened,pages[3])
    if(mode==="arrives"){
      expect(pages[3]).toContain("m more reports (1)")
      expect(n).toBeGreaterThanOrEqual(2)
      expect(pages[3]).not.toMatch(/No other open report\.[\s\S]*m more reports \(1\)/)
    }else if(mode==="both closed"){
      expect(pages[3]).toContain("No other open report.")
      expect(opened).toEqual(["first"])
    }else if(mode==="reread fails"){
      expect(opened).toEqual(["first"])
      expect(pages[3]).toContain("could not be read")
    }else if(mode==="pair fails and sibling closed"){
      expect(opened).toEqual(["first"])
    }else expect(opened).toEqual(["first","other"])
  })
  it.each(["1","2","3","4","q","too narrow","failed read"])("820 typo then %s",async mode=>{
    let width=100, fail=false
    const pool={connect:async()=>{if(fail){fail=false;throw Error("fail")}return t.pool.connect()}} as Pool
    const p=await t.account()
    const path:Record<string,Input[]>={
      "1":["1","b","q"],"2":["2","b","q"],"3":["3","no", "cancel","q"],"4":["4",(_p,clear)=>{clear();return p.handle},"cancel","q"],q:["q"],
      "too narrow":[()=>{width=12;return "3"},()=>{width=100;return ""},"q"],
      "failed read":[()=>{fail=true;return "1"},"","q"]
    }
    const pages=await play([...makeCode,"4","no_account","4","still_missing","4","",...path[mode]],{pool,width:()=>width})
    const counts=pages.slice(6).map(page=>count(page,CODE_MADE))
    console.log(mode,counts)
    expect(counts.every(n=>n<=1)).toBe(true)
    expect(pages.slice(10).join("")).not.toContain("No account has that handle.")
    expect(counts.slice(0,5)).toEqual([1,1,1,1,1])
    if(mode!=="q")expect(counts[5]).toBe(1)
    if(mode==="3"||mode==="4")expect(counts.slice(-2)).toEqual([1,mode==="3"?1:0])
  })

  it.each(["self","staff","same time","successor during prompt"])("763 %s",async mode=>{
    const line=randomUUID()
    const first=await t.account(line,"closed")
    if(mode==="successor during prompt"){
      const pages=await play(["4",first.handle,async()=>{await t.account(line,"closed");return "code"},"q"])
      expect(pages[3]).toContain("This person has had another account since.")
      expect(await t.sql("SELECT * FROM invitations")).toHaveLength(0)
      return
    }
    const next=await t.account(line,mode==="staff"?"active":"closed")
    if(mode==="self")await t.sql("INSERT INTO account_erasures(account_id,asked_at,due_at) VALUES($1,now(),now()+interval '30 days')",[next.id])
    if(mode==="staff")expect((await colleague().closeAccount(next.id)).answer).toBe("done")
    if(mode==="same time")await t.sql("UPDATE accounts SET closed_at=now()")
    if(line){
      const pages=await play(["4",first.handle,"q"])
      expect(pages[2]).toContain("newest handle instead")
      expect(pages.join("")).not.toContain(next.handle)
      expect((await colleague().invite(first.id,14,{shownAccountId:first.id})).answer).toBe("changed")
    }
    const usable=line?next:first
    const issued=await play(["4",usable.handle,"code","","q"])
    expect(issued[3]).toContain("Invitation code (valid 14 days)")
    expect(await t.sql("SELECT after_account_id FROM invitations")).toEqual([{after_account_id:usable.id}])
  })
  it("767 repeated failures beside an uncertain closing in order",async()=>{
    const a=await t.account()
    let fails=0
    const pool={connect:async()=>{if(fails>0){fails--;throw Error("fail")}return t.pool.connect()}} as Pool
    const pages=await play(["4",a.handle,"close",()=>{fails=2;return "1"},"2","q"],{pool,act:{closeAccount:async()=>({answer:"unsure"})}})
    for(const page of pages.slice(-2)){
      const parts=["It is not known whether it was closed.","Look again in a minute.","No code was made.","Look the handle up again in Somebody lost their phone.","It could not be read. Nothing is shown."]
      expect(parts.map(w=>count(page,w))).toEqual([1,1,1,1,1])
      expect(page).toContain(parts.join(" "))
    }
  })
  it("767 repeated failures on report and list after refused preserve",async()=>{
    await t.report(await t.account(),await t.account())
    let fails=0
    const pool={connect:async()=>{if(fails>0){fails--;throw Error("fail")}return t.pool.connect()}} as Pool
    const pages=await play(["1","1","p","preserve","","","q"],{pool,act:{preserve:async()=>{fails=2;return {answer:"already"}}}})
    for(const page of pages.slice(-3))expect(count(page,"Nothing was done. It could not be read. Nothing is shown.")).toBe(1)
    for(const page of pages.slice(-3))expect(count(page,"It could not be read. Nothing is shown.")).toBe(1)
  })
})


