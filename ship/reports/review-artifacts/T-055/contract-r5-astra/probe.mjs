import { Bio, ProfileUpdate, tidyBio } from "../../projects/yaarian/packages/shared/dist/index.js";
import { load } from "./load.mjs";
import { isIP } from "node:net";
const base=await load("43390d9d"), old=await load("18fa131e");
for(const raw of ["forms.gle/test","Forms.Gle/test","Goo.Gl/test","Bit.Do/test","TinyUrl.Com/test","m.me/name","m.Me/name","M.Me/name","m.mE/name","M.ME/name","M.Me/चाय","m.Me/کتاب","M.Me/كتاب","wa.Me/name","t.Me/name","example.भारत/abc","9870000000","9990000000","9870000001","9,000,000,000","9870000000, 1","2600::","::1","2001:db8::1","face:2001:db8::1","fdab::1","ip:2001:db8::1:port","192. 0. 2. 1","۱۹۲۔۰۔۲۔۱","0300°123°4567","0300❘123❘4567","0300✱123✱4567"]){
 const bio=tidyBio(raw);
 console.log(bio,base.bioProblem(bio),old.bioProblem(bio),Bio.safeParse(bio).success,ProfileUpdate.safeParse({languages:["en"],interests:[],bio}).success,isIP(bio),/^m\.me\//i.test(bio)?new URL("https://"+bio).hostname:"");
}
