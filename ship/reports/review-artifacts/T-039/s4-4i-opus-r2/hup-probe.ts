import { appendFileSync } from "node:fs";
let first = 0;
for (const signal of ["SIGHUP", "SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    first ||= performance.now();
    appendFileSync(process.env.HUP_LOG!, `${signal} +${Math.round(performance.now() - first)} ms\n`);
    process.stdout.write("printing to a closed window\n");
    setTimeout(() => { appendFileSync(process.env.HUP_LOG!, "still alive at the end\n"); process.exit(0); }, 2_500);
  });
}
process.stdout.on("error", () => {});
setInterval(() => {}, 1000);
process.stdout.write("WAITING\n");
