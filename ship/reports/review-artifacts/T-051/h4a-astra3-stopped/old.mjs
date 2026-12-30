// Run the two round-2 modules verbatim at their original URLs. Their dependencies did not change.
import {registerHooks} from 'node:module';
import {execFileSync} from 'node:child_process';
registerHooks({
  load(url, context, nextLoad) {
    if (/\/scripts\/(try-server-logs|server-logs-search)\.ts$/.test(url)) {
      const file = url.slice(url.lastIndexOf("projects/yaarian/"));
      console.log("round 2", file);
      const source = execFileSync("git",["show","76e8e6b7cec627bd214aa994d75ad42f6b761dbd:"+file],{encoding:"utf8"});
      return {source,format:"module-typescript",shortCircuit:true};
    }
    return nextLoad(url,context);
  }
});
