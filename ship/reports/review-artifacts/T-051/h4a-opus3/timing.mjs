// Run with node --import tsx --import ../../data/h4a-review2/timing.mjs ...
// Delay two real Docker commands, one real observer reply and drop a single health probe.
// Neither the database nor a message response is changed.
import cp from 'node:child_process';
import http from 'node:http';
import {syncBuiltinESMExports} from 'node:module';
const spawn = cp.spawn, request = http.request;
let held=0,port,drop=false;
http.request=(opts,callback)=>{
  port=opts.port;
  const track=opts.method==="POST" && opts.path.endsWith("/messages") && [2,4].includes(held);
  const nth=held;
  const start=Date.now();
  const req=request(opts,res=>{
    if(track) res.on('end',()=>console.log("PROBE response",nth,res.statusCode,"after ms",Date.now()-start));
    callback?.(res);
  });
  if(drop && opts.path==='/health'){
    drop=false;
    console.log('PROBE lost one /health reply');
    req.destroy();
  }
  return req;
};
cp.spawn=(bin,args,opts)=>{
  const compose=bin==='docker' && args[0]==='compose';
  const stop=compose && args.includes('stop') && args.at(-1)==='backend';
  const kill=bin==='docker' && args[0]==='kill' && held===2;
  if(stop || kill){
    drop=stop;
    console.log('PROBE delaying Docker',stop?'stop':'kill');
    const child=spawn(process.execPath,['../../data/h4a-review3/delay.mjs',stop?'stop':'kill',String(port),...args],opts);
    child.stdout.on('data',chunk=>{
      if(String(chunk).startsWith('PROBE'))console.log(String(chunk).trim());
    });
    return child;
  }
  const child=spawn(bin,args,opts);
  if(compose && args.includes('exec') && args.at(-1).startsWith('psql')){
    const end=child.stdin.end.bind(child.stdin);
    child.stdin.end=(sql,...rest)=>{
      // Round 3: the first hold is a trigger now; it counts too, so that the numbers stay the same.
      if(sql?.includes('LOCK TABLE messages')||sql?.includes('CREATE TRIGGER hold'))held++;
      if(held===2 && sql?.includes('SELECT pid FROM pg_stat_activity')){
        const emit=child.emit;
        let data='';
        child.stdout.on('data',chunk=>{data+=chunk});
        child.emit=function(event,...values){
          if(event==='close' && /^\d+$/.test(data.trim())){
            console.log('PROBE delayed observed waiter 10 seconds');
            setTimeout(()=>emit.call(this,event,...values),10000);
            return true;
          }
          return emit.call(this,event,...values);
        };
      }
      return end(sql,...rest);
    };
  }
  return child;
};
syncBuiltinESMExports();
