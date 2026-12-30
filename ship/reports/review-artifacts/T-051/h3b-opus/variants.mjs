// Writes two copies of the door's Caddyfile for logs.mjs. Both keep `tls internal` for our one name.
// issuer.Caddyfile: names that are not ours fall to a public-style issuer whose address is a closed port of this computer,
//   so that the port-80 check runs the code that the real settings run. No certificate is ever wanted from it.
// repair.Caddyfile: the same with the proposed repair (fields that name the caller are deleted).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const text = readFileSync(at("../../projects/yaarian/infra/server/front-door/Caddyfile"), "utf8");
const put = (from, to, source) => {
  if (!source.includes(from)) throw new Error(`not found: ${from}`);
  return source.replace(from, () => to);
};
const issuer = put("\tocsp_stapling off\n", "\tocsp_stapling off\n\tacme_ca http://127.0.0.1:9/directory\n", text);
const FILTER = `		exclude http.log http.handlers http.stdlib
		format filter {
			wrap json
			fields {
				remote delete
				remote_addr delete
				uri delete
				user_agent delete
				server_name delete
				identifier delete
				error regexp "identifier: .*" "identifier: -"
			}
		}
`;
writeFileSync(at("./issuer.Caddyfile"), issuer);
writeFileSync(at("./repair.Caddyfile"), put("\t\texclude http.log http.handlers http.stdlib\n", FILTER, issuer));
console.log("written");
