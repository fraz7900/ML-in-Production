import { ApiError } from "../src/api/errors";
import { LoaderStore } from "../src/hooks/loaderStore";
const flush=()=>new Promise<void>(ok=>setImmediate(ok));
const old=new ApiError("client_too_old",403);
it.each(["success","refusal","other","dispose","reuse"])("overlap %s", async(mode)=>{
  let reject!:(e:unknown)=>void;
  const first=new Promise<string>((_,no)=>{reject=no});
  const read=jest.fn<Promise<string>, []>().mockRejectedValueOnce(old).mockReturnValueOnce(first).mockResolvedValue("ok");
  const store=new LoaderStore(read);
  store.reload();
  await flush();
  store.set("live");
  store.reload();
  if(mode==="success") store.reload();
  if(mode==="dispose"||mode==="reuse") {
    store.dispose();
    if(mode==="reuse") {
      read.mockRejectedValueOnce(old);
      store.reload();
    }
  }
  if(mode==="other"||mode==="refusal") {
    read.mockRejectedValueOnce(new Error("no"));
    store.reload({silent:true});
  }
  await flush();
  reject(mode==="refusal"||mode==="dispose"?old:new Error("no"));
  await flush();
  const before=read.mock.calls.length;
  store.reloadRefused();
  await flush();
  expect(read.mock.calls.length-before).toBe(["refusal","reuse"].includes(mode)?1:0);
});
