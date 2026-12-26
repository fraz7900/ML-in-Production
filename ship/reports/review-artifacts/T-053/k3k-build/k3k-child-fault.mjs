import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

import { editFor, markerFile, mutate } from './k3k-faults.mjs';

const fault = new URL(import.meta.url).searchParams.get('fault');
const [file] = editFor(fault);
const target = new URL(`../projects/yaarian/services/backend/src/staff/${file}.ts`, import.meta.url).href;
const marker = JSON.stringify(markerFile(fault).href);
const proof = JSON.stringify(`K3K_LOADED ${fault}\n`);

registerHooks({
  load(url, context, nextLoad) {
    if (url !== target) return nextLoad(url, context);
    const source = mutate(readFileSync(new URL(url), 'utf8'), fault);
    const loaded = `import { appendFileSync as markK3kFault } from "node:fs";
markK3kFault(new URL(${marker}), ${proof});
`;
    return { format: 'module', shortCircuit: true, source: loaded + stripTypeScriptTypes(source, { mode: 'transform' }) };
  },
});
