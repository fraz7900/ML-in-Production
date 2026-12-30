import {IncomingMessage, Server} from "node:http";
import {inspect} from "node:util";
const push=IncomingMessage.prototype.push;
IncomingMessage.prototype.push=function(chunk,...rest) {
  if (chunk && this.url==="/v1/accounts") console.log("REVIEW-inspect",inspect(chunk));
  return push.call(this,chunk,...rest);
};
const emit=Server.prototype.emit;
Server.prototype.emit=function(event,...args) {
  const [request,response]=args;
  if(event==="request" && request.url.startsWith("/v1/profiles/")) {
    console.log("REVIEW-malformed");
    response.writeHead(200,{"content-type":"application/json"});
    response.end('{"bio":mkreview}');
    return true;
  }
  return emit.call(this,event,...args);
};
