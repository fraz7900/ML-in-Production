"""Exercise the full 60-second budget without changing the reviewed shell file."""
from pathlib import Path
import subprocess

here=Path(__file__).resolve().parent
helpers=(here/'probes.mts').read_text().split('// Append to the unmodified')[0]
path=here/'deadline.mts'
path.write_text(helpers + """
it("1157 unscaled deadline",async()=>{
  const at=world(B_AFTER_A);
  writeFileSync(join(at.dir,"limit"),"30");
  const docker=join(at.dir,"docker");
  writeFileSync(docker,readFileSync(docker,"utf8").replace("const c = s.container;",`
const c = s.container;
if(step==="readyz" && c.image==="sha256:c"){
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20500);
  if(s.log.filter(x=>x==="readyz").length<3) process.exit(1);
}
`));
  const start=Date.now();
  const result=await at.start(["deploy","c"]).done;
  console.log(Date.now()-start,result,at.tagsNow());
  assert.equal(result.code,1);
});
""")
raise SystemExit(subprocess.run(['node',path],timeout=125).returncode)
