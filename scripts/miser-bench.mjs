#!/usr/bin/env node
/**
 * Token accounting from Claude Code session logs (~/.claude/projects/<slug>/<id>.jsonl).
 *
 *   node miser-bench.mjs report   [--project <slug|.>] [--since 7d] [--top 10] [--json] [--main-only] [--by-agent]
 *   node miser-bench.mjs session  <sessionId|latest> [--json] [--by-agent]
 *   node miser-bench.mjs compare  <sessionA> <sessionB> [--json]
 *   node miser-bench.mjs baseline save <label> | baseline diff <labelA> <labelB> | baseline list
 *
 * Rates are optional (scripts/rates.json, or $TOKENMISER_RATES). Tokens are always reported.
 * Every usage record is deduplicated by request id: Claude Code writes several log lines
 * per assistant response, and counting them all inflates a session by 2-3x.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLAUDE_HOME = process.env.CLAUDE_CONFIG_DIR
  ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
  : path.join(os.homedir(), '.claude');
const ROOT = path.join(CLAUDE_HOME, 'projects');
const STATE = path.join(CLAUDE_HOME, 'tokenmiser');
const RATES_FILE = process.env.TOKENMISER_RATES || path.join(HERE, 'rates.json');

// ------------------------------------------------------------------ arguments

const args = process.argv.slice(2);
const cmd = args[0] && !args[0].startsWith('-') ? args[0] : 'report';
const has = (n) => args.includes('--' + n);
function flag(name, fallback = null) {
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = args.indexOf('--' + name);
  if (i === -1) return fallback;
  const next = args[i + 1];
  return next && !next.startsWith('--') ? next : fallback;
}
function num(name, fallback) {
  const v = flag(name);
  if (v === null) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) fail(`--${name} expects a number, got "${v}"`);
  return n;
}
const fail = (msg) => { console.error('miser-bench: ' + msg); process.exit(2); };

// ------------------------------------------------------------------- scanning

function slugForCwd() {
  // Claude Code stores each project under a slug of its absolute path.
  // Every non-alphanumeric character becomes '-', spaces and dots included.
  return process.cwd().replace(/[^A-Za-z0-9]/g, '-');
}

function parseSince(s) {
  if (!s) return 0;
  const m = String(s).match(/^(\d+)\s*([mhdw])$/i);
  if (!m) fail(`--since expects <n>[m|h|d|w] (e.g. 90m, 24h, 7d, 2w), got "${s}"`);
  const mult = { m: 60e3, h: 3600e3, d: 86400e3, w: 604800e3 }[m[2].toLowerCase()];
  return Date.now() - Number(m[1]) * mult;
}

function listSessions(projectFilter, onError, exact = false) {
  if (!fs.existsSync(ROOT)) fail(`no session logs at ${ROOT}. Is Claude Code installed?`);
  const out = [];
  for (const proj of safeReaddir(ROOT, onError)) {
    if (projectFilter && (exact ? proj !== projectFilter : !proj.includes(projectFilter))) continue;
    const dir = path.join(ROOT, proj);
    try {
      const lst = fs.lstatSync(dir);
      if (lst.isFile()) continue;
      if (lst.isSymbolicLink() || !lst.isDirectory()
        || (typeof process.getuid === 'function' && lst.uid !== process.getuid())) {
        if (onError) onError();
        continue;
      }
    } catch {
      if (onError) onError();
      continue;
    }
    for (const f of safeReaddir(dir, onError, true)) {
      if (!f.endsWith('.jsonl')) continue;
      const file = path.join(dir, f);
      out.push({ project: proj, id: f.replace(/\.jsonl$/, ''), file, mtime: mtimeOf(file) });
    }
  }
  return out;
}

const safeReaddir = (d, onErr, reportMissing = false) => {
  try { return fs.readdirSync(d); } catch (e) { if (onErr && e && (reportMissing || e.code !== 'ENOENT')) onErr(); return []; }
};
const isDir = (p, onErr, reportMissing = false) => {
  try { return fs.statSync(p).isDirectory(); }
  catch (e) { if (onErr && e && (reportMissing || e.code !== 'ENOENT')) onErr(); return false; }
};
const mtimeOf = (p) => { try { return fs.statSync(p).mtimeMs; } catch { return 0; } };

function emptyAcc() {
  return {
    turns: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, thinking: 0,
    toolCalls: 0, tools: {}, models: {}, perModel: {}, first: null, last: null,
    userMsgs: 0, sidechainTurns: 0, sidechainTotal: 0, toolResultTokens: 0, dupSkipped: 0,
    byAgent: Object.create(null),
  };
}

const emptyAgent = () => ({
  turns: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, thinking: 0, perModel: {},
});

/**
 * Which agent a sidechain line belongs to.
 *
 * Verified against 5,942 billed sidechain lines in real logs: the name is in
 * `attributionAgent`, and 31% of those lines do not carry it. `agentId` is
 * always present but is an opaque per-spawn id, so it is the fallback — that
 * keeps each spawn separable instead of collapsing a third of the spend into
 * one bucket, and the `unnamed:` prefix makes clear the figure is not a name.
 */
const agentOf = (o) =>
  o.attributionAgent || (o.agentId ? `unnamed:${String(o.agentId)}` : 'unnamed');

/**
 * One pass over a session log.
 * `mainOnly` drops sidechain entries (subagent turns) from the totals.
 */
function scan(file, { mainOnly = false } = {}) {
  const acc = emptyAcc();
  // In the current format (checked on 2.1.266 logs) subagent turns are
  // `isSidechain: true` lines inside the main session log. Older and future
  // layouts have used a <session>/subagents/ directory, so it is still read
  // when present rather than assumed absent.
  const subDir = path.join(file.slice(0, -'.jsonl'.length), 'subagents');
  let readErrors = 0;
  const files = [file, ...safeReaddir(subDir, () => { readErrors++; }).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(subDir, f))];
  const raw = files.map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { readErrors++; return ''; } }).join('\n');
  acc.readErrors = readErrors;

  const seen = new Set();
  for (const line of raw.split('\n')) {
    if (!line) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) continue;

    const ts = o.timestamp ? Date.parse(o.timestamp) : null;
    if (Number.isFinite(ts)) {
      acc.first = acc.first === null ? ts : Math.min(acc.first, ts);
      acc.last = acc.last === null ? ts : Math.max(acc.last, ts);
    }

    const msg = o.message;
    const sidechain = o.isSidechain === true;

    if (o.type === 'user' && typeof msg?.content === 'string' && !sidechain) acc.userMsgs++;

    const content = msg?.content;
    if (Array.isArray(content)) {
      for (const c of content) {
        if (c.type === 'tool_use' && !(mainOnly && sidechain)) {
          acc.toolCalls++;
          acc.tools[c.name] = (acc.tools[c.name] || 0) + 1;
        } else if (c.type === 'tool_result') {
          const t = c.content;
          acc.toolResultTokens += Math.ceil((typeof t === 'string' ? t.length : JSON.stringify(t ?? '').length) / 4);
        }
      }
    }

    const u = msg?.usage;
    if (!u) continue;

    // Claude Code appends multiple lines per assistant response (content blocks,
    // retries, resumed replays) carrying the same usage payload. Count each once.
    const key = o.requestId || msg.id || `${o.uuid}`;
    if (key && seen.has(key)) { acc.dupSkipped++; continue; }
    if (key) seen.add(key);

    const rec = {
      input: u.input_tokens || 0,
      cacheRead: u.cache_read_input_tokens || 0,
      cacheWrite: u.cache_creation_input_tokens || 0,
      output: u.output_tokens || 0,
      thinking: u.output_tokens_details?.thinking_tokens || 0,
    };

    if (sidechain) {
      acc.sidechainTurns++;
      acc.sidechainTotal += rec.input + rec.cacheRead + rec.cacheWrite + rec.output;
      if (mainOnly) continue;
      const ag = (acc.byAgent[agentOf(o)] ||= emptyAgent());
      ag.turns++;
      for (const k of ['input', 'cacheRead', 'cacheWrite', 'output', 'thinking']) ag[k] += rec[k];
      const am = (ag.perModel[msg.model || 'unknown'] ||= { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
      for (const k of PER_MODEL_KEYS) am[k] += rec[k];
    }

    acc.turns++;
    for (const k of ['input', 'cacheRead', 'cacheWrite', 'output', 'thinking']) acc[k] += rec[k];

    const model = msg.model || 'unknown';
    acc.models[model] = (acc.models[model] || 0) + 1;
    const pm = (acc.perModel[model] ||= { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
    for (const k of ['input', 'cacheRead', 'cacheWrite', 'output']) pm[k] += rec[k];
  }
  return acc;
}

// ------------------------------------------------------------------- codex
//
// Codex writes its own rollout logs, so `--codex` reports them with the same
// columns. Shape verified against openai/codex source, not inferred:
//
//   path    $CODEX_HOME/sessions/**/*.jsonl  (SESSIONS_SUBDIR in
//           codex-rs/rollout/src/lib.rs; archived_sessions/ is the archive)
//   line    {"timestamp", "ordinal"?, "type": <snake_case>, "payload": {...}}
//           (RolloutLineRef flattens a `type`-tagged RolloutItem)
//   usage   type "event_msg" whose payload is a `token_count` EventMsg with
//           info.total_token_usage, persisted per rollout/src/policy.rs
//
// total_token_usage is CUMULATIVE for the session, so the last one wins; summing
// the snapshots would multiply the session by its turn count. That is the same
// double-count `baseline diff` had, and it is worth naming twice.
const CODEX_HOME = process.env.CODEX_HOME
  ? path.resolve(process.env.CODEX_HOME)
  : path.join(os.homedir(), '.codex');

function listCodexSessions(onError, sub = 'sessions') {
  const out = [];
  const seenDirs = new Map();
  const seenFiles = new Set();
  const walk = (dir, depth = 0) => {
    if (depth > 6) return;
    let realDir;
    try { realDir = fs.realpathSync(dir); } catch { realDir = path.resolve(dir); }
    const prevDepth = seenDirs.get(realDir);
    if (prevDepth !== undefined && prevDepth <= depth) return;
    seenDirs.set(realDir, depth);
    for (const e of safeReaddir(dir, onError)) {
      const f = path.join(dir, e);
      if (isDir(f, onError)) walk(f, depth + 1);
      else if (e.endsWith('.jsonl')) {
        let realFile;
        try { realFile = fs.realpathSync(f); } catch { realFile = path.resolve(f); }
        if (seenFiles.has(realFile)) continue;
        seenFiles.add(realFile);
        out.push({ project: 'codex', id: path.basename(realFile, '.jsonl'), file: f, mtime: mtimeOf(f) });
      }
    }
  };
  walk(path.join(CODEX_HOME, sub));
  return out;
}

let codexParentIndexCache = null;
const codexParentRecordsCache = new Map();
function getCodexParentIndex() {
  if (codexParentIndexCache) return codexParentIndexCache;
  codexParentIndexCache = [...listCodexSessions(null, 'sessions'), ...listCodexSessions(null, 'archived_sessions')];
  return codexParentIndexCache;
}

function scanCodex(file) {
  const acc = emptyAcc();
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch {
    acc.readErrors = 1;
    console.error(`warning: failed to read Codex rollout ${file}`);
    return acc;
  }
  // Accumulate the DELTA between consecutive cumulative snapshots, credited to
  // the model in effect when that snapshot was read. Two reasons, both of which
  // produce wrong numbers if you take the last snapshot whole:
  //
  //   * `send_token_count_event` in codex-rs emits unconditionally, not once per
  //     completed turn, so counting events overstates turns and therefore
  //     understates per-turn cost. A snapshot that did not advance is not a turn.
  //   * a `turn_context` can switch models mid-session. Attributing the final
  //     total to the final model hands every earlier model's tokens to whichever
  //     one happened to run last, so appending one context line silently moves
  //     the whole session's spend between rows.
  const KEYS = ['input', 'cacheRead', 'cacheWrite', 'output', 'thinking'];
  let prev = null, model = 'codex';
  let sawSessionMeta = false, firstMetaId = null, childMetaTs = null, forkedFrom = null, forkBoundaryTs = null;
  let parentSnapshots = null, parentMissing = false, sawCopiedMeta = false, inheritedDone = false;
  const loadParentSnapshots = (parentId, boundaryTs) => {
    if (!parentId) return { snaps: null, missing: false };
    const candidates = getCodexParentIndex();
    const match = candidates.find((s) => s.id === parentId || s.id.endsWith(parentId));
    if (!match) return { snaps: null, missing: true };
    let records = codexParentRecordsCache.get(match.file);
    if (records === undefined) {
      let praw;
      try { praw = fs.readFileSync(match.file, 'utf8'); } catch {
        codexParentRecordsCache.set(match.file, null);
        return { snaps: null, missing: true };
      }
      records = [];
      for (const pl of praw.split('\n')) {
        if (!pl) continue;
        let po;
        try { po = JSON.parse(pl); } catch { continue; }
        const pts = po?.timestamp ? Date.parse(po.timestamp) : null;
        if (po?.type !== 'event_msg') continue;
        const pev = po.payload?.event || po.payload;
        const pu = pev?.type === 'token_count' ? pev.info?.total_token_usage : null;
        if (!pu) continue;
        const pc = Math.max(0, pu.cached_input_tokens || 0);
        const pcw = Math.max(0, pu.cache_write_input_tokens || 0);
        const pi = Math.max(0, (pu.input_tokens || 0) - pc - pcw);
        records.push({
          ts: pts,
          key: `${pi}:${pc}:${pcw}:${Math.max(0, pu.output_tokens || 0)}:${Math.max(0, pu.reasoning_output_tokens || 0)}`,
        });
      }
      codexParentRecordsCache.set(match.file, records);
    }
    if (!records) return { snaps: null, missing: true };
    const snaps = new Set();
    for (const rec of records) {
      if (Number.isFinite(boundaryTs) && Number.isFinite(rec.ts) && rec.ts > boundaryTs) continue;
      snaps.add(rec.key);
    }
    return { snaps: snaps.size ? snaps : null, missing: !snaps.size };
  };
  for (const line of raw.split('\n')) {
    if (!line) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
    const ts = o.timestamp ? Date.parse(o.timestamp) : null;
    if (Number.isFinite(ts)) {
      acc.first = acc.first === null ? ts : Math.min(acc.first, ts);
      acc.last = acc.last === null ? ts : Math.max(acc.last, ts);
    }
    if (o.type === 'session_meta') {
      const meta = o.payload?.payload || o.payload;
      model = meta?.model || model;
      if (!sawSessionMeta) {
        sawSessionMeta = true;
        firstMetaId = meta?.id || null;
        const mts = meta?.timestamp ? Date.parse(meta.timestamp) : ts;
        if (Number.isFinite(mts)) childMetaTs = mts;
        if (meta?.forked_from_id) {
          forkedFrom = meta.forked_from_id;
          if (Number.isFinite(childMetaTs)) forkBoundaryTs = childMetaTs;
          const res = loadParentSnapshots(forkedFrom, forkBoundaryTs);
          parentSnapshots = res.snaps;
          parentMissing = res.missing;
        }
      } else if (forkedFrom) {
        sawCopiedMeta = true;
      } else if (meta?.id && firstMetaId && meta.id !== firstMetaId) {
        forkedFrom = meta.id;
        sawCopiedMeta = true;
        if (Number.isFinite(childMetaTs)) forkBoundaryTs = childMetaTs;
        const res = loadParentSnapshots(forkedFrom, forkBoundaryTs);
        parentSnapshots = res.snaps;
        parentMissing = res.missing;
      }
    }
    if (o.type === 'turn_context') model = o.payload?.model || model;
    if (o.type !== 'event_msg') continue;
    const ev = o.payload?.event || o.payload;
    if (ev?.type !== 'token_count') continue;
    const u = ev.info?.total_token_usage;
    if (!u) continue;
    if (forkedFrom && parentMissing && sawCopiedMeta) {
      acc.readErrors = 1;
      console.error(`warning: parent rollout for fork ${file} is unavailable; excluding uncertain copied usage.`);
      return acc;
    }

    // input_tokens includes cached and cache-write shares: subtract both so
    // effIn and cost do not double-count them.
    const cached = Math.max(0, u.cached_input_tokens || 0);
    const cacheWrite = Math.max(0, u.cache_write_input_tokens || 0);
    const cur = {
      input: Math.max(0, (u.input_tokens || 0) - cached - cacheWrite),
      cacheRead: cached,
      cacheWrite,
      output: Math.max(0, u.output_tokens || 0),
      thinking: Math.max(0, u.reasoning_output_tokens || 0),
    };
    // Codex legacy forks copy persisted parent history and TokenCount counters.
    // Match the leading inherited prefix against pre-fork parent snapshots
    // and retain the last inherited counters as prev before counting child turns.
    if (parentSnapshots && !inheritedDone) {
      const snapKey = `${cur.input}:${cur.cacheRead}:${cur.cacheWrite}:${cur.output}:${cur.thinking}`;
      if (parentSnapshots.has(snapKey)) {
        prev = cur;
        continue;
      }
      inheritedDone = true;
    }
    const delta = {};
    let advanced = false;
    for (const k of KEYS) {
      delta[k] = Math.max(0, cur[k] - (prev ? prev[k] : 0));
      if (delta[k] > 0) advanced = true;
    }
    prev = cur;
    if (!advanced) continue;                      // re-emitted with no new usage

    acc.turns++;
    for (const k of KEYS) acc[k] += delta[k];
    acc.models[model] = (acc.models[model] || 0) + 1;
    const pm = (acc.perModel[model] ||= { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
    for (const k of PER_MODEL_KEYS) pm[k] += delta[k];
  }
  return acc;
}

const effIn = (a) => a.input + a.cacheRead + a.cacheWrite;
const total = (a) => effIn(a) + a.output;
const perTurn = (a) => Math.round(total(a) / Math.max(1, a.turns));

// ---------------------------------------------------------------------- rates

let ratesCache;
function rates() {
  if (ratesCache !== undefined) return ratesCache;
  try { ratesCache = JSON.parse(fs.readFileSync(RATES_FILE, 'utf8')); } catch { ratesCache = {}; }
  return ratesCache;
}
/** Longest-prefix match so "claude-opus-5-20260101" picks up a "claude-opus-5" entry. */
function rateFor(model) {
  const r = rates();
  let best = null;
  for (const [k, v] of Object.entries(r)) {
    if (k.startsWith('_') || k === 'default' || !v) continue;
    if (model.startsWith(k) && (!best || k.length > best.k.length)) best = { k, v };
  }
  return best?.v || r.default || null;
}
/** Validate a rate entry: zero is valid, missing or non-numeric rates are not. */
function validRate(p) {
  return Boolean(
    p && typeof p === 'object'
    && typeof p.input === 'number' && Number.isFinite(p.input) && p.input >= 0
    && typeof p.output === 'number' && Number.isFinite(p.output) && p.output >= 0
    && (p.cacheRead == null || (typeof p.cacheRead === 'number' && Number.isFinite(p.cacheRead) && p.cacheRead >= 0))
    && (p.cacheWrite == null || (typeof p.cacheWrite === 'number' && Number.isFinite(p.cacheWrite) && p.cacheWrite >= 0))
  );
}
function allModelsPriced(a) {
  return Object.entries(a.perModel || {}).every(
    ([m, u]) => (u.input + u.cacheRead + u.cacheWrite + u.output) === 0 || validRate(rateFor(m))
  );
}
/** Per-model cost, so a mixed Haiku/Opus session is not priced at one rate. */
function cost(a) {
  let sum = 0, priced = false;
  for (const [model, u] of Object.entries(a.perModel)) {
    const billable = u.input + u.cacheRead + u.cacheWrite + u.output;
    if (billable === 0) continue;
    const p = rateFor(model);
    if (!validRate(p)) return null;
    priced = true;
    sum += (u.input * p.input
      + u.cacheRead * (p.cacheRead ?? p.input * 0.1)
      + u.cacheWrite * (p.cacheWrite ?? p.input * 1.25)
      + u.output * p.output) / 1e6;
  }
  return priced ? sum : null;
}

// -------------------------------------------------------------- presentation

const n = (x) => Math.round(x).toLocaleString('en-US');
function k(x) {
  const sign = x < 0 ? '-' : '';
  const v = Math.abs(x);
  if (v >= 1e6) return sign + (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return sign + (v / 1e3).toFixed(1) + 'k';
  return sign + String(Math.round(v));
}
const HEAD = `${'session'.padEnd(38)} ${'total'.padStart(8)} ${'in(eff)'.padStart(8)} ${'cacheRd'.padStart(8)} ${'cacheWr'.padStart(8)} ${'out'.padStart(7)} ${'think'.padStart(7)} ${'turns'.padStart(5)} ${'/turn'.padStart(7)}`;
function fmtRow(label, a) {
  const c = cost(a);
  return `${label.slice(0, 38).padEnd(38)} ${k(total(a)).padStart(8)} ${k(effIn(a)).padStart(8)} ${k(a.cacheRead).padStart(8)} ${k(a.cacheWrite).padStart(8)} ${k(a.output).padStart(7)} ${k(a.thinking).padStart(7)} ${String(a.turns).padStart(5)} ${k(perTurn(a)).padStart(7)}${c === null ? '' : ('  $' + c.toFixed(2)).padStart(9)}`;
}
const label = (s) => s.project === 'codex'
  ? `codex/${s.id.length <= 24 ? s.id : `${s.id.slice(0, 8)}..${s.id.slice(-14)}`}`
  : `${s.project.replace(/^-/, '').slice(-24)}/${s.id.slice(0, 8)}`;

const ACC_KEYS = ['turns', 'input', 'cacheRead', 'cacheWrite', 'output', 'thinking', 'toolCalls', 'userMsgs', 'sidechainTurns', 'sidechainTotal', 'toolResultTokens', 'dupSkipped'];
const PER_MODEL_KEYS = ['input', 'cacheRead', 'cacheWrite', 'output'];

function sumAcc(list) {
  const s = emptyAcc();
  s.readErrors = 0;
  for (const a of list) {
    s.readErrors += a.readErrors || 0;
    for (const key of ACC_KEYS) {
      s[key] += a[key] || 0;
    }
    for (const [m, c] of Object.entries(a.models || {})) s.models[m] = (s.models[m] || 0) + c;
    for (const [t, c] of Object.entries(a.tools || {})) s.tools[t] = (s.tools[t] || 0) + c;
    for (const [m, u] of Object.entries(a.perModel || {})) {
      const pm = (s.perModel[m] ||= { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
      for (const key of PER_MODEL_KEYS) pm[key] += u[key] || 0;
    }
    for (const [name, g] of Object.entries(a.byAgent || {})) {
      const t = (s.byAgent[name] ||= emptyAgent());
      for (const key of ['turns', 'input', 'cacheRead', 'cacheWrite', 'output', 'thinking']) t[key] += g[key] || 0;
      for (const [m, u] of Object.entries(g.perModel || {})) {
        const pm = (t.perModel[m] ||= { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
        for (const key of PER_MODEL_KEYS) pm[key] += u[key] || 0;
      }
    }
  }
  return s;
}

/** Per-agent spend, worst first. Only sidechain turns have an agent. */
function printByAgent(a) {
  const rows = Object.entries(a.byAgent || {});
  if (!rows.length) {
    console.log(a.readErrors
      ? '\nno subagent turns could be measured (read errors occurred)'
      : '\nno subagent turns in this window');
    return;
  }
  rows.sort((x, y) => total(y[1]) - total(x[1]));
  console.log(`\n${'agent'.padEnd(28)} ${'total'.padStart(8)} ${'in(eff)'.padStart(8)} ${'out'.padStart(7)} ${'turns'.padStart(5)} ${'/turn'.padStart(7)}`);
  for (const [name, g] of rows) {
    const c = allModelsPriced(g) ? cost(g) : null;
    console.log(`${name.slice(0, 28).padEnd(28)} ${k(total(g)).padStart(8)} ${k(effIn(g)).padStart(8)} ${k(g.output).padStart(7)} ${String(g.turns).padStart(5)} ${k(perTurn(g)).padStart(7)}${c === null ? '' : ('  $' + c.toFixed(2)).padStart(9)}`);
  }
  const unnamed = rows.filter(([n]) => n === 'unnamed' || n.startsWith('unnamed:'));
  if (unnamed.length) {
    const share = Math.round((100 * unnamed.reduce((s, [, g]) => s + total(g), 0)) / Math.max(1, rows.reduce((s, [, g]) => s + total(g), 0)));
    console.log(`\n${share}% of subagent tokens are on lines with no agent name in the log (spawn IDs are shown when available).`);
    console.log('Attribute those with /usage in session; this file cannot name them.');
  }
}

/**
 * What one session added between two baselines.
 *
 * A baseline row is the session's running total at snapshot time, so a session
 * open in both snapshots carries every token from baseline A inside baseline B.
 * Summing B raw therefore counts A's work twice and reports the newer setup as
 * a large regression no matter what it did. `perModel` is subtracted the same
 * way, so the $ column prices only the added work -- miss that and the dollars
 * stay cumulative while the token columns go incremental, which is worse than
 * either being wrong alone.
 *
 * Clamped at zero: a rotated or truncated log can shrink between snapshots, and
 * negative tokens would show up as a negative cost.
 *
 * The clamp is applied per key, including inside `perModel`, so after a reset
 * the dollar column and the token columns are each individually non-negative
 * but no longer derived from the same arithmetic. That divergence is reported
 * rather than hidden: a session whose totals went backwards is flagged, because
 * silently showing a `$` figure that does not match the tokens beside it is
 * worse than showing neither.
 */
function subAcc(b, a) {
  if (!a) return b;
  const d = emptyAcc();
  d.shrank = ACC_KEYS.some((key) => (b[key] || 0) < (a[key] || 0));
  for (const key of ACC_KEYS) d[key] = Math.max(0, (b[key] || 0) - (a[key] || 0));
  for (const [name, g] of Object.entries(b.byAgent || {})) {
    const ag = a.byAgent && Object.hasOwn(a.byAgent, name) ? a.byAgent[name] : {};
    const t = (d.byAgent[name] ||= emptyAgent());
    for (const key of ['turns', 'input', 'cacheRead', 'cacheWrite', 'output', 'thinking']) {
      t[key] = Math.max(0, (g[key] || 0) - (ag[key] || 0));
    }
    for (const [m, u] of Object.entries(g.perModel || {})) {
      const au = (ag.perModel || {})[m] || {};
      const pm = (t.perModel[m] ||= { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
      for (const key of PER_MODEL_KEYS) pm[key] = Math.max(0, (u[key] || 0) - (au[key] || 0));
    }
  }
  for (const [m, c] of Object.entries(b.models || {})) d.models[m] = Math.max(0, c - ((a.models || {})[m] || 0));
  for (const [t, c] of Object.entries(b.tools || {})) d.tools[t] = Math.max(0, c - ((a.tools || {})[t] || 0));
  for (const [m, u] of Object.entries(b.perModel || {})) {
    const au = (a.perModel || {})[m] || {};
    const pm = (d.perModel[m] ||= { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
    for (const key of PER_MODEL_KEYS) pm[key] = Math.max(0, (u[key] || 0) - (au[key] || 0));
  }
  for (const [m, au] of Object.entries(a.perModel || {})) {
    const bu = (b.perModel || {})[m];
    if (!bu || PER_MODEL_KEYS.some((k) => (bu[k] || 0) < (au[k] || 0))) {
      d.shrank = true;
      break;
    }
  }
  const modelTotals = Object.values(d.perModel);
  if (modelTotals.length && PER_MODEL_KEYS.some((k) => modelTotals.reduce((s, u) => s + (u[k] || 0), 0) !== d[k])) {
    d.shrank = true;
    d.perModel = {};
  }
  return d;
}

function ratios(a) {
  const cacheHit = a.cacheRead / Math.max(1, a.cacheRead + a.cacheWrite + a.input);
  return {
    cacheReadShare: cacheHit,
    outputPerTurn: Math.round(a.output / Math.max(1, a.turns)),
    thinkingShare: a.thinking / Math.max(1, a.output),
    effInputPerTurn: Math.round(effIn(a) / Math.max(1, a.turns)),
  };
}
function printRatios(a) {
  const r = ratios(a);
  console.log(`\ncache read share: ${(r.cacheReadShare * 100).toFixed(1)}%${r.cacheReadShare < 0.8 ? '  <- under 80%: low cache reuse; check for cold starts or prompt-prefix changes' : ''}`);
  console.log(`output/turn: ${n(r.outputPerTurn)}  |  thinking share of output: ${(r.thinkingShare * 100).toFixed(1)}%${r.thinkingShare > 0.35 ? '  <- over 35%, effort is likely too high' : ''}`);
  console.log(`eff input/turn: ${n(r.effInputPerTurn)}  <- primary knob: context size per turn`);
  if (a.sidechainTurns) console.log(`subagent turns: ${a.sidechainTurns} (${k(a.sidechainTotal)} tokens; --main-only excludes them)`);
}

// ------------------------------------------------------------------ commands

function report() {
  let proj = flag('project');
  const exactProj = proj === '.';
  if (exactProj) proj = slugForCwd();
  const since = parseSince(flag('since'));
  const top = num('top', 10);
  const mainOnly = has('main-only');

  const codex = has('codex');
  const hasProjectFlag = args.some((a) => a === '--project' || a.startsWith('--project='));
  // Codex rollout logs are not organised by project, so there is nothing to
  // filter on. Say so rather than accepting the flag and ignoring it, which
  // would silently report every project's usage as if it were one.
  if (codex && hasProjectFlag) fail('--project is not supported with --codex: Codex logs are not grouped by project');
  if (codex && mainOnly) fail('--main-only is not supported with --codex: Codex rollouts do not separate subagent turns');
  if (codex && has('by-agent')) fail('--by-agent is not supported with --codex: Codex rollouts do not separate subagent turns');
  if (mainOnly && has('by-agent')) fail('--main-only is not supported with --by-agent: --main-only excludes subagent turns');
  let discoveryErrors = 0;
  const scanned = (codex ? listCodexSessions(() => { discoveryErrors++; }) : listSessions(proj, () => { discoveryErrors++; }, exactProj))
    .filter((s) => !since || s.mtime >= since)          // cheap pre-filter on mtime
    .map((s) => ({ ...s, acc: codex ? scanCodex(s.file) : scan(s.file, { mainOnly }) }));
  const hasReadErrors = discoveryErrors > 0 || scanned.some((r) => r.acc.readErrors > 0);
  const rows = scanned
    .filter((s) => s.acc.turns > 0 && (!since || (s.acc.last ?? s.mtime) >= since))
    .sort((a, b) => total(b.acc) - total(a.acc));

  if (!rows.length) {
    if (has('json')) {
      console.log('[]');
    } else {
      const where = codex ? path.join(CODEX_HOME, 'sessions') : ROOT;
      console.log(`no sessions matched${proj && !codex ? ` project "${proj}"` : ''}${since ? ` since ${flag('since')}` : ''} in ${where}.`);
    }
    if (hasReadErrors) console.error('warning: one or more main or subagent log reads failed; totals may be incomplete.');
    return;
  }
  if (has('json')) {
    console.log(JSON.stringify(rows.map((r) => ({ project: r.project, id: r.id, ...r.acc })), null, 2));
    if (hasReadErrors) console.error('warning: one or more main or subagent log reads failed; totals may be incomplete.');
    return;
  }
  const sum = sumAcc(rows.map((r) => r.acc));
  sum.readErrors = hasReadErrors ? Math.max(1, sum.readErrors + discoveryErrors) : 0;
  const pricedAcc = (a) => (allModelsPriced(a) ? a : { ...a, perModel: {} });
  console.log(HEAD);
  for (const r of rows.slice(0, top)) console.log(fmtRow(label(r), pricedAcc(r.acc)));
  if (rows.length > top) console.log(`${`... ${rows.length - top} more`.padEnd(38)}`);
  console.log('-'.repeat(HEAD.length));
  console.log(fmtRow(`TOTAL (${rows.length} sessions)`, pricedAcc(sum)));
  printRatios(sum);
  if (codex) console.log('(Codex: turns counts usage updates; /turn and eff input/turn are per-request)');
  if (has('by-agent')) printByAgent(sum);
  if (cost(sum) === null) console.log(`\n(no prices in ${path.basename(RATES_FILE)} — tokens only. Fill it in for $ columns.)`);
  if (hasReadErrors) console.error('warning: one or more main or subagent log reads failed; totals may be incomplete.');
}

function sessionCmd() {
  const q = args[1] && !args[1].startsWith('--') ? args[1] : 'latest';
  let discoveryErrors = 0;
  const all = listSessions(null, () => { discoveryErrors++; });
  let s;
  let skippedUnreadable = 0;
  if (q === 'latest') {
    for (const cand of all.sort((a, b) => b.mtime - a.mtime)) {
      const acc = scan(cand.file);
      if (acc.turns > 0) { s = { ...cand, acc }; break; }
      if (acc.readErrors > 0) skippedUnreadable++;
    }
  } else {
    const match = all.find((x) => x.id.startsWith(q));
    if (match) s = { ...match, acc: scan(match.file) };
  }
  if (!s && q === 'latest' && (discoveryErrors > 0 || skippedUnreadable > 0)) {
    fail('cannot determine latest session: one or more logs could not be discovered or read');
  }
  if (!s) fail(`session not found: ${q}`);
  if (discoveryErrors > 0) {
    console.error('warning: one or more project session directories could not be listed; latest session may be incomplete or stale.');
  }
  if (skippedUnreadable > 0) {
    console.error(`warning: skipped ${skippedUnreadable} newer unreadable session(s); showing latest measurable session.`);
  }

  if (s.acc.readErrors) {
    console.error(`warning: ${s.acc.readErrors} log file(s) could not be read; session totals may be incomplete.`);
  }
  if (has('json')) { console.log(JSON.stringify({ project: s.project, id: s.id, file: s.file, ...s.acc }, null, 2)); return; }
  console.log(HEAD);
  console.log(fmtRow(label(s), s.acc));
  const tools = Object.entries(s.acc.tools).sort((a, b) => b[1] - a[1]);
  console.log('\nsession id: ' + s.id);
  console.log('tool calls: ' + (tools.map(([t, c]) => `${t}=${c}`).join(' ') || 'none'));
  console.log('models: ' + (Object.entries(s.acc.models).map(([m, c]) => `${m}=${c}`).join(' ') || 'none'));
  console.log(`user messages: ${s.acc.userMsgs}  |  tool results: ~${k(s.acc.toolResultTokens)} tokens`);
  if (s.acc.dupSkipped) console.log(`deduplicated usage records: ${s.acc.dupSkipped}`);
  printRatios(s.acc);
  if (has('by-agent')) printByAgent(s.acc);
}

function compare() {
  const [qa, qb] = [args[1], args[2]];
  if (!qa || !qb) fail('usage: compare <sessionA> <sessionB>');
  const all = listSessions(null);
  const find = (q) => {
    const m = all.find((x) => x.id.startsWith(q));
    if (!m) fail(`session not found: ${q}`);
    return { ...m, acc: scan(m.file) };
  };
  const A = find(qa), B = find(qb);
  if (A.acc.readErrors || B.acc.readErrors) fail('cannot compare incomplete session logs');
  const metrics = {
    total: total, effInput: effIn, output: (a) => a.output,
    thinking: (a) => a.thinking, perTurn: perTurn,
    outputPerTurn: (a) => Math.round(a.output / Math.max(1, a.turns)),
  };
  if (has('json')) {
    const out = { a: { id: A.id, ...A.acc }, b: { id: B.id, ...B.acc }, delta: {} };
    for (const [name, f] of Object.entries(metrics)) {
      const x = f(A.acc), y = f(B.acc);
      out.delta[name] = { a: x, b: y, pct: x === 0 ? null : (100 * (y - x)) / x };
    }
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  console.log(HEAD);
  console.log(fmtRow('A ' + label(A), A.acc));
  console.log(fmtRow('B ' + label(B), B.acc));
  console.log('');
  for (const [name, f] of Object.entries(metrics)) {
    const x = f(A.acc), y = f(B.acc);
    const pct = x === 0 ? 0 : (100 * (y - x)) / x;
    const verdict = Math.abs(pct) < 2 ? 'noise' : pct < 0 ? 'B cheaper' : 'B costlier';
    console.log(`${name.padEnd(14)} ${k(x).padStart(8)} -> ${k(y).padStart(8)}  ${(pct >= 0 ? '+' : '') + pct.toFixed(1)}%  ${verdict}`);
  }
  console.log('\nOne variable per run, fresh session each side. Record the result — including whether the task still succeeded — in bench/results.md.');
}

function baseline() {
  fs.mkdirSync(STATE, { recursive: true });
  const sub = args[1];
  const file = (l) => path.join(STATE, `baseline-${String(l).replace(/[^\w.-]/g, '_')}.json`);

  if (sub === 'save') {
    const lbl = args[2];
    if (!lbl) fail('usage: baseline save <label>');
    const startAt = Date.now();
    let discoveryErrors = 0;
    const rows = listSessions(null, () => { discoveryErrors++; }).map((s) => {
      const acc = scan(s.file);
      if (mtimeOf(s.file) !== s.mtime || s.mtime > startAt || (acc.last !== null && acc.last > startAt)) {
        acc.readErrors = (acc.readErrors || 0) + 1;
      }
      return { project: s.project, id: s.id, ...acc };
    }).filter((r) => r.turns > 0 || r.readErrors > 0);
    if (discoveryErrors > 0) fail('failed to list one or more project session directories; aborting baseline save.');
    fs.writeFileSync(file(lbl), JSON.stringify({ version: 2, at: startAt, label: lbl, rows }, null, 2));
    const agg = sumAcc(rows);
    const partialCount = rows.filter((r) => (r.readErrors || 0) > 0).length;
    console.log(`saved ${rows.length} sessions to ${file(lbl)}${partialCount ? ` (partial: ${partialCount} session(s) had readErrors)` : ''}`);
    console.log(HEAD); console.log(fmtRow(partialCount ? `${lbl} (partial)` : lbl, agg));
    if (partialCount) {
      console.error(`warning: baseline "${lbl}" is partial (${partialCount} session(s) had unreadable logs and will be excluded from diff).`);
    }
    return;
  }
  if (sub === 'list') {
    const files = safeReaddir(STATE).filter((f) => f.startsWith('baseline-'));
    if (!files.length) { console.log(`no baselines in ${STATE}`); return; }
    for (const f of files) {
      const d = JSON.parse(fs.readFileSync(path.join(STATE, f), 'utf8'));
      console.log(`${(d.label || f).padEnd(20)} ${new Date(d.at).toISOString().slice(0, 16)}  ${d.rows.length} sessions`);
    }
    return;
  }
  if (sub === 'diff') {
    const [la, lb] = [args[2], args[3]];
    if (!la || !lb) fail('usage: baseline diff <labelA> <labelB>');
    const load = (l) => {
      try { return JSON.parse(fs.readFileSync(file(l), 'utf8')); } catch { fail(`no baseline "${l}" (see: baseline list)`); }
    };
    const A = load(la), B = load(lb);
    if (typeof A.at === 'number' && typeof B.at === 'number' && B.at < A.at) {
      fail(`baseline "${lb}" is older than "${la}" — pass the earlier snapshot first: baseline diff ${lb} ${la}`);
    }
    const hasCompleteness = (s) => (s.version || 1) >= 2;
    if (!hasCompleteness(A) || !hasCompleteness(B)) {
      console.log(HEAD);
      console.log(fmtRow(`${la} (legacy)`, sumAcc(A.rows || [])));
      console.log(fmtRow(`${lb} (legacy)`, sumAcc(B.rows || [])));
      console.log(`\nwarning: legacy snapshot (${!hasCompleteness(A) ? la : lb}) lacks completeness tracking; interval subtraction skipped (re-save with "baseline save" for diff).`);
      return;
    }
    const key = (r) => `${r.project}/${r.id}`;
    const incomplete = new Set([...A.rows, ...B.rows].filter((r) => (r.readErrors || 0) > 0).map(key));
    const aRows = A.rows.filter((r) => !incomplete.has(key(r)));
    const bRows = B.rows.filter((r) => !incomplete.has(key(r)));
    const bKeys = new Set(B.rows.map(key));
    const missingInB = aRows.filter((r) => !bKeys.has(key(r))).length;
    const aRow = new Map(aRows.map((r) => [key(r), r]));
    const deltas = bRows.map((r) => subAcc(r, aRow.get(key(r))));
    const shrank = deltas.filter((r) => r.shrank).length;
    const zeroTurnChanged = deltas.filter((r) => r.turns === 0 && (r.input + r.cacheRead + r.cacheWrite + r.output + r.thinking) > 0).length;
    const added = deltas.filter((r) => !r.shrank && r.turns > 0);
    const hasPartialPrice = added.some((r) => (r.input + r.cacheRead + r.cacheWrite + r.output) > 0 && Object.keys(r.perModel).length === 0);
    const a = sumAcc(aRows), b = sumAcc(added);
    const aPriced = allModelsPriced(a) ? a : { ...a, perModel: {} };
    const allPriced = allModelsPriced(b);
    if (hasPartialPrice || !allPriced) b.perModel = {};
    const aLabel = incomplete.size ? `${la} (filtered)` : la;
    console.log(HEAD); console.log(fmtRow(aLabel, aPriced)); console.log(fmtRow(`${lb} (added since ${la})`, b));
    if (incomplete.size) {
      console.log(`\nexcluded ${incomplete.size} session(s) with readErrors > 0 in "${la}" or "${lb}" (incomplete snapshot; cannot measure added work).`);
    }
    if (missingInB) {
      console.log(`\n${missingInB} session(s) in "${la}" are missing from "${lb}" — interval is incomplete.`);
    }
    if (shrank) {
      console.log(`\n${shrank} session(s) report fewer tokens in "${lb}" than in "${la}" — a rotated,`);
      console.log('truncated or replaced log. Excluded from added-work totals (could not be compared).');
    }
    if (zeroTurnChanged) {
      console.log(`\n${zeroTurnChanged} session(s) changed token counts in "${lb}" with zero added turns — an`);
      console.log('incomparable or replaced log. Excluded from added-turn totals.');
    }
    if (!b.turns) {
      const gap = incomplete.size || missingInB || shrank || zeroTurnChanged;
      console.log(gap
        ? `\nno added turns could be measured between "${la}" and "${lb}" (incomplete interval).`
        : `\nno turns were added between "${la}" and "${lb}" -- nothing to compare.`);
      return;
    }
    const pct = (x, y) => x === 0 ? 'n/a' : `${(100 * (y - x)) / x >= 0 ? '+' : ''}${((100 * (y - x)) / x).toFixed(1)}%`;
    const cmpSuffix = incomplete.size ? ' (filtered)' : '';
    console.log(`\nper-turn total${cmpSuffix}: ${k(perTurn(a))} -> ${k(perTurn(b))} (${pct(perTurn(a), perTurn(b))})`);
    console.log(`eff input/turn${cmpSuffix}: ${k(ratios(a).effInputPerTurn)} -> ${k(ratios(b).effInputPerTurn)} (${pct(ratios(a).effInputPerTurn, ratios(b).effInputPerTurn)})`);
    console.log(`output/turn${cmpSuffix}:    ${k(ratios(a).outputPerTurn)} -> ${k(ratios(b).outputPerTurn)} (${pct(ratios(a).outputPerTurn, ratios(b).outputPerTurn)})`);
    if (incomplete.size) {
      console.log(`\nRow "${aLabel}" excludes ${incomplete.size} incomplete session(s) and is not the full "${la}" snapshot. Row "${lb} (added since ${la})" is only the`);
    } else {
      console.log(`\nRow "${la}" is everything up to that snapshot. Row "${lb} (added since ${la})" is only the`);
    }
    console.log(`work done after it, per session, so a session open in both is not counted twice.`);
    console.log('Baselines still cover every session in the window, so a change of workload moves these');
    console.log('numbers too. Trust `compare` on a repeated task more.');
    return;
  }
  fail('usage: baseline save <label> | baseline diff <a> <b> | baseline list');
}

function help() {
  console.log(`miser-bench — token accounting from Claude Code session logs

  report   [--project <slug|.>] [--since 7d] [--top 10] [--json] [--main-only] [--by-agent] [--codex]
  session  <sessionId|latest> [--json] [--by-agent]
  compare  <sessionA> <sessionB> [--json]
  baseline save <label> | baseline diff <a> <b> | baseline list

logs:  ${ROOT}
rates: ${RATES_FILE} ${fs.existsSync(RATES_FILE) ? '' : '(missing — tokens only)'}

--codex reads Codex rollout logs from $CODEX_HOME/sessions (default ~/.codex)
instead of Claude Code's. The report adds increases between cumulative usage snapshots.
It skips recognized copied fork usage and does not provide a per-agent split.

--by-agent splits subagent spend by agent name, so a build loop's phases and a
council's members can be priced separately. The name comes from the log's
attributionAgent field, which is missing on some lines; those are listed by
spawn id and their share of the total is reported, so a partial attribution
never reads as a complete one.

The number that matters is eff input/turn: the context sent with every request.`);
}

const table = { report, session: sessionCmd, compare, baseline, help };
if (has('help') || cmd === 'help' || args.includes('-h')) { help(); process.exit(0); }
if (!table[cmd]) fail(`unknown command: ${cmd} (try --help)`);
table[cmd]();
