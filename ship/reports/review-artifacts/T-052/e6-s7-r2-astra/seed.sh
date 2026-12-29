cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-brief.md
node -e '
for(let seed=2,found=0;seed<500000 && found<4;seed++){
  let state=seed;const random=below=>{state=(state+0x6d2b79f5)>>>0;let t=Math.imul(state^(state>>>15),state|1);t^=t+Math.imul(t^(t>>>7),t|61);return (((t^(t>>>14))>>>0)/4294967296*below)|0}
  const pick=()=>"BCDFGIJL"[random(8)],a=pick(),b=pick();
  if(!"BDGL".includes(a)||a===b||["BD","DB","BC","CB","CD","DC"].includes(a+b)||random(10)!==0||random(5)>1) continue
  const c=pick();pick();random(1);if(c!==a||random(10)!==6)continue
  pick();pick();random(1);if(random(10)===4&&random(3)===0){console.log(seed,a,b);found++}
}'
cd projects/yaarian/services/backend/src
grep -n 'guard_test\|_guard' test-db* 
cat safety/erase/test-s7-model.ts | sed -n '140,200p'
cat ../vitest.config.ts
