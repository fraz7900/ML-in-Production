// Review load: one busy worker for N seconds.
const end = Date.now() + Number(process.argv[2]) * 1000;
let x = 0;
while (Date.now() < end) for (let i = 0; i < 1e6; i++) x += Math.sqrt(i);
process.exit(x > 0 ? 0 : 1);
