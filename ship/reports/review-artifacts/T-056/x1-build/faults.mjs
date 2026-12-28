import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const backend = 'projects/yaarian/services/backend';
const appPath = `${backend}/src/app.ts`;
const authPath = `${backend}/src/auth/routes.ts`;
const app = readFileSync(appPath, 'utf8');
const auth = readFileSync(authPath, 'utf8');

const edit = (path, source, from, to) => {
  const next = source.replace(from, to);
  if (next === source) throw new Error(`Mutation not applied: ${path}: ${from}`);
  return [path, next];
};
const mutants = [
  ['1 MiB', [edit(appPath, app, '16 * 1024;', '1024 * 1024;')], 'registered body-capable route',
    /POST \/v1\/accounts: expected 1048576 to be 16384/],
  ['8 KiB', [edit(appPath, app, '16 * 1024;', '8 * 1024;')], 'with content-length before EOF',
    /expected 413 to be 200/],
  ['one route only', [
    edit(appPath, app, '    bodyLimit: PUBLIC_BODY_LIMIT_BYTES,\n', ''),
    edit(authPath, auth, 'app.post("/v1/accounts", async', 'app.post("/v1/accounts", { bodyLimit: 16 * 1024 }, async'),
  ], 'registered body-capable route', /(?:POST|PUT|PATCH|DELETE) \/v1\/(?!accounts:)\S+: expected 1048576 to be 16384/],
];
const restore = () => {
  writeFileSync(appPath, app);
  writeFileSync(authPath, auth);
};

for (const [name, edits, test, expected] of mutants) {
  try {
    for (const [path, source] of edits) writeFileSync(path, source);
    const run = spawnSync('../../node_modules/.bin/vitest', ['run', '--no-fsModuleCache', '--maxWorkers=2',
      'src/app-body-limit.test.ts', '-t', test], {
      cwd: backend, encoding: 'utf8',
      env: { ...process.env, DEPLOY_ENV: 'test', YAARIAN_TEST_DATABASE: 'yaarian_t056x1_test',
        DATABASE_URL: 'postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian', REDIS_URL: 'redis://127.0.0.1:6379' },
    });
    const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
    console.log(`\n${name}\n${output}`);
    writeFileSync(`data/t056x1/fault-${name.replaceAll(' ', '-')}.log`, output);
    if (run.status !== 1 || !expected.test(output)) throw new Error(`Expected failure not observed: ${name}`);
  } finally {
    restore();
  }
}
