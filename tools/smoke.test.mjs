#!/usr/bin/env node
/**
 * Smoke tests: no network, no dependencies, no writes outside a temp dir.
 *   node --test tools/smoke.test.mjs
 *
 * Covers the two places a bug is expensive: the session-log accounting
 * (double counting inflates every number) and the Bash filter hook
 * (a bad rewrite changes what actually runs).
 *
 * It exercises the shipped copies under scripts/ and hooks/, and the installer
 * CLI under tokenmiser/bin/. The tokenmiser/ copies are covered only because
 * CI diffs them against the shipped ones.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tokenmiser-test-'));
const fakeHome = path.join(tmp, 'claude');
const projectDir = path.join(fakeHome, 'projects', '-fake-project');
fs.mkdirSync(projectDir, { recursive: true });

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`ok   ${name}`); }
  catch (err) { failures.push(name); console.log(`FAIL ${name}\n     ${err.message.split('\n')[0]}`); }
}
const run = (cmd, args, env = {}) =>
  spawnSync(cmd, args, { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: fakeHome, ...env } });

// ------------------------------------------------------------- fixture session

const usage = (over = {}) => ({
  input_tokens: 100, cache_read_input_tokens: 9000, cache_creation_input_tokens: 500,
  output_tokens: 200, output_tokens_details: { thinking_tokens: 50 }, ...over,
});
const lines = [
  { type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'hello' } },
  // same requestId three times: Claude Code writes one line per content block
  { type: 'assistant', requestId: 'req_1', timestamp: '2026-01-01T00:00:01Z', message: { id: 'm1', model: 'claude-test-1', usage: usage(), content: [{ type: 'tool_use', name: 'Bash' }] } },
  { type: 'assistant', requestId: 'req_1', timestamp: '2026-01-01T00:00:02Z', message: { id: 'm1', model: 'claude-test-1', usage: usage() } },
  { type: 'assistant', requestId: 'req_1', timestamp: '2026-01-01T00:00:03Z', message: { id: 'm1', model: 'claude-test-1', usage: usage() } },
  { type: 'assistant', requestId: 'req_2', timestamp: '2026-01-01T00:00:04Z', message: { id: 'm2', model: 'claude-test-1', usage: usage() } },
  // a subagent turn
  { type: 'assistant', requestId: 'req_3', isSidechain: true, timestamp: '2026-01-01T00:00:05Z', message: { id: 'm3', model: 'claude-test-2', usage: usage() } },
  'not json at all',
  '',
];
fs.writeFileSync(
  path.join(projectDir, 'aaaaaaaa-1111-2222-3333-444444444444.jsonl'),
  lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n'),
);

const bench = (...args) => run(process.execPath, [path.join(ROOT, 'scripts', 'miser-bench.mjs'), ...args]);
const json = (...args) => {
  const r = bench(...args, '--json');
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout);
};

test('report deduplicates repeated usage records', () => {
  const [row] = json('report');
  assert.equal(row.turns, 3, 'three distinct requestIds');
  assert.equal(row.dupSkipped, 2, 'two duplicate lines skipped');
});

test('report sums tokens once per request', () => {
  const [row] = json('report');
  assert.equal(row.input, 300);
  assert.equal(row.cacheRead, 27000);
  assert.equal(row.output, 600);
  assert.equal(row.thinking, 150);
});

test('--main-only excludes subagent turns', () => {
  const [row] = json('report', '--main-only');
  assert.equal(row.turns, 2);
  assert.equal(row.sidechainTurns, 1);
});

test('malformed lines do not crash the scan', () => {
  const [row] = json('report');
  assert.equal(row.userMsgs, 1);
});

test('session latest resolves and reports tools', () => {
  const s = json('session', 'latest');
  assert.equal(s.tools.Bash, 1);
  assert.equal(s.models['claude-test-1'], 2);
});

test('compare emits a delta for every metric', () => {
  const c = json('compare', 'aaaaaaaa', 'aaaaaaaa');
  assert.equal(c.delta.total.pct, 0);
  assert.equal(c.delta.effInput.a, c.delta.effInput.b);
});

test('--since rejects a malformed window', () => {
  const r = bench('report', '--since', 'yesterday');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--since expects/);
});

test('unknown command exits non-zero', () => {
  assert.equal(bench('nonsense').status, 2);
});

test('rates: no prices means no $ column, not a crash', () => {
  const emptyRates = path.join(tmp, 'empty-rates.json');
  fs.writeFileSync(emptyRates, '{}');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'miser-bench.mjs'), 'report'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, CLAUDE_CONFIG_DIR: fakeHome, TOKENMISER_RATES: emptyRates },
  });
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /\$NaN/);
  assert.doesNotMatch(r.stdout, /\$\d/);
  assert.match(r.stdout, /no prices in/);
});

// ------------------------------------------------------------------ --codex

test('--codex credits each snapshot delta to the model in effect', () => {
  const ch = path.join(tmp, 'codex');
  const dir = path.join(ch, 'sessions', '2026', '02', '01');
  fs.mkdirSync(dir, { recursive: true });
  // Shape from openai/codex: a `type`-tagged rollout line whose event_msg
  // payload is a token_count EventMsg with a cumulative total_token_usage.
  const tc = (input, cached, out, reasoning) => ({
    timestamp: '2026-02-01T00:00:00.000Z', type: 'event_msg',
    payload: { event: { type: 'token_count', info: {
      total_token_usage: { input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 10, output_tokens: out, reasoning_output_tokens: reasoning, total_tokens: input + out },
      last_token_usage: { input_tokens: 1, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 1, reasoning_output_tokens: 0, total_tokens: 2 },
      model_context_window: 200000,
    }, rate_limits: null } },
  });
  fs.writeFileSync(path.join(dir, 'rollout-abc.jsonl'), [
    JSON.stringify({ timestamp: '2026-02-01T00:00:00.000Z', type: 'session_meta', payload: { model: 'gpt-test' } }),
    JSON.stringify(tc(100, 40, 10, 4)),
    // Re-emitted with no new usage: codex emits token_count unconditionally,
    // so this must not count as a turn.
    JSON.stringify(tc(100, 40, 10, 4)),
    JSON.stringify(tc(500, 200, 50, 20)),   // cumulative: the delta is credited
    'not json',
  ].join('\n'));

  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'miser-bench.mjs'), 'report', '--codex', '--json'],
    { encoding: 'utf8', env: { ...process.env, CODEX_HOME: ch } });
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  const [row] = JSON.parse(r.stdout);
  assert.equal(row.turns, 2, 'a re-emitted snapshot that added nothing is not a turn');
  // input_tokens includes cached and cache-write shares, so input is 500 - 200 - 10.
  assert.equal(row.input, 290, 'summing the cumulative snapshots would give 400');
  assert.equal(row.cacheRead, 200);
  assert.equal(row.output, 50);
  assert.equal(row.thinking, 20);
  assert.deepEqual(Object.keys(row.perModel), ['gpt-test']);

  // A mid-session model switch must split the spend, not hand the whole
  // session total to whichever model happened to run last.
  fs.writeFileSync(path.join(dir, 'rollout-two.jsonl'), [
    JSON.stringify({ timestamp: '2026-02-01T00:00:00.000Z', type: 'session_meta', payload: { model: 'model-a' } }),
    JSON.stringify(tc(100, 0, 10, 0)),
    JSON.stringify({ timestamp: '2026-02-01T00:00:01.000Z', type: 'turn_context', payload: { model: 'model-b' } }),
    JSON.stringify(tc(300, 0, 30, 0)),
  ].join('\n'));
  const two = JSON.parse(spawnSync(process.execPath,
    [path.join(ROOT, 'scripts', 'miser-bench.mjs'), 'report', '--codex', '--json'],
    { encoding: 'utf8', env: { ...process.env, CODEX_HOME: ch } }).stdout)
    .find((r) => r.id === 'rollout-two');
  assert.equal(two.perModel['model-a'].input, 90, 'model-a keeps what it spent');
  assert.equal(two.perModel['model-b'].input, 200, 'model-b gets only the delta after the switch');
  assert.equal(two.input, 290);

  const empty = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'miser-bench.mjs'), 'report', '--codex'],
    { encoding: 'utf8', env: { ...process.env, CODEX_HOME: path.join(tmp, 'no-codex') } });
  assert.equal(empty.status, 0);
  assert.match(empty.stdout, /no sessions matched/, 'a missing CODEX_HOME must not crash');
});

// --------------------------------------------------------------- --by-agent

test('--by-agent totals sidechain turns per agent name', () => {
  const dir = path.join(fakeHome, 'projects', '-by-agent');
  fs.mkdirSync(dir, { recursive: true });
  const u = (i, o) => ({ input_tokens: i, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: o, output_tokens_details: { thinking_tokens: 0 } });
  const side = (req, agent, i, o, extra = {}) => ({
    type: 'assistant', requestId: req, isSidechain: true, timestamp: '2026-02-01T00:00:00Z',
    attributionAgent: agent, message: { id: req, model: 'claude-test-1', usage: u(i, o) }, ...extra,
  });
  const rows = [
    { type: 'user', timestamp: '2026-02-01T00:00:00Z', message: { content: 'go' } },
    { type: 'assistant', requestId: 'main1', timestamp: '2026-02-01T00:00:01Z', message: { id: 'main1', model: 'claude-test-1', usage: u(10, 1) } },
    side('p1', 'plan-agent', 100, 10),
    side('p2', 'plan-agent', 200, 20),
    side('t1', 'test-agent', 50, 5),
    // the same requestId twice: must be deduplicated here as everywhere else
    side('t1', 'test-agent', 50, 5),
    // no attributionAgent: falls back to the spawn id, never silently merged
    { type: 'assistant', requestId: 'x1', isSidechain: true, agentId: 'abcdef1234567', timestamp: '2026-02-01T00:00:02Z', message: { id: 'x1', model: 'claude-test-1', usage: u(7, 3) } },
  ];
  fs.writeFileSync(path.join(dir, 'bbbbbbbb-1111-2222-3333-444444444444.jsonl'),
    rows.map((l) => JSON.stringify(l)).join('\n'));

  const [row] = json('report', '--project', '-by-agent');
  assert.deepEqual(Object.keys(row.byAgent).sort(), ['plan-agent', 'test-agent', 'unnamed:abcdef1234567']);
  assert.equal(row.byAgent['plan-agent'].turns, 2);
  assert.equal(row.byAgent['plan-agent'].input, 300);
  assert.equal(row.byAgent['plan-agent'].output, 30);
  assert.equal(row.byAgent['test-agent'].turns, 1, 'the duplicate requestId must not be counted twice');
  assert.equal(row.byAgent['test-agent'].input, 50);
  assert.equal(row.byAgent['unnamed:abcdef1234567'].input, 7);
  // The main-session turn has no agent, so it is in neither bucket.
  const agentInput = Object.values(row.byAgent).reduce((s, g) => s + g.input, 0);
  assert.equal(agentInput, 357);
  assert.equal(row.input, 367, 'the total still includes the main turn');

  const txt = bench('report', '--project', '-by-agent', '--by-agent');
  assert.equal(txt.status, 0, txt.stderr);
  assert.match(txt.stdout, /plan-agent/);
  assert.match(txt.stdout, /no agent name in the log/, 'the unnamed share must be disclosed');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ------------------------------------------------------------ baseline diff

test('baseline diff counts only what each session added since A', () => {
  const state = path.join(fakeHome, 'tokenmiser');
  fs.mkdirSync(state, { recursive: true });
  // One session open in both snapshots, one new in B. Baseline rows are running
  // totals, so B's shared row already contains A's tokens.
  const row = (id, over) => ({
    project: '-p', id, turns: 10, input: 1000, cacheRead: 0, cacheWrite: 0,
    output: 100, thinking: 0, toolCalls: 0, tools: {}, models: {},
    perModel: { 'claude-test-1': { input: 1000, cacheRead: 0, cacheWrite: 0, output: 100 } },
    userMsgs: 0, sidechainTurns: 0, sidechainTotal: 0, toolResultTokens: 0, dupSkipped: 0,
    ...over,
  });
  const write = (lbl, rows) =>
    fs.writeFileSync(path.join(state, `baseline-${lbl}.json`), JSON.stringify({ version: 2, at: 0, label: lbl, rows }));
  write('a', [row('shared')]);
  write('b', [
    // shared grew by 10 turns / 1000 input / 100 output
    row('shared', { turns: 20, input: 2000, output: 200, perModel: { 'claude-test-1': { input: 2000, cacheRead: 0, cacheWrite: 0, output: 200 } } }),
    row('fresh'),
  ]);

  const r = bench('baseline', 'diff', 'a', 'b');
  assert.equal(r.status, 0, r.stderr);
  const bRow = r.stdout.split('\n').find((l) => l.startsWith('b (added since a)'));
  assert.ok(bRow, `no added row in:\n${r.stdout}`);
  // added = 20 turns, 2000 eff input, 200 output -> total 2.2k, /turn 110.
  // Counting B raw would read 40 turns and 4.6k total.
  assert.match(bRow, /\s2\.2k\s/, 'added total must exclude what baseline A already counted');
  assert.match(bRow, /\s20\s/, 'added turns must be the delta, not B raw');

  // Legacy snapshots (without version >= 2) must not subtract as if complete.
  fs.writeFileSync(path.join(state, 'baseline-legA.json'), JSON.stringify({ at: 0, label: 'legA', rows: [row('shared')] }));
  const rLeg = bench('baseline', 'diff', 'legA', 'b');
  assert.equal(rLeg.status, 0, rLeg.stderr);
  assert.match(rLeg.stdout, /legacy snapshot/);
  assert.equal(rLeg.stdout.split('\n').find((l) => l.startsWith('b (added since legA)')), undefined);
  fs.rmSync(state, { recursive: true, force: true });
});

// --------------------------------------------------------------- filter hook

const PYTHON = process.platform === 'win32' ? 'python' : 'python3';
const hook = path.join(ROOT, 'hooks', 'filter-tool-output.py');
const hookHome = path.join(tmp, 'hook-home');
fs.mkdirSync(hookHome, { recursive: true });
const hookEnv = { ...process.env, CLAUDE_CONFIG_DIR: hookHome, TOKENMISER_FILTER_OFF: '' };
const py = (cmdString, env = {}) => {
  const r = spawnSync(PYTHON, [hook], {
    input: JSON.stringify({ tool_input: { command: cmdString } }),
    encoding: 'utf8',
    env: { ...hookEnv, ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  return out.hookSpecificOutput?.updatedInput?.command ?? null;
};

test('hook selftest passes', () => {
  const r = spawnSync(PYTHON, [hook, '--selftest'], { encoding: 'utf8', env: hookEnv });
  assert.equal(r.status, 0, r.stdout);
});

test('hook filters a bare test command and preserves exit status', () => {
  const out = py('npm test');
  assert.match(out, /grep -E -A5/);
  assert.match(out, /PIPESTATUS\[0\]/, 'a filtered failure must still exit non-zero');
});

test('hook leaves compound and redirected commands alone', () => {
  assert.equal(py('npm test && npm run build'), null);
  assert.equal(py('npm test > out.txt'), null);
  assert.equal(py('pytest | head -20'), null);
});

test('hook leaves backgrounded, commented and subshell commands alone', () => {
  // `npm test &` rewritten becomes `npm test & <pipeline>; exit $s`: npm is
  // backgrounded, the pipeline reads empty input and exits 0, and the agent is
  // told the suite passed before it ran. The hook's one invariant is that a
  // suppressed failure can never read as a pass.
  assert.equal(py('npm test &'), null);
  // Anything appended after `#` is commented out, so the rewrite is inert
  // while the hook reports having filtered.
  assert.equal(py('npm test # note'), null);
  assert.equal(py('(cd sub && npm test)'), null);
  assert.equal(py('npm test 2>&1'), null);
});

test('hook leaves already-bounded git commands alone', () => {
  assert.equal(py('git log --oneline'), null);
  assert.equal(py('git log -1 --format=%H'), null);
  assert.equal(py('git diff --stat'), null);
});

test('hook can be disabled by env var', () => {
  assert.equal(py('npm test', { TOKENMISER_FILTER_OFF: '1' }), null);
});

test('hook emits valid JSON on garbage input', () => {
  const r = spawnSync(PYTHON, [hook], { input: 'not json', encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.deepEqual(JSON.parse(r.stdout), {});
});

// ------------------------------------------------------------------- CLI

test('installer dry run writes nothing', () => {
  const dest = path.join(fakeHome, 'skills');
  const r = run(process.execPath, [path.join(ROOT, 'tokenmiser', 'bin', 'tokenmiser.mjs'), 'install', '--dry-run', '--yes']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /install\s+miser-/);
  assert.equal(fs.existsSync(dest), false, 'dry run must not create the skills directory');
});

test('installer copies skills into a scoped target', () => {
  const r = run(process.execPath, [path.join(ROOT, 'tokenmiser', 'bin', 'tokenmiser.mjs'), 'install', '--yes', '--copy', '--only', 'help,bench']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(fakeHome, 'skills', 'miser-help', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(fakeHome, 'skills', 'miser-bench', 'SKILL.md')));
  assert.equal(fs.existsSync(path.join(fakeHome, 'skills', 'miser-api')), false, '--only must not install everything');
});

test('installer rejects an unknown skill name', () => {
  const r = run(process.execPath, [path.join(ROOT, 'tokenmiser', 'bin', 'tokenmiser.mjs'), 'install', '--yes', '--only', 'nope']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /unknown skill/);
});

test('uninstall removes what install wrote', () => {
  const r = run(process.execPath, [path.join(ROOT, 'tokenmiser', 'bin', 'tokenmiser.mjs'), 'uninstall', '--yes']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.existsSync(path.join(fakeHome, 'skills', 'miser-help')), false);
});

test('every skill has frontmatter with a name and a description', () => {
  // Directories only. A stray .DS_Store would otherwise be read as
  // `skills/.DS_Store/SKILL.md` and fail the suite with ENOTDIR — and the
  // audit deliberately ignores such files, so the two would disagree.
  const entries = fs.readdirSync(path.join(ROOT, 'skills'), { withFileTypes: true });
  for (const dir of entries.filter((e) => e.isDirectory()).map((e) => e.name)) {
    const file = path.join(ROOT, 'skills', dir, 'SKILL.md');
    const text = fs.readFileSync(file, 'utf8');
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    assert.ok(m, `${dir}: missing frontmatter`);
    assert.match(m[1], /^name:\s*(.+)$/m, `${dir}: no name`);
    assert.match(m[1], /^description:\s*(.+)$/m, `${dir}: no description`);
    assert.equal(m[1].match(/^name:\s*(.+)$/m)[1].trim(), dir, `${dir}: name does not match directory`);
  }
});

// ------------------------------------------------ context-report parity
//
// scripts/context-report.sh and rust-cli are two implementations of one
// number. They drifted silently before: the shell counted ~/.claude/CLAUDE.md
// twice on a case-insensitive filesystem, and the two reported totals 3,082
// apart with nothing to notice it. This fixture is the only thing keeping them
// honest, so it covers every input class either tool reads.

function buildContextFixture(root) {
  const home = path.join(root, 'home');
  const ch = path.join(home, '.claude');          // CLAUDE_CONFIG_DIR
  const workdir = path.join(root, 'work');        // empty: no $PWD contributions
  const mk = (d) => fs.mkdirSync(d, { recursive: true });
  const write = (f, s) => { mk(path.dirname(f)); fs.writeFileSync(f, s); };
  const skill = (n) => `---\nname: ${n}\ndescription: fixture skill ${n}, long enough to look like a real routing description.\n---\n\nbody\n`;
  const agent = (n) => `---\nname: ${n}\ndescription: fixture agent ${n}.\nmodel: haiku\n---\n\nbody\n`;

  mk(workdir);
  // An @import, written with ~ so both tools resolve it against HOME.
  write(path.join(ch, 'CLAUDE.md'), '# fixture\n\n@~/imported.md\n\nrule\n');
  write(path.join(home, 'imported.md'), 'imported rule\n');
  write(path.join(ch, 'settings.json'), '{"model":"opus"}\n');
  write(path.join(ch, '.claude.json'), JSON.stringify({ mcpServers: { alpha: { command: 'a' }, beta: { url: 'http://b' } } }));

  for (const n of ['s1', 's2', 's3']) write(path.join(ch, 'skills', n, 'SKILL.md'), skill(n));
  for (const n of ['a1', 'a2']) write(path.join(ch, 'agents', `${n}.md`), agent(n));
  for (const n of ['c1', 'c2']) write(path.join(ch, 'commands', `${n}.md`), '---\ndescription: fixture command\n---\n\nbody\n');

  // An installed plugin: its skill, agent and command all count.
  // Also declare an already-default skills dir to verify overlap deduplication
  // is counted once rather than twice.
  const plug = path.join(ch, 'plugins', 'cache', 'mkt', 'plug', '1.0.0');
  write(path.join(plug, '.claude-plugin', 'plugin.json'), JSON.stringify({
    name: 'plug',
    skills: ['./skills/'],
    agents: ['./agents/pa.md'],
  }));
  write(path.join(plug, 'skills', 'ps', 'SKILL.md'), skill('ps'));
  write(path.join(plug, 'agents', 'pa.md'), agent('pa'));
  write(path.join(plug, 'commands', 'pc.md'), '---\ndescription: fixture command\n---\n\nbody\n');

  // Hard-linked CLAUDE.md and AGENTS.md in workdir must count as one memory file.
  // (Unix exposes dev/ino in stable Rust std::os::unix::fs::MetadataExt.)
  if (process.platform !== 'win32') {
    write(path.join(workdir, 'CLAUDE.md'), '# work memory\n');
    fs.linkSync(path.join(workdir, 'CLAUDE.md'), path.join(workdir, 'AGENTS.md'));
  }

  // The marketplaces/ decoy: a catalogue clone of plugins that are NOT
  // installed. Counting it is what reported 335 skills on a real machine.
  const decoy = path.join(ch, 'plugins', 'marketplaces', 'decoy', 'plugins', 'fake');
  write(path.join(decoy, '.claude-plugin', 'plugin.json'), '{"name":"fake"}');
  write(path.join(decoy, 'skills', 'nope', 'SKILL.md'), skill('nope'));
  write(path.join(decoy, 'agents', 'nope.md'), agent('nope'));
  write(path.join(decoy, 'commands', 'nope.md'), '---\ndescription: decoy\n---\n\nbody\n');

  // A plugin that declares its components outside the default directories.
  // Counting only <root>/agents would report zero for this one.
  const custom = path.join(ch, 'plugins', 'cache', 'mkt', 'custom', '2.0.0');
  write(path.join(custom, '.claude-plugin', 'plugin.json'), JSON.stringify({
    name: 'custom',
    agents: ['./elsewhere/reviewer.md', './elsewhere/crlf-agent.md', './node_modules/shared/reviewer.md', './custom/ok.md'],
    commands: ['./elsewhere/cmds'],
  }));
  write(path.join(custom, 'elsewhere', 'reviewer.md'), agent('reviewer'));
  write(path.join(custom, 'elsewhere', 'crlf-agent.md'), agent('crlf-agent').replace(/\n/g, '\r\n'));
  write(path.join(custom, 'node_modules', 'shared', 'reviewer.md'), agent('nm-reviewer'));
  write(path.join(custom, 'custom', 'ok.md'), agent('ok-agent'));
  write(path.join(custom, 'elsewhere', 'cmds', 'do.md'), '---\ndescription: fixture command\n---\n\nbody\n');
  // Invalid UTF-8 agent file must be skipped by both shell and rust.
  fs.mkdirSync(path.join(ch, 'agents'), { recursive: true });
  fs.writeFileSync(path.join(ch, 'agents', 'bad-utf8.md'), Buffer.from('---\nname: \xff\n---\n', 'latin1'));

  // A plugin with an inline command (no file on disk) must still count.
  const inlinePlug = path.join(ch, 'plugins', 'cache', 'mkt', 'inline', '1.0.0');
  write(path.join(inlinePlug, '.claude-plugin', 'plugin.json'), JSON.stringify({
    name: 'inline',
    commands: { about: { content: 'Describe this plugin' } },
  }));

  // The tokenmiser/ mirror nested inside a pennywright install: present on
  // disk, never loaded, and it carries its own .claude-plugin/.
  const pwRoot = path.join(ch, 'plugins', 'cache', 'pennywright', 'pennywright', '1.0.0');
  write(path.join(pwRoot, '.claude-plugin', 'plugin.json'), '{"name":"pennywright"}');
  const nested = path.join(pwRoot, 'tokenmiser');
  write(path.join(nested, '.claude-plugin', 'plugin.json'), '{"name":"tokenmiser"}');
  write(path.join(nested, 'skills', 'miser-x', 'SKILL.md'), skill('miser-x'));
  write(path.join(nested, 'agents', 'mx.md'), agent('mx'));

  // A standalone tokenmiser install from the pennywright marketplace MUST count.
  const standaloneTm = path.join(ch, 'plugins', 'cache', 'pennywright', 'tokenmiser', '1.0.0');
  write(path.join(standaloneTm, '.claude-plugin', 'plugin.json'), '{"name":"tokenmiser"}');
  write(path.join(standaloneTm, 'skills', 'tm-standalone', 'SKILL.md'), skill('tm-standalone'));

  // Forward slashes: Git Bash and Rust both accept them, backslashes do not.
  const fwd = (x) => x.replace(/\\/g, '/');
  return {
    env: { HOME: fwd(home), USERPROFILE: fwd(home), CLAUDE_CONFIG_DIR: fwd(ch) },
    cwd: workdir,
    expect: { skills: 5, agents: 6, commands: 5, mcpServers: 2 },
  };
}

const countFrom = (rows, suffix) => {
  const row = rows.find((r) => r.source.trim().endsWith(suffix));
  return row ? Number(row.source.trim().split(/\s+/)[0]) : null;
};

const ctxFixture = buildContextFixture(fs.mkdtempSync(path.join(tmp, 'ctx-fixture-')));
let shellReport = null;

test('context-report.sh counts each source exactly once', () => {
  const r = spawnSync('bash', [path.join(ROOT, 'scripts', 'context-report.sh'), '--json'], {
    encoding: 'utf8', cwd: ctxFixture.cwd, env: { ...process.env, ...ctxFixture.env },
  });
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  shellReport = JSON.parse(r.stdout);
  const { rows } = shellReport;
  const e = ctxFixture.expect;
  assert.equal(countFrom(rows, 'skills advertised'), e.skills, 'plugin skill counts, marketplaces and nested tokenmiser do not');
  assert.equal(countFrom(rows, 'subagent definitions'), e.agents, 'plugin agents count, including a manifest-declared path; decoys do not');
  assert.equal(countFrom(rows, 'slash commands'), e.commands, 'plugin commands count, including a manifest-declared path');
  assert.equal(shellReport.mcpServers, e.mcpServers);
  // One row per memory file: home CLAUDE.md is not counted twice, and hard-linked
  // workdir CLAUDE.md + AGENTS.md count once on Unix.
  assert.equal(rows.filter((x) => /CLAUDE\.md$/i.test(x.source.trim())).length, process.platform !== 'win32' ? 2 : 1);
  assert.equal(rows.filter((x) => /AGENTS\.md$/i.test(x.source.trim())).length, 0);
  assert.ok(rows.some((x) => x.source.includes('import:')), 'the @import is counted');
  assert.ok(shellReport.estimatedAlwaysOnTokens > 0);
});

test('rust-cli agrees with context-report.sh on the same fixture', () => {
  const exe = process.platform === 'win32' ? '.exe' : '';
  const candidates = [
    process.env.PENNYWRIGHT_CONTEXT_BIN,
    path.join(ROOT, 'rust-cli', 'target', 'release', `pennywright-context${exe}`),
    path.join(ROOT, 'rust-cli', 'target', 'debug', `pennywright-context${exe}`),
  ].filter(Boolean);
  const bin = candidates.find((c) => fs.existsSync(c));
  if (!bin) {
    // Never a silent pass. CI sets this so a missing binary is a failure there.
    const msg = 'rust-cli binary not built — run `cargo build` in rust-cli/';
    if (process.env.PENNYWRIGHT_REQUIRE_RUST) assert.fail(msg);
    console.log(`SKIP ${msg}`);
    return;
  }
  assert.ok(shellReport, 'the shell leg must run first');
  const r = spawnSync(bin, ['--json'], {
    encoding: 'utf8', cwd: ctxFixture.cwd, env: { ...process.env, ...ctxFixture.env },
  });
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  const rust = JSON.parse(r.stdout);
  for (const suffix of ['skills advertised', 'subagent definitions', 'slash commands']) {
    assert.equal(countFrom(rust.rows, suffix), countFrom(shellReport.rows, suffix), `${suffix} differs`);
  }
  assert.equal(rust.mcpServers, shellReport.mcpServers, 'mcpServers differs');
  // The headline number. Labels differ by design (the shell abbreviates $HOME
  // to ~), so this compares the arithmetic, not the formatting.
  assert.equal(rust.estimatedAlwaysOnTokens, shellReport.estimatedAlwaysOnTokens, 'total differs');
  assert.equal(rust.rows.length, shellReport.rows.length, 'row count differs');
  assert.equal(rust.pluginSource, 'cache-fallback');
  assert.equal(shellReport.pluginSource, 'cache-fallback');
  assert.equal(rust.incomplete, true);
  assert.equal(shellReport.incomplete, true);
});

test('registry-backed fixture filters disabled and out-of-scope plugins in both shell and rust', () => {
  const regDir = fs.mkdtempSync(path.join(tmp, 'reg-fixture-'));
  const ch = path.join(regDir, 'claude');
  const home = path.join(regDir, 'home');
  const work = path.join(regDir, 'work');
  const other = path.join(regDir, 'other');
  for (const d of [ch, home, work, other]) fs.mkdirSync(d, { recursive: true });
  const write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
  const skill = (n) => `---\nname: ${n}\ndescription: fixture skill ${n}\n---\n\nbody\n`;
  const enRoot = path.join(ch, 'plugins', 'cache', 'mkt', 'en', '1.0.0');
  const disRoot = path.join(ch, 'plugins', 'cache', 'mkt', 'dis', '1.0.0');
  const othRoot = path.join(ch, 'plugins', 'cache', 'mkt', 'oth', '1.0.0');
  write(path.join(enRoot, '.claude-plugin', 'plugin.json'), '{"name":"en"}');
  write(path.join(enRoot, 'skills', 's-en', 'SKILL.md'), skill('s-en'));
  write(path.join(disRoot, '.claude-plugin', 'plugin.json'), '{"name":"dis"}');
  write(path.join(disRoot, 'skills', 's-dis', 'SKILL.md'), skill('s-dis'));
  write(path.join(othRoot, '.claude-plugin', 'plugin.json'), '{"name":"oth"}');
  write(path.join(othRoot, 'skills', 's-oth', 'SKILL.md'), skill('s-oth'));
  const fwd = (x) => x.replace(/\\/g, '/');
  write(path.join(ch, 'settings.json'), JSON.stringify({ enabledPlugins: { 'en@mkt': true, 'dis@mkt': false, 'oth@mkt': true } }));
  write(path.join(ch, 'plugins', 'installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: {
      'en@mkt': [{ scope: 'user', installPath: fwd(enRoot) }],
      'dis@mkt': [{ scope: 'user', installPath: fwd(disRoot) }],
      'oth@mkt': [{ scope: 'project', projectPath: fwd(other), installPath: fwd(othRoot) }],
    },
  }));
  const env = { ...process.env, HOME: fwd(home), USERPROFILE: fwd(home), CLAUDE_CONFIG_DIR: fwd(ch) };
  const sh = spawnSync('bash', [path.join(ROOT, 'scripts', 'context-report.sh'), '--json'], { encoding: 'utf8', cwd: work, env });
  assert.equal(sh.status, 0, sh.stderr);
  const shJson = JSON.parse(sh.stdout);
  assert.equal(countFrom(shJson.rows, 'skills advertised'), 1, 'shell must count only the enabled user plugin');
  assert.equal(shJson.pluginSource, 'registry');
  assert.equal(shJson.incomplete, false);

  const exe = process.platform === 'win32' ? '.exe' : '';
  const bin = [
    process.env.PENNYWRIGHT_CONTEXT_BIN,
    path.join(ROOT, 'rust-cli', 'target', 'release', `pennywright-context${exe}`),
    path.join(ROOT, 'rust-cli', 'target', 'debug', `pennywright-context${exe}`),
  ].filter(Boolean).find((c) => fs.existsSync(c));
  if (bin) {
    const ru = spawnSync(bin, ['--json'], { encoding: 'utf8', cwd: work, env });
    assert.equal(ru.status, 0, ru.stderr);
    const ruJson = JSON.parse(ru.stdout);
    assert.equal(countFrom(ruJson.rows, 'skills advertised'), 1, 'rust must count only the enabled user plugin');
    assert.equal(ruJson.pluginSource, 'registry');
    assert.equal(ruJson.incomplete, false);
  }
});

// ------------------------------------------------------- the audit's own gate
//
// The five-pillar rule is the repo's central constraint and nothing exercised
// it: delete either guard in tools/audit.mjs and every test still passed. These
// run the real audit against a copy of the repo with one thing wrong, so the
// guards are asserted rather than assumed.

const auditFixture = (mutate) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-fixture-'));
  // Copy tracked checkout files (excluding generated artifacts like target/) so
  // any valid repo-relative link in README/docs resolves faithfully.
  const listed = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: ROOT });
  if (listed.status === 0 && listed.stdout) {
    for (const rel of listed.stdout.toString('utf8').split('\0').filter(Boolean)) {
      if (rel.startsWith('rust-cli/target/')) continue;
      const src = path.join(ROOT, rel);
      if (!fs.existsSync(src) || fs.statSync(src).isDirectory()) continue;
      const dst = path.join(dir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
  } else {
    for (const entry of ['skills', 'agents', 'commands', 'codex', 'tools', 'scripts',
      'hooks', 'reference', 'README.md', 'AGENTS.md', '.github/CONTRIBUTING.md',
      '.github/SECURITY.md', 'LICENSE', '.claude-plugin', 'rust-cli/Cargo.toml']) {
      const dst = path.join(dir, entry);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.cpSync(path.join(ROOT, entry), dst, { recursive: true });
    }
    for (const mf of ['scripts/context-report.sh', 'scripts/miser-bench.mjs', 'hooks/filter-tool-output.py', 'scripts/rates.json']) {
      const dst = path.join(dir, 'tokenmiser', mf);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.join(ROOT, 'tokenmiser', mf), dst);
    }
  }
  mutate(dir);
  const r = spawnSync(process.execPath, [path.join(dir, 'tools', 'audit.mjs')],
    { encoding: 'utf8', cwd: dir });
  fs.rmSync(dir, { recursive: true, force: true });
  return r;
};

test('audit is clean on an unmodified copy of the repo', () => {
  const r = auditFixture(() => {});
  assert.equal(r.status, 0, `expected clean, got:\n${r.stdout}`);
});

test('audit rejects a sixth pillar', () => {
  const r = auditFixture((dir) => {
    const d = path.join(dir, 'skills', 'penny-extra');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'SKILL.md'),
      '---\nname: penny-extra\ndescription: a sixth pillar that should not be allowed to exist here at all.\n---\n\nbody\n');
  });
  assert.equal(r.status, 1, 'a sixth pillar must fail the audit');
  assert.match(r.stdout, /not a pillar/);
});

test('audit reports a missing pillar', () => {
  const r = auditFixture((dir) => {
    fs.rmSync(path.join(dir, 'skills', 'penny-craft'), { recursive: true, force: true });
  });
  assert.equal(r.status, 1, 'a missing pillar must fail the audit');
  assert.match(r.stdout, /penny-craft: pillar is missing/);
});

test('audit catches Claude-only cap removal in mirror drift check', () => {
  const r = auditFixture((dir) => {
    const p = path.join(dir, 'agents', 'scout-agent.md');
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/\s*\|\s*head -30/, ''));
  });
  assert.equal(r.status, 1, 'removing a cap on Claude side only must fail the audit');
  assert.match(r.stdout, /missing cap head:30/);
});

test('audit catches removed /miser-* command with arguments', () => {
  const r = auditFixture((dir) => {
    const p = path.join(dir, 'skills', 'penny-miser', 'references', 'bench.md');
    fs.appendFileSync(p, '\nRun `' + '/miser-' + 'setup hooks`.\n');
  });
  assert.equal(r.status, 1, 'removed /miser-setup with args must fail the audit');
  assert.match(r.stdout, /skill merged into penny-miser/);
});

test('audit rejects pasted third-party license markers in pillar references', () => {
  const r = auditFixture((dir) => {
    const p = path.join(dir, 'skills', 'penny-craft', 'references', 'guard.md');
    fs.appendFileSync(p, '\nSPDX-License-Identifier: MIT\n');
  });
  assert.equal(r.status, 1, 'pasted third-party license marker must fail the audit');
  assert.match(r.stdout, /third-party/);
});

test('audit allows first-party guidance mentioning SPDX-License-Identifier', () => {
  const r = auditFixture((dir) => {
    const p = path.join(dir, 'skills', 'penny-craft', 'references', 'guard.md');
    fs.appendFileSync(p, '\nCheck for `SPDX-License-Identifier` when reviewing third-party files.\n');
  });
  assert.equal(r.status, 0, `first-party guidance mentioning marker must pass:\n${r.stdout}`);
});

test('audit catches removal of inline-code prohibition in scout mirror', () => {
  const r = auditFixture((dir) => {
    const p = path.join(dir, 'codex', 'agents', 'scout-agent.toml');
    const txt = fs.readFileSync(p, 'utf8').replace(/Never `cat`/i, 'Avoid reading');
    fs.writeFileSync(p, txt);
  });
  assert.equal(r.status, 1, 'removing Never `cat` from scout mirror must fail the audit');
  assert.match(r.stdout, /missing prohibition/);
});

test('audit catches target change in mirrored prohibition', () => {
  const r = auditFixture((dir) => {
    const p = path.join(dir, 'codex', 'agents', 'scout-agent.toml');
    const txt = fs.readFileSync(p, 'utf8').replace(/Never `cat`/i, 'Never `head`');
    fs.writeFileSync(p, txt);
  });
  assert.equal(r.status, 1, 'changing prohibition target in scout mirror must fail the audit');
  assert.match(r.stdout, /missing prohibition/);
});

test('audit catches swapped command limits in mirror drift check', () => {
  const r = auditFixture((dir) => {
    const p = path.join(dir, 'codex', 'agents', 'scout-agent.toml');
    const txt = fs.readFileSync(p, 'utf8').replace(/head -30/i, 'tail -30');
    fs.writeFileSync(p, txt);
  });
  assert.equal(r.status, 1, 'swapping head/tail limit in scout mirror must fail the audit');
  assert.match(r.stdout, /cap/);
});

test('audit requires new reference in visible SKILL.md index row, not HTML comment', () => {
  const rFail = auditFixture((dir) => {
    fs.writeFileSync(path.join(dir, 'skills', 'penny-craft', 'references', 'example.md'), '# Example\n');
    const sk = path.join(dir, 'skills', 'penny-craft', 'SKILL.md');
    fs.appendFileSync(sk, '\n<!-- references/example.md -->\n');
  });
  assert.equal(rFail.status, 1, 'comment-only reference must fail the audit');
  assert.match(rFail.stdout, /references\/example\.md/);

  const rPass = auditFixture((dir) => {
    fs.writeFileSync(path.join(dir, 'skills', 'penny-craft', 'references', 'example.md'), '# Example\n');
    const sk = path.join(dir, 'skills', 'penny-craft', 'SKILL.md');
    const txt = fs.readFileSync(sk, 'utf8').replace(
      '| `references/guard.md` |',
      '| `references/example.md` | Example row. |\n| `references/guard.md` |',
    );
    fs.writeFileSync(sk, txt);
  });
  assert.equal(rPass.status, 0, `reference in visible table row must pass:\n${rPass.stdout}`);
});

test('audit catches stale command listings count in README', () => {
  const r = auditFixture((dir) => {
    const p = path.join(dir, 'README.md');
    const txt = fs.readFileSync(p, 'utf8').replace(/\b11 command listings\b/, '10 command listings');
    fs.writeFileSync(p, txt);
  });
  assert.equal(r.status, 1, 'stale command listings count must fail the audit');
  assert.match(r.stdout, /10 command listings/);
});

test('audit catches wrong single-quoted model pin in Codex agent', () => {
  const r = auditFixture((dir) => {
    const p = path.join(dir, 'codex', 'agents', 'plan-agent.toml');
    const txt = fs.readFileSync(p, 'utf8').replace(/^model\s*=\s*"[^"]+"/m, "model = 'gpt-6-luna'");
    fs.writeFileSync(p, txt);
  });
  assert.equal(r.status, 1, 'wrong single-quoted model pin must fail the audit');
  assert.match(r.stdout, /does not match judgment tier/);
});

// ----------------------------------------------------------------- teardown

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
