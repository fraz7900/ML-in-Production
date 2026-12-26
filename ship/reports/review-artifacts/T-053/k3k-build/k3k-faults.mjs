import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { FAULTS as opus } from '/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/k3stack-o/own/faults.mjs';
import astra from '/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/k3stack-s/faults.mjs';

const root = fileURLToPath(new URL('../projects/yaarian/services/backend/', import.meta.url)).replace(/\/$/, '');
const repro = 'src/staff/k3k-repro.test.ts';
const resume = 'src/staff/k3k-resume.test.ts';
const terminal = 'src/staff/k3k-terminal.test.ts';
const resize = 'src/staff/k3k-resize.test.ts';
const make = (file, before, after, pick = 0) => [file, before, after, pick];
const amendments = {
  'idle-not-set-plain-code': make('menu', 'async function inviteCode(state: MenuState): Promise<string> {\n  const { session } = state;\n  session.onDecision?.("idle");',
    'async function inviteCode(state: MenuState): Promise<string> {\n  const { session } = state;'),
  'idle-not-set-lost-phone': make('menu', 'async function lostPhone(state: MenuState): Promise<string> {\n  const { session } = state;\n  session.onDecision?.("idle");',
    'async function lostPhone(state: MenuState): Promise<string> {\n  const { session } = state;'),
  'plain-code-untracked': make('menu', 'await track(session, "done", () => session.act.invite("nobody", INVITE_DAYS, { stillHere: stillHere(session) }));',
    'await session.act.invite("nobody", INVITE_DAYS, { stillHere: stillHere(session) });'),
  'linked-code-untracked': make('menu', 'await track(session, "done", () => session.act.invite(accountId, INVITE_DAYS, {\n    shownAccountId: accountId, stillHere: stillHere(session),\n  }));',
    'await session.act.invite(accountId, INVITE_DAYS, { shownAccountId: accountId, stillHere: stillHere(session) });'),
  'refused-state-unsaid': make('menu', '    session.onDecision?.(result.answer === "left" ? "closed_no_code"\n      : result.answer === "changed" || result.answer === "not_found" ? "closed_code_lookup" : "closed_code_unavailable");\n', ''),
  'interrupted-state-unsaid': make('menu', '    if (afterClose) session.onDecision?.("closed_no_code");\n', ''),
  'who-closed-always-person': make('menu', '${person.closedByStaff ? " (by us)" : person.deletedByPerson ? " (by the person)" : ""}', ' (by the person)'),
  'who-closed-never-said': make('menu', '${person.closedByStaff ? " (by us)" : person.deletedByPerson ? " (by the person)" : ""}', ''),
  'sticky-kept-at-idle': make('menu', '        if (s === "running") state.sticky = "";\n', ''),
  'sticky-not-set-by-lift': make('menu', 'if (!remember(state, notice.join(" "))) notice = [];', ''),
  'sticky-only-for-done': make('menu', 'state.lastState === "done" || state.lastState === "not_known" || state.lastState.startsWith("closed_")',
    'state.lastState === "done" || state.lastState.startsWith("closed_")'),
  falseOwner: make('menu', 'person.deletedByPerson ? " (by the person)"', 'false ? " (by the person)"'),
  noPlainTrack: make('menu', 'await track(session, "done", () => session.act.invite("nobody", INVITE_DAYS, { stillHere: stillHere(session) }));',
    'await session.act.invite("nobody", INVITE_DAYS, { stillHere: stillHere(session) });'),
  '714-stale-binding': make('codes', '        if (shownAccountId !== undefined && target !== shownAccountId) return { answer: "changed" };\n', ''),
  '330-contradictory-result': make('decisions', 'The person no longer has an account.${hint}', 'The person no longer has an account. Nothing was done.${hint}'),
  '694-unrelated-report': make('menu', 'if (decisionOnThisReport) {', 'if (state.lastState === "done" || state.lastState === "not_known") {'),
  'after-close-hint': make('menu', ' ? " Look up the same handle in Somebody lost their phone and type code." : "";', ' ? "" : "";'),
  'main-code-unknown-unknown': make('main', '  closed_code_unknown: "The old account is closed. It is not known whether a code was made; nobody can see it. "\n    + "Make a new one from Somebody lost their phone.",\n', ''),
  '711-no-last-check': make('codes', '      if (stillHere?.() === false) throw new InvitationAbandoned();\n', ''),
  '692-shows-after-commit': make('menu', '  if (session.isInterrupted?.()) {\n    session.onDecision?.(unseen);\n    return "";\n  }\n', ''),
  '712-size-not-refreshed': make('terminal', '    process.emit("SIGWINCH");\n', ''),
  '712-width-not-compared': make('terminal', 'if (waiting && width() !== questionWidth)', 'if (waiting && questionWidth === 0)'),
  '465-word-still-taken': make('terminal', '        if (questionWidth === 0 && confirmedWord) reject(new QuestionResized());\n        else resolve(questionWidth === 0 ? "" : answer.trim());', '        resolve(answer.trim());'),
  '465-reason-takes-default': make('decisions', 'terminal.ask("Reason: (Enter: 1) ", true)', 'terminal.ask("Reason: (Enter: 1) ")'),
};

const focus = {
  'who-closed-always-person': [repro, '690: names a staff closing'],
  'who-closed-never-said': [repro, '690: names a staff closing'],
  'idle-not-set-plain-code': [repro, 'tracks the full sequence for a plain'],
  'idle-not-set-lost-phone': [repro, 'tracks the full sequence for a linked'],
  'plain-code-untracked': [repro, 'tracks the full sequence for a plain'],
  'linked-code-untracked': [repro, 'tracks the full sequence for a linked'],
  'closing-untracked': [repro, 'tracks the full sequence for a close'],
  'running-untracked': [repro, 'tracks the full sequence for a plain'],
  'refused-state-unsaid': [repro, 'tracks the closing even when the code was refused'],
  'interrupted-state-unsaid': [repro, 'leaving during a confirmed closing'],
  'newer-suspended-is-living': [repro, 'which newer account is barred'],
  'closed-handle-raw': [repro, 'shows a framed handle and both dates'],
  'closed-no-age': [repro, 'shows a framed handle and both dates'],
  'barred-between-unsaid': [repro, 'bar during confirmation prevents'],
  'idle-not-set-bar': [repro, 'starts suspend confirmation'],
  'idle-not-set-close': [repro, 'starts close confirmation'],
  'idle-not-set-lift': [repro, 'starts lift confirmation'],
  'idle-not-set-preserve': [repro, 'starts preserve confirmation'],
  'idle-not-set-empty': [repro, 'starts empty confirmation'],
  'throw-is-not-tracked': [repro, 'with a thrown result'],
  'sticky-kept-at-idle': [repro, 'starting another write clears'],
  'sticky-not-in-main-menu': [repro, '691/710'],
  'sticky-not-in-list': [repro, '691/710'],
  'sticky-stays-in-list': [repro, '691/710'],
  'sticky-not-in-bars': [repro, 'successful in-force read'],
  'sticky-stays-in-bars': [repro, 'successful in-force read'],
  'sticky-not-set-by-lift': [repro, 'an uncertain lift remains visible'],
  'sticky-only-for-done': [repro, 'an uncertain lift remains visible'],
  'sticky-stays-on-report': [repro, 'a result shown by a successful report reread'],
  'preserve-closed-not-compared': [repro, 'preserving rechecks the closed flag'],
  'preserved-closed-not-compared': [repro, 'stale preserved-report check'],
  'preserve-without-flags': [repro, 'preserving rechecks the closed flag'],
  'fg-draws-narrow': [resume, 'cached text in a narrow terminal'],
  'fg-shows-cleared-lines': [resume, 'a cleared line'],
  'empty-any-shown-text': [repro, 'checks the bio again'],
  'empty-offers-deleted': [repro, 'barred person.s deletion is named'],
  'in-force-total-of-rows': [repro, 'keeps a nonzero total'],
  barred: [repro, 'which newer account is barred'],
  falseOwner: [repro, 'distinguishes a person.s own deletion'],
  noPlainTrack: [repro, 'tracks the full sequence for a plain'],
  noRecheck: [repro, 'checks the bio again'],
  unmarked: [repro, 'frames the account handle'],
  wrongTotal: [repro, 'keeps a nonzero total'],
  noClosed: [repro, 'does not ask to preserve'],
  '714-stale-binding': [repro, '714: refuses a linked code'],
  '330-contradictory-result': [repro, '330: an acknowledged'],
  '694-unrelated-report': [repro, '694: gives the reason'],
  'after-close-hint': [repro, '695: explains how'],
  'newer-status-any': [repro, 'successor that is already closed'],
  'found-oldest': [repro, 'a living account with a reused handle'],
  'own-line-lift': [repro, 'a own in-force line'],
  'narrow-bars-lift': [repro, 'a narrow in-force line'],
  'state-reason-unsaid': [repro, 'explains the current suspension'],
  'state-end-unsaid': [repro, 'explains the current suspension'],
  'live-pair-closed-too': [repro, 're-reads the report pair after m.*closed sibling'],
  'live-pair-of-one-account': [repro, 're-reads the report pair after m.*earlier account'],
  'main-invitation-not-given': [terminal, 'staff command final screen.*gate off'],
  'main-line-when-left-only': [terminal, 'staff command final screen.*normal exit'],
  'main-code-unknown-unknown': [terminal, 'staff command final screen.*uncertain linked code'],
  '711-no-last-check': [terminal, 'plain code, Ctrl-C'],
  '692-shows-after-commit': [terminal, '692: a linked code committed'],
  '712-size-not-refreshed': [resize, '712: resumes'],
  '712-width-not-compared': [resize, '712: resumes'],
  '465-word-still-taken': [resize, '712: resumes'],
  '465-reason-takes-default': [resize, 'reason choice: resumes'],
};

export function editFor(fault) {
  if (amendments[fault]) return amendments[fault];
  if (opus[fault]) {
    const [[file, before, after]] = opus[fault].edits;
    return make(file.replace(/^staff\//, '').replace(/\.ts$/, ''), before, after);
  }
  const [file, before, after, , pick] = astra[fault];
  return make(file, before, after, pick);
}

export function mutate(code, name) {
  const [, before, after, pick] = editFor(name);
  const pieces = code.split(before);
  if (pieces.length < pick + 2) throw new Error(`Mutation no longer matches: ${name}`);
  return pieces.slice(0, pick + 1).join(before) + after + pieces.slice(pick + 1).join(before);
}

const fault = process.env.K3K_FAULT;
const inChild = (name) => [terminal, resize].includes(focus[name]?.[0]);
export const markerFile = (name) => new URL(`k3k-fault-logs/${name}.loaded`, import.meta.url);
export default {
  root,
  cacheDir: fileURLToPath(new URL('k3k-fault-logs/cache', import.meta.url)),
  test: { fsModuleCache: false, maxWorkers: 1, fileParallelism: false },
  plugins: [{
    name: 'staff-fault', enforce: 'pre',
    transform(code, id) {
      if (!fault) return;
      if (inChild(fault)) {
        if (!id.endsWith(`/${focus[fault][0]}`)) return;
        const loader = new URL(`k3k-child-fault.mjs?fault=${fault}`, import.meta.url).href;
        return { code: code.replaceAll('node --import tsx src/staff/main.ts', `node --import tsx --import ${loader} src/staff/main.ts`), map: null };
      }
      const [file] = editFor(fault);
      if (id !== `${root}/src/staff/${file}.ts`) return;
      return { code: `console.error(${JSON.stringify(`K3K_LOADED ${fault}`)});\n${mutate(code, fault)}`, map: null };
    },
  }],
};

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (!['yaarian_k3k_test', 'yaarian_k3k_b_test'].includes(process.env.YAARIAN_TEST_DATABASE)) throw new Error('Use the K3k test database');
  const logDir = new URL('k3k-fault-logs/', import.meta.url);
  mkdirSync(logDir, { recursive: true });
  const results = [];
  for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(focus)) {
    const [test, pattern] = focus[name];
    if (inChild(name)) writeFileSync(markerFile(name), '');
    const run = spawnSync('../../node_modules/.bin/vitest', ['run', '--configLoader', 'native', '--config', fileURLToPath(import.meta.url),
      '--reporter=verbose', test, '-t', pattern], { cwd: root, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, K3K_FAULT: name, NO_COLOR: '1' } });
    const log = `${run.stdout ?? ''}${run.stderr ?? ''}${run.error ?? ''}`;
    writeFileSync(new URL(`${name}.log`, logDir), log);
    const loaded = log.includes(`K3K_LOADED ${name}`)
      || (existsSync(markerFile(name)) && readFileSync(markerFile(name), 'utf8').includes(`K3K_LOADED ${name}`));
    const failure = log.match(/(?:^|\n) FAIL +([^\n]+)/)?.[1];
    const verdict = loaded && failure && log.includes('AssertionError') ? 'red' : loaded && run.status === 0 ? 'green' : 'not run';
    const row = `${name}\t${verdict}\t${failure ?? pattern}\n`;
    results.push(row);
    process.stdout.write(row);
  }
  const table = new URL('results.tsv', logDir);
  if (process.argv.length === 2) {
    writeFileSync(table, results.join(''));
  } else if (existsSync(table)) {
    const rerun = new Map(results.map((row) => [row.split('\t')[0], row.trimEnd()]));
    const previous = readFileSync(table, 'utf8').trimEnd().split('\n');
    writeFileSync(table, previous.map((row) => rerun.get(row.split('\t')[0]) ?? row).join('\n') + '\n');
  }
}
