// setupFile: prints the two timed parts of the case, read off its own process.cpuUsage() calls. Matchers are untouched.
import { afterAll } from "../../../projects/yaarian/node_modules/vitest/dist/index.js";

const real = process.cpuUsage.bind(process);
const used = [];
process.cpuUsage = (previous) => {
  const value = real(previous);
  if (previous) used.push((value.user + value.system) / 1000);
  return value;
};
afterAll(() => {
  const [, tenShort, long] = used; // the first is the run that is not measured
  process.stdout.write(`PARTS ${tenShort?.toFixed(0)} ${long?.toFixed(0)} RATIO ${((10 * long) / tenShort).toFixed(1)}\n`);
});
