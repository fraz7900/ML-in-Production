// From c1a02a2 projects/yaarian/apps/mobile: node /path/to/r3-design.test.cjs
// Executable interpretation of the design only. OFF, ON (nonmutual), BOTH are valid projections.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs')
const doc=fs.readFileSync('docs/client-sync.md','utf8').replace(/\s+/g,' ')
for(const clause of ['greater than `appliedSeq`','the latest unverified event value','an event equal to `confirmed` is dropped','a reply equal to the hint confirms it with no extra read','only when the resource is about to dispatch with nothing in flight and not uncertain']) assert.ok(doc.includes(clause),clause)
const OFF='OFF',ON='ON',BOTH='BOTH'
class Resource {
  seq=0; applied=0; epoch=0; gen=0; writes=[]; queued=false; uncertain=false
  constructor(v){ this.value=v }
  get(v){ this.queued=false; return {seq:++this.seq,epoch:this.epoch,busy:!!this.write,v} }
  read(r){
    if(r.seq<=this.applied||r.busy||r.epoch!==this.epoch)return false
    if(this.hint && r.seq<=this.hint.cut && r.v!==this.hint.v)return false
    this.value=r.v; this.applied=r.seq; this.hint=null; this.uncertain=false; return true
  }
  event(v){
    if(!this.write && this.value===v)return
    this.hint={v,cut:this.seq}; if(!this.write)this.queued=true
  }
  intend(v){this.desired={v,gen:++this.gen}; this.pump()}
  pump(){
    if(this.write||!this.desired)return
    if(!this.uncertain && this.desired.v===this.value){this.desired=null;return}
    this.epoch++; this.write={...this.desired,seq:++this.seq}; this.writes.push(this.desired.v)
  }
  settle(v,ambiguous=false){
    const w=this.write; this.epoch++; this.write=null
    if(ambiguous){this.uncertain=true;this.queued=true;return}
    assert.ok(w.seq>this.applied);this.value=v;this.applied=w.seq
    if(w.gen===this.desired.gen)this.desired=null
    if(this.hint?.v===v)this.hint=null
    else if(this.hint)this.queued=true
    this.pump()
  }
}
test('F12 initial, open and foreground: every reply permutation, independent resource, write overlap',()=>{
  for(const order of ['012','021','102','120','201','210']){
    const r=new Resource(null),other=new Resource(null),b=other.get(ON)
    const reads=[ON,BOTH,OFF].map(v=>r.get(v))
    let max=-1
    for(const i of order){r.read(reads[i]);max=Math.max(max,+i);assert.equal(r.value,reads[max].v)}
    assert.ok(other.read(b))
    const old=r.get(OFF);r.intend(ON);const overlap=r.get(OFF);r.settle(ON)
    assert.ok(!r.read(old)&&!r.read(overlap));assert.equal(r.value,ON)
  }
})
test('F13 consent and explicit null plus repeated same intent and triple flips',()=>{
  for(const [a,b] of [[OFF,ON],[null,'Q1'],[ON,OFF]]){
    for(const series of [[a],[a,a],[b],[a,b],[a,b,a]]){
      const r=new Resource(a);r.intend(b);for(const x of series)r.intend(x)
      assert.deepEqual(r.writes,[b]);r.settle(b)
      assert.deepEqual(r.writes,series.at(-1)===a?[b,a]:[b])
    }
  }
})
test('F14a OQ1, matching event control, disagreeing verification, queued reversal',()=>{
  for(const hint of [ON,BOTH]){
    for(const answer of [ON,BOTH,OFF]){
      const r=new Resource(OFF);r.intend(ON);r.event(hint);assert.equal(r.value,OFF)
      r.settle(ON);assert.equal(r.value,ON);assert.equal(r.queued,hint===BOTH)
      assert.equal(!!r.hint,r.queued)
      if(r.queued){assert.ok(r.read(r.get(answer)));assert.equal(r.value,answer);assert.ok(!r.hint)}
    }
  }
  const r=new Resource(OFF);r.intend(ON);r.event(BOTH);r.intend(OFF);r.settle(ON)
  assert.deepEqual(r.writes,[ON,OFF]);r.settle(OFF);assert.equal(r.value,OFF)
})
test('F14b OQ2 reject reconcile even with a distinguishable stale projection',()=>{
  for(const stale of [OFF,ON]){
    const r=new Resource(OFF);r.intend(ON);r.settle(null,true)
    const a=r.get(stale);r.event(BOTH);assert.equal(r.value,OFF)
    assert.equal(r.read(a),false);assert.ok(r.queued&&r.uncertain);assert.equal(r.value,OFF)
    assert.ok(r.read(r.get(BOTH)));assert.equal(r.value,BOTH);assert.ok(!r.uncertain)
  }
})
test('OQ proposals admit transient event and stale-read mutants',()=>{
  // Observations in the proposed tests at (after event, before verifying response, after verification).
  const oq1=t=>t.before===ON&&t.gets===2&&t.after===BOTH
  const oq2=t=>t.before===OFF&&t.gets===3&&t.after===BOTH
  assert.ok(oq1({event:BOTH,before:ON,gets:2,after:BOTH}))
  assert.ok(oq2({event:BOTH,before:OFF,acceptedStale:true,gets:3,after:BOTH}))
})
test('F14 multiple events: delayed matching echo cannot cancel verification of a conflicting disable',()=>{
  const r=new Resource(OFF);r.intend(ON)
  // Server enables (mutual), then another session disables. Its OFF arrives before delayed enable echo.
  r.event(OFF);r.event(BOTH);r.settle(BOTH)
  assert.ok(r.queued,'latest hint matched the reply: no verification, confirmed BOTH while server OFF')
})
test('F14 another session reverses while the hint GET is in flight',()=>{
  const r=new Resource(OFF);r.event(ON);const read=r.get(ON)
  r.event(OFF) // equals cached OFF, differs from the pending hint
  r.read(read)
  assert.ok(r.value===OFF && r.queued,'pre-disable GET won and no post-disable read remains')
})
