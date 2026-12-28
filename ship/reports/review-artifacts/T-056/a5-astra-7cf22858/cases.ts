import { readConfig as baseRead } from "astra-base";
import { readConfig as roundOne } from "astra-r1";
it("ASTRA defaults, absent variables and connection arithmetic", () => {
  let checked = 0;
  for (const DEPLOY_ENV of ["test","development","staging","production"]) {
    for (const PORT of ["0","1e3","3000"]) {
      const env = {...DEPLOYED,DEPLOY_ENV,PORT};
      const now = readConfig(env);
      expect(now).toStrictEqual(roundOne(env));
      expect(now).toStrictEqual({...baseRead(env),FILES:"off"});
      checked++;
    }
  }
  const max = 9007199254740991n;
  const limits = {FILES_MAX_TOTAL_MB:String(max),FILES_MAX_EVIDENCE_MB:String(max)};
  for (const FILES of ["on","off"]) {
    const extra = FILES==="on"?3n:0n;
    for (const offset of [-1n,0n,1n,2n,3n,20n]) {
      const foreground = max-25n-extra+offset;
      const settings = {...limits,FILES,DB_FOREGROUND_POOL_SIZE:String(foreground),DB_MAX_CONNECTIONS:String(max)};
      const config = {...read(limits),FILES,DB_FOREGROUND_POOL_SIZE:Number(foreground)};
      const need = foreground+3n+6n+3n+1n+2n+10n+extra;
      const sum = connectionsNeeded(config);
      if (need<=max) expect(BigInt(sum)).toBe(need);
      expect(sum<=Number(max)).toBe(need<=max);
      if(need>max) expect(()=>read(settings)).toThrow(/Pool sizes/);
      else expect(word(settings)).toBe(FILES==="on"?"files_not_built":"starts");
      checked++;
    }
  }
  console.log("ABSENT AND CAPACITY",checked);
});
it("ASTRA exact decimal oracle", () => {
  const invalid = ["","0","00","01","+1","-1","0x1","1_0","1e0","1.0","1.0000000000000001","0.99999999999999999",
    "9007199254740990.999","9007199254740991.01","9".repeat(100000),"0".repeat(99999)+"1","1".repeat(100000)+"\n"];
  for(const c of [" ","\r","\n","\r\n","\t","\v","\f","\0","\u00a0","\u3000","\u2028","\u2029","\u200b","\ufeff","²","Ⅵ","一"]) invalid.push(c+"1","1"+c,"1"+c+"2");
  let nd=0;
  for(let i=128;i<=0x10ffff;i++){
    const ch=String.fromCodePoint(i);
    if (/\p{Decimal_Number}/u.test(ch)) {invalid.push(ch,"1"+ch);nd++}
  }
  const cases=[...invalid.map(t=>[t,undefined]),...["1","2","10","123456789012345","1000000000000000"].map(t=>[t,BigInt(t)])];
  for(let n=9007199254740983n;n<=9007199254741000n;n++)cases.push([String(n),n<=9007199254740991n?n:undefined]);
  for(const name of LIMIT_NAMES) for(const FILES of ["off","on"]) for(const [value,n] of cases){
    let result,err;
    try{result=read({FILES,...LIMITS,[name]:value})}catch(e){err=e}
    const label=name+" "+FILES+" "+JSON.stringify(value.slice(0,26));
    if(n===undefined) {
      if(!err?.issues?.some(i=>i.path[0]===name)) throw Error(label+" missing validation failure");
    } else if(FILES==="on") expect(err?.startupCode,label).toBe("files_not_built");
    else expect(BigInt(result[name]),label).toBe(n);
  }
  console.log("DECIMAL MATRIX",cases.length*4,"non-ASCII decimal code points",nd);
},180000);
