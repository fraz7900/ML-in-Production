const mode=process.env.REVIEW;
export default {
  test:{testTimeout:15000,hookTimeout:15000},
  plugins:[{name:"verify-wait",enforce:"pre",transform(code,id){
    const path=id.split("/services/backend/src/")[1];
    let a,b;
    if(mode==="create25" && path==="t1-ended-pair.test.ts"){
      a='it.each(routes)("%s waits for an open pair';
      b='it.each(Array(25).fill("call create"))("%s waits for an open pair';
    }else if(mode==="slow404" && path==="calls/routes.ts"){
      a="      await decideRing(db, services, friendshipId, me);";
      b=`      const peek = await one(db,"SELECT account_a,account_b FROM friendships WHERE id=$1 AND removed_at IS NOT NULL",[friendshipId]);
      if(peek) await lockPairKeys(db,[peek.account_a,peek.account_b],"shared");
      await decideRing(db, services, friendshipId, me);`;
    }else if(mode==="v3early" && path==="consent/v3.ts"){
      a="  const { scope } = await openPairRequest(db, services, id, me, false, arrival.arrivedAt);";
      b=`  const { scope } = await openPairRequest(db, services, id, me, false, arrival.arrivedAt).catch(e=>{
        if(e.status===404) return consentRow(undefined);
        throw e;
      });`;
    }else return;
    if(code.split(a).length!==2) throw Error("wrong targets "+path);
    return {code:"console.log('LOADED "+mode+" "+path+"');\n"+code.replace(a,b),map:null};
  }}]
};
