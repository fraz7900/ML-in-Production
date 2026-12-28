export default {test:{testTimeout:15000,hookTimeout:15000},plugins:[{
 name:"limit-registration",enforce:"pre",transform(code,id) {
  if(!id.endsWith("/auth/replace.ts"))return;
  const at='const accountId = newOpaqueId("acct");';
  if(!code.includes(at))throw Error("registration not found");
  return 'let reviewCount=0;\n'+code.replace(at,`
    reviewCount++;
    if(reviewCount===3)console.log("Third registration (D) receives valid maximal account id");
    if(reviewCount>67)throw Error("Stopped after 64 extra registrations");
    const accountId=reviewCount===3 ? "acct_zzzzzzzzzzzzzzzzzzzzzzzz" : newOpaqueId("acct");
  `);
 }
}]};
