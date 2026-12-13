#!/usr/bin/env node
/**
 * Pennywright repo audit — the maintainer's consistency check.
 *
 *   node tools/audit.mjs          # from the repo root
 *
 * Exits 0 when clean, 1 with a grouped report otherwise. Reports; fixes nothing.
 *
 * This repo is prose, not software: there is nothing to unit-test, because the
 * product is instructions a model reads. What CAN break is consistency — a skill
 * whose frontmatter name no longer matches its directory (it silently stops
 * loading), an agent that lost its model pin (it inherits the orchestrator's
 * Opus), a Codex agent with only half a pin (the unset half inherits the
 * parent's xhigh), a contract path that no longer resolves (the subagent spawns
 * anyway and runs with no contract at all), or an index that no longer lists
 * everything it claims to.
 *
 * Those are the failure modes this checks. They are all invisible at a glance
 * and all of them make the kit quietly worse rather than loudly broken.
 *
 * No dependencies. Node >= 18.
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const p = (...a) => path.join(ROOT, ...a);
// Files the audit walks are known to exist. Files it names by a fixed path may
// not, and a missing one is exactly what the audit exists to report -- so it
// must not die reading it. An unhandled ENOENT prints a Node stack trace
// instead of the grouped report, which reads as "the audit is broken" rather
// than "a file the plugin needs is gone", and nothing else is checked after it.
const missingFiles = [];
const oversizeFiles = [];
const readCache = new Map();

// Nothing this repo ships is remotely this big. The cap exists because CI runs
// the audit on pull-request content, so the input is attacker-controlled: a
// fork PR adding one 500 MB .md would otherwise be read in full by each of the
// six check sections that scan it, exhausting the runner or tripping the job
// timeout. A capped file is reported, not silently skipped.
const MAX_FILE_MB = 2;
const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
const MAX_CACHE_BYTES = 16 * 1024 * 1024;
let readCacheBytes = 0;

const read = (f) => {
  if (readCache.has(f)) return readCache.get(f);
  const src = readUncached(f);
  const bytes = Buffer.byteLength(src, 'utf8');
  if (readCacheBytes + bytes <= MAX_CACHE_BYTES) {
    readCache.set(f, src);
    readCacheBytes += bytes;
  }
  return src;
};

const readUncached = (f) => {
  try {
    // Check the size before pulling the bytes into a string.
    const { size } = fs.statSync(f);
    if (size > MAX_FILE_BYTES) {
      oversizeFiles.push(`${path.relative(ROOT, f).replace(/\\/g, '/')} (${Math.round(size / 1e6)} MB)`);
      return '';
    }
    return fs.readFileSync(f, 'utf8');
  } catch {
    // Report and return '' rather than throwing or returning null. Throwing
    // prints a Node stack trace instead of the grouped report, which reads as
    // "the audit is broken" rather than "a file the plugin needs is gone", and
    // stops every later check from running. Returning null would crash the
    // first `.matchAll` downstream. '' is safe everywhere, and the recorded
    // path keeps it from being a silent pass.
    missingFiles.push(path.relative(ROOT, f).replace(/\\/g, '/'));
    return '';
  }
};
const ls = (d) => (fs.existsSync(d) ? fs.readdirSync(d) : []);
const issues = [];
const seen = new Set();
/** Deduplicated: the same defect cited from three places is still one defect. */
const add = (cat, msg) => {
  const key = `${cat}\0${msg}`;
  if (seen.has(key)) return;
  seen.add(key);
  issues.push({ cat, msg });
};

if (!fs.existsSync(p('skills')) || !fs.existsSync(p('.claude-plugin'))) {
  console.error('error: run this from the Pennywright repo root.');
  process.exit(2);
}

/** Minimal YAML-ish frontmatter parser. Handles `key: value` and folded blocks. */
function fm(src) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src);
  if (!m) return null;
  const o = {};
  let k = null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$/.exec(line);
    if (kv) { k = kv[1]; o[k] = kv[2]; }
    else if (k && /^\s+\S/.test(line)) o[k] = `${o[k]} ${line.trim()}`.trim();
  }
  return o;
}

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'tokenmiser', 'target'].includes(e.name)) continue;
    const f = path.join(dir, e.name);
    e.isDirectory() ? walk(f, out) : out.push(f);
  }
  return out;
};
const ALL = walk(ROOT);
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
const DOCS = ALL.filter((x) => /\.(md|sample)$/.test(x));

// Split skills/ by what each entry actually is. A directory with no SKILL.md was
// previously filtered out and never reported: it ships in the plugin, loads
// nothing, and the only symptom is a skill that does not fire. Stray *files*
// (.DS_Store, a loose README) are inert, so they are ignored rather than flagged.
const SKILL_ENTRIES = fs.existsSync(p('skills'))
  ? fs.readdirSync(p('skills'), { withFileTypes: true })
  : [];
const SKILL_DIRS = SKILL_ENTRIES.filter((e) => e.isDirectory()).map((e) => e.name);
const SKILLS = SKILL_DIRS.filter((n) => fs.existsSync(p('skills', n, 'SKILL.md')));
const AGENTS = ls(p('agents')).filter((n) => n.endsWith('.md'));
const CMDS = ls(p('commands')).filter((n) => n.endsWith('.md'));
const CTOML = ls(p('codex', 'agents')).filter((n) => n.endsWith('.toml'));
const PILLARS = ['penny', 'penny-build', 'penny-craft', 'penny-design', 'penny-miser'];

// ------------------------------------------------------------------- 1. skills
// Five pillars, on purpose: every extra skill is a description paid for in every
// session. New knowledge goes in a pillar's references/, which cost nothing
// until read.
for (const d of SKILLS) if (!PILLARS.includes(d)) add('skill', `${d}: not a pillar — move it into a pillar's references/`);
for (const d of PILLARS) if (!SKILLS.includes(d)) add('skill', `${d}: pillar is missing`);
// A directory under skills/ with no SKILL.md ships and loads nothing.
for (const d of SKILL_DIRS) {
  if (!SKILLS.includes(d)) add('skill', `skills/${d}/: directory with no SKILL.md — it ships and loads nothing`);
}
for (const d of SKILLS) {
  const f = fm(read(p('skills', d, 'SKILL.md')));
  if (!f) { add('skill', `${d}: no frontmatter`); continue; }
  if (f.name !== d) add('skill', `${d}: frontmatter name="${f.name}" != directory (it will not load)`);
  if (!f.description) { add('skill', `${d}: no description`); continue; }
  for (const k of Object.keys(f)) {
    if (!['name', 'description', 'allowed-tools', 'license'].includes(k)) add('skill', `${d}: unknown frontmatter key "${k}"`);
  }
  // The description is the only part loaded every session: it is both the
  // routing signal and the standing cost.
  if (f.description.length < 60) add('skill', `${d}: description too short to route on`);
  if (f.description.length > 1400) add('skill', `${d}: description is an outsized per-session cost`);
}

// ------------------------------------------------- 1a. trigger collisions
//
// A pillar's description is its routing signal: the quoted phrases are what the
// harness matches a request against. The same phrase in two descriptions is a
// coin flip between pillars, and the user sees it as the kit randomly doing the
// wrong thing. Fix by rewording one of them, never by making a description
// longer -- it is loaded every session either way.
{
  const owner = new Map();
  for (const d of SKILLS) {
    const f = fm(read(p('skills', d, 'SKILL.md')));
    if (!f?.description) continue;
    const positive = f.description.split(/\bNOT\s+FOR\b/i)[0];
    for (const m of positive.matchAll(/"([^"]{3,})"/g)) {
      const phrase = m[1].trim().toLowerCase();
      if (owner.has(phrase) && owner.get(phrase) !== d) {
        add('trigger', `"${phrase}" is a trigger phrase in both ${owner.get(phrase)} and ${d} — routing risk`);
      } else {
        owner.set(phrase, d);
      }
    }
  }
}

// ------------------------------------------------------------------- 2. agents
const AGENT_FIELDS = new Set(['name', 'description', 'tools', 'disallowedTools', 'model', 'permissionMode',
  'maxTurns', 'autoCompactWindow', 'skills', 'mcpServers', 'hooks', 'memory', 'background',
  'omitClaudeMd', 'effort', 'isolation', 'color', 'initialPrompt', 'experimental']);
const COLORS = new Set(['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan']);
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const agentNames = new Set();

for (const a of AGENTS) {
  const f = fm(read(p('agents', a)));
  if (!f) { add('agent', `${a}: no frontmatter`); continue; }
  if (f.name !== a.replace(/\.md$/, '')) add('agent', `${a}: name="${f.name}" != filename`);
  if (agentNames.has(f.name)) add('agent', `duplicate agent name "${f.name}"`);
  agentNames.add(f.name);
  if (f.name?.includes(':')) add('agent', `${a}: ":" is reserved for plugin-scoped ids`);
  for (const k of Object.keys(f)) if (!AGENT_FIELDS.has(k)) add('agent', `${a}: field "${k}" is not in the subagent schema`);

  if (!f.model) add('agent', `${a}: no model pin — it inherits the orchestrator's Opus`);
  else if (!['sonnet', 'haiku'].includes(f.model)) add('agent', `${a}: model="${f.model}" (policy allows sonnet|haiku only)`);
  // Effort levels are model-dependent; the haiku alias has pointed at models
  // that reject the parameter, so omitting it keeps the agent launchable.
  if (f.model === 'haiku' && f.effort) add('agent', `${a}: haiku must not set effort (="${f.effort}")`);
  if (f.model === 'sonnet' && !f.effort) add('agent', `${a}: sonnet without effort resolves from a lower-priority source`);
  if (f.effort && !EFFORTS.includes(f.effort)) add('agent', `${a}: invalid effort "${f.effort}"`);
  if (!f.maxTurns) add('agent', `${a}: no maxTurns — a looping agent bills every turn at full context`);
  else if (!/^\d+$/.test(f.maxTurns) || +f.maxTurns < 1 || +f.maxTurns > 100) add('agent', `${a}: implausible maxTurns "${f.maxTurns}"`);
  if (!f.tools) add('agent', `${a}: no tools allowlist — the allowlist is the token budget`);
  if (f.color && !COLORS.has(f.color)) add('agent', `${a}: invalid color "${f.color}"`);
  if (f.omitClaudeMd && !['true', 'false'].includes(f.omitClaudeMd)) add('agent', `${a}: omitClaudeMd must be true|false`);
}

// scout-agent is spawned speculatively; its brief is the only thing bounding it,
// so it must be structurally incapable of editing.
{
  const f = fm(read(p('agents', 'scout-agent.md')));
  if (f && /\bWrite\b|\bEdit\b/.test(f.tools || '')) add('agent', `scout-agent: tools include a write tool (${f.tools})`);
}

// ----------------------------------------------------------------- 3. commands
const CMD_FIELDS = new Set(['description', 'argument-hint', 'allowed-tools', 'model', 'disable-model-invocation', 'name']);
for (const c of CMDS) {
  const src = read(p('commands', c));
  const f = fm(src);
  if (!f) { add('command', `${c}: no frontmatter`); continue; }
  if (!f.description) add('command', `${c}: no description`);
  for (const k of Object.keys(f)) if (!CMD_FIELDS.has(k)) add('command', `${c}: field "${k}" is not a command field`);
  // Commands that take input must interpolate it.
  if (f['argument-hint'] && !/\$ARGUMENTS/.test(src)) add('command', `${c}: declares argument-hint but never uses $ARGUMENTS`);
  for (const m of src.matchAll(/`([a-z][a-z-]*)`\s+skill/g)) {
    if (!SKILLS.includes(m[1])) add('command', `${c}: references missing skill "${m[1]}"`);
  }
  for (const m of src.matchAll(/`([a-z-]+-agent)`/g)) {
    if (!agentNames.has(m[1])) add('command', `${c}: references missing agent "${m[1]}"`);
  }
}

// Each agent's pins must match the tier its role belongs to. Adding an agent
// means adding it here — the audit says so rather than passing silently.
const TIER_OF = {
  'plan-agent': 'judgment', 'review-agent': 'judgment', 'council-architect': 'judgment',
  'council-skeptic': 'judgment', 'council-referee': 'judgment',
  'test-agent': 'craft', 'implement-agent': 'craft', 'verify-agent': 'craft',
  'improve-agent': 'craft', 'council-pragmatist': 'craft',
  'remember-agent': 'hands', 'scout-agent': 'hands',
  'council-operator': 'hands', 'council-economist': 'hands',
};

// ------------------------------------------------------------- 4. codex agents
const codexNames = new Set();
const POLICY_SRC = read(p('skills', 'penny', 'references', 'model-policy.md'));

// Read the Codex tier pairs out of model-policy.md rather than hardcoding them.
// model-policy.md is the single source of truth for models and effort, so a
// duplicate list here would let the two drift and the audit would defend the
// stale copy. Columns: | Tier | Model | model_reasoning_effort |
const CODEX_TIERS = (() => {
  const section = POLICY_SRC.split(/^##\s+2\.\s+Codex/m)[1] || '';
  const out = Object.create(null);
  let inTable = false;
  for (const line of section.split(/\r?\n/)) {
    if (!/^\|/.test(line)) { if (inTable) break; continue; }
    const cells = line.split('|').slice(1, -1).map((c) => c.replace(/[`*]/g, '').trim());
    if (cells.length !== 3) { if (inTable) break; continue; }
    const [tier, model, effort] = cells;
    if (tier === 'Tier' && model === 'Model' && effort === 'model_reasoning_effort') { inTable = true; continue; }
    if (!inTable || /^-+$/.test(model)) continue;
    if (!tier || !model || !effort) continue;
    const tierKey = tier.toLowerCase().split(/[\s(]/)[0];
    out[tierKey] = { model, effort };
  }
  return out;
})();
if (!Object.keys(CODEX_TIERS).length) {
  add('tier', 'model-policy.md: could not parse the Codex tier table — every Codex pin is unchecked');
} else {
  for (const tier of new Set(Object.values(TIER_OF))) {
    if (!CODEX_TIERS[tier]) {
      add('tier', `model-policy.md: Codex tier table is missing row for "${tier}"`);
    }
  }
}
for (const t of CTOML) {
  const src = read(p('codex', 'agents', t));
  for (const k of ['name', 'description', 'developer_instructions']) {
    if (!new RegExp(`^${k}\\s*=`, 'm').test(src)) add('codex', `${t}: missing required field "${k}"`);
  }
  // The half-pin trap: Codex resolves model and effort independently, so a file
  // setting only `model` keeps an effort from the [agents] default or the parent.
  const hasM = /^model\s*=/m.test(src), hasE = /^model_reasoning_effort\s*=/m.test(src);
  if (hasM !== hasE) add('codex', `${t}: half-pinned — sets ${hasM ? 'model' : 'effort'} but not the other`);
  if (!hasM) add('codex', `${t}: no model pin`);
  if ((src.match(/"""/g) || []).length % 2) add('codex', `${t}: unbalanced """ block`);

  const strVal = (key) => {
    const m = new RegExp(`^${key}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`, 'm').exec(src);
    return m ? (m[1] ?? m[2]) : undefined;
  };
  const nm = strVal('name');
  if (!nm) add('codex', `${t}: unparseable name`);
  else { if (codexNames.has(nm)) add('codex', `duplicate codex agent name "${nm}"`); codexNames.add(nm); }

  const mdl = strVal('model');
  const eff = strVal('model_reasoning_effort');
  if (hasM && !mdl) add('tier', `codex/${t}: unparseable model pin`);
  if (hasE && !eff) add('tier', `codex/${t}: unparseable model_reasoning_effort pin`);
  const tier = TIER_OF[t.replace(/\.toml$/, '')];
  if (!tier) {
    add('tier', `codex/${t}: not in tools/audit.mjs TIER_OF — add it with its tier`);
  } else if (mdl && eff) {
    const want = CODEX_TIERS[tier];
    if (want && (mdl !== want.model || eff !== want.effort)) {
      add('tier', `codex/${t}: "${mdl}" + "${eff}" does not match ${tier} tier (${want.model} + ${want.effort})`);
    }
  }

  // TOML puts a bare key after a [table] header INSIDE that table, which would
  // silently reparent developer_instructions out of the agent definition.
  let sawTable = false, inStr = false;
  src.split(/\r?\n/).forEach((line, i) => {
    if ((line.match(/"""/g) || []).length % 2) inStr = !inStr;
    if (inStr) return;
    if (/^\s*\[/.test(line)) { sawTable = true; return; }
    if (sawTable && /^(name|description|developer_instructions|model|model_reasoning_effort)\s*=/.test(line)) {
      add('codex', `${t}:${i + 1}: agent-defining key after a [table] header — TOML reparents it`);
    }
  });
}

// ------------------------------------------------- 5. references and links
for (const f of DOCS) {
  const src = read(f);
  const dir = path.dirname(f);
  // Skill-relative paths resolve against the skill root, even from references/.
  const inSkill = /^skills\/[^/]+/.exec(rel(f));
  if (inSkill) {
    // Every directory a skill may ship a resource in. The list used to be just
    // references|templates|scripts, which is how `bench/results.md` survived in
    // penny-miser: the file existed only in the tokenmiser tree, so the
    // instruction told every user to record results in a file they did not
    // have, and no check looked at it. Adding a resource directory to a skill
    // means adding its name here.
    // `scripts/` and `hooks/` exist both inside a skill and at the repo root,
    // so a bare path can legitimately mean either. Flag it only when it
    // resolves in neither place.
    const RES = 'references|templates|scripts|examples|bench|assets|hooks';
    for (const m of src.matchAll(new RegExp(`\`((?:${RES})\\/[A-Za-z0-9_.\\-/]+\\.(?:md|py|ts|mjs|sh|json))\``, 'g'))) {
      if (!fs.existsSync(p(inSkill[0], m[1])) && !fs.existsSync(p(m[1]))) {
        add('ref', `${rel(f)}: missing ${m[1]} (not in the skill, not at the repo root)`);
      }
    }
    // Sibling-skill paths resolve against the file that names them.
    for (const m of src.matchAll(/`((?:\.\.\/)+(?!\.\.\/)[A-Za-z0-9_.\-/]+\.md)`/g)) {
      if (!fs.existsSync(path.join(dir, m[1]))) add('ref', `${rel(f)}: missing ${m[1]}`);
    }
  }
  // Skill-qualified paths: `penny-design/references/docs.md`. Neither the
  // skill-relative nor the repo-root check saw these, so a cross-pillar
  // pointer could name a file that was never written — the worst failure in
  // this design, because the agent spawns anyway and runs with no contract.
  // Both the bare form and the `../../` form agents use. An agent resolves it
  // against its `Contract file:` directory (skills/penny-build/references/), so
  // `../../penny-craft/...` lands in skills/. Without this, moving a cross-pillar
  // pointer to the resolvable form would take it out of every check.
  for (const m of src.matchAll(/`(?:\.\.\/\.\.\/|\$AGENT_KIT\/skills\/)?(penny(?:-[a-z]+)?)\/((?:references|templates|scripts|examples)\/[A-Za-z0-9_.\-/]+\.(?:md|py|ts|mjs|sh|json))`/g)) {
    if (!fs.existsSync(p('skills', m[1], m[2]))) add('ref', `${rel(f)}: missing skills/${m[1]}/${m[2]}`);
  }
  // A cross-pillar pointer needs an anchor, or it is read as a path under the
  // naming file's own directory and resolves to nothing. Claude agents anchor on
  // the `Contract file:` directory, so `../../`. Codex agents get no contract
  // path at all and their skills install to a different root, so they anchor on
  // `$AGENT_KIT/skills/`.
  if (/^agents\//.test(rel(f))) {
    for (const m of src.matchAll(/(?<!\/)`(penny(?:-[a-z]+)?)\/(?:references|templates|scripts|examples)\//g)) {
      add('ref', `${rel(f)}: \`${m[1]}/…\` needs \`../../${m[1]}/…\` to resolve from the contract file`);
    }
  }
  // Repo-root-relative paths quoted in backticks.
  for (const m of src.matchAll(/`((?:skills|agents|commands|codex|scripts|hooks|reference|tools)\/[A-Za-z0-9_.\-/]*\.(?:md|mjs|sh|py|json|toml|sample))`/g)) {
    const local = inSkill && fs.existsSync(p(inSkill[0], m[1]));
    if (!local && !fs.existsSync(p(m[1]))) add('ref', `${rel(f)}: missing path ${m[1]}`);
  }
  // Markdown links to local files.
  for (const m of src.matchAll(/\]\((?!https?:|#|mailto:)([^)]+)\)/g)) {
    const target = m[1].split('#')[0];
    if (target && !fs.existsSync(path.join(dir, target))) add('link', `${rel(f)}: broken link ${target}`);
  }
  // Agent names mentioned in prose must exist.
  for (const m of src.matchAll(/`(council-[a-z]+|[a-z]+-agent)`/g)) {
    if (!agentNames.has(m[1])) add('nameref', `${rel(f)}: unknown agent \`${m[1]}\``);
  }
  for (const m of src.matchAll(/`(council_[a-z]+|[a-z]+_agent)`/g)) {
    if (!codexNames.has(m[1])) add('nameref', `${rel(f)}: unknown codex agent \`${m[1]}\``);
  }
  // Slash references must be a real command or skill.
  for (const m of src.matchAll(/`\/(penny[a-z-]*)[` ]/g)) {
    if (!CMDS.includes(`${m[1]}.md`) && !SKILLS.includes(m[1])) {
      add('nameref', `${rel(f)}: /${m[1]} is neither a command nor a skill`);
    }
  }
}

// ------------------------------- 5a. references inside Codex agent bodies
//
// The scan above only walks .md and .sample, so every path quoted in a
// codex/agents/*.toml body went unchecked -- the same class of failure the
// markdown scan exists to prevent, on the half of the kit nobody runs locally.
//
// Codex agents get no `Contract file:` path and their skills install to a
// different root, so a cross-pillar pointer has to be anchored on
// `$AGENT_KIT/skills/`. A bare or `../../` path resolves to nothing there.
for (const t of CTOML) {
  const src = read(p('codex', 'agents', t));
  for (const m of src.matchAll(/`\$AGENT_KIT\/skills\/(penny(?:-[a-z]+)?)\/((?:references|templates|scripts|examples)\/[A-Za-z0-9_.\-/]+\.(?:md|py|ts|mjs|sh|json))`/g)) {
    if (!fs.existsSync(p('skills', m[1], m[2]))) add('ref', `codex/agents/${t}: missing skills/${m[1]}/${m[2]}`);
  }
  for (const m of src.matchAll(/`(?:\.\.\/\.\.\/)?(penny(?:-[a-z]+)?)\/(?:references|templates|scripts|examples)\//g)) {
    add('ref', `codex/agents/${t}: \`${m[1]}/…\` needs \`$AGENT_KIT/skills/${m[1]}/…\` — Codex supplies no contract path`);
  }
}

// --------------------------------------------------- 6. README anchors
{
  const src = read(p('README.md'));
  const slugs = new Set();
  for (const m of src.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    slugs.add(m[1].trim().toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-'));
  }
  for (const m of src.matchAll(/\]\(#([a-z0-9-]+)\)/g)) {
    if (!slugs.has(m[1])) add('anchor', `README.md: table-of-contents link #${m[1]} matches no heading`);
  }
}

// ------------------------------------------- 7. tier coherence across documents
{
  // Parse the Claude tier table only — the Codex table has three columns.
  // Columns: | Tier | Who | Model | Effort | [Why] |
  //
  // The split used to be /###\s+Codex/, which matched nothing: the Codex
  // heading is `## 2. Codex` and the table under it is preceded by a bare
  // `### Tiers`. The whole file was therefore scanned, and only the 3-cell
  // column count kept the Codex rows out by accident.
  const rows = (txt) => {
    const claudeOnly = txt.split(/^##\s+2\.\s+Codex/m)[0];
    const clean = (c) => c.replace(/[`*]/g, '').replace(/\(unset\)|—|–/g, '').trim();
    const out = Object.create(null);
    for (const line of claudeOnly.split(/\r?\n/)) {
      if (!/^\|/.test(line)) continue;
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cells.length < 4) continue;
      const tier = clean(cells[0]).toLowerCase();
      if (!['orchestrator', 'judgment', 'craft', 'hands'].includes(tier)) continue;
      out[tier] = { model: clean(cells[2]) || undefined, effort: clean(cells[3]) || undefined };
    }
    return out;
  };
  const policy = rows(read(p('skills', 'penny', 'references', 'model-policy.md')));
  const readme = rows(read(p('README.md')));

  for (const tier of ['orchestrator', 'judgment', 'craft', 'hands']) {
    if (!policy[tier]) { add('tier', `model-policy.md: no "${tier}" row found`); continue; }
    if (!readme[tier]) { add('tier', `README.md: no "${tier}" row found`); continue; }
    if (policy[tier].model !== readme[tier].model) {
      add('tier', `${tier}: model differs — policy=${policy[tier].model} README=${readme[tier].model}`);
    }
    if ((policy[tier].effort || '') !== (readme[tier].effort || '')) {
      add('tier', `${tier}: effort differs — policy=${policy[tier].effort || '(unset)'} README=${readme[tier].effort || '(unset)'}`);
    }
  }

  for (const a of AGENTS) {
    const f = fm(read(p('agents', a)));
    const tier = TIER_OF[f?.name];
    if (!tier) { add('tier', `${a}: not in tools/audit.mjs TIER_OF — add it with its tier`); continue; }
    const want = policy[tier];
    if (!want) continue;
    if (f.model !== want.model) add('tier', `${a}: model=${f.model} but the ${tier} tier is ${want.model}`);
    if ((f.effort || undefined) !== (want.effort || undefined)) {
      add('tier', `${a}: effort=${f.effort || '(unset)'} but the ${tier} tier is ${want.effort || '(unset)'}`);
    }
  }
}

// --------------------------------------------------- 8. index completeness
{
  // Every agent must be reachable: named by some skill or command.
  const haystack = [...SKILLS.flatMap((s) => walk(p('skills', s))), ...CMDS.map((c) => p('commands', c))]
    .filter((f) => f.endsWith('.md')).map(read).join('\n');
  for (const n of agentNames) {
    if (!haystack.includes(n)) add('orphan', `agent "${n}" is never referenced by any skill or command`);
  }
  // Every reference must be reachable **from the pillar's entrypoint**. Any
  // sibling used to satisfy this, so two new references naming each other both
  // passed while neither was reachable from SKILL.md — which is the only file
  // an agent is guaranteed to read.
  for (const d of SKILLS) {
    const entry = read(p('skills', d, 'SKILL.md')).replace(/<!--[\s\S]*?-->/g, '');
    const entryRefs = new Set([...entry.matchAll(/\b(references\/[A-Za-z0-9_.\-/]+\.md)\b/g)].map((m) => m[1]));
    for (const r of ls(p('skills', d, 'references'))) {
      if (!entryRefs.has(`references/${r}`)) {
        add('orphan', `skills/${d}/references/${r} is not named in ${d}/SKILL.md — nothing routes to it`);
      }
    }
  }
  const readme = read(p('README.md'));
  for (const d of SKILLS) if (!readme.includes(`\`${d}\``)) add('index', `README does not list ${d}`);
  // Every command must appear in the kit's help index.
  const kit = read(p('skills', 'penny', 'references', 'kit.md'));
  for (const c of CMDS) {
    const n = c.replace(/\.md$/, '');
    if (!kit.includes(`/${n}`)) add('index', `kit.md help does not list /${n}`);
  }
}

// ------------------------------------------------------- 9. documented counts
{
  const kit = read(p('skills', 'penny', 'references', 'kit.md'));
  const doc = read(p('skills', 'penny', 'references', 'doctor-checks.md'));
  const expectedCell = (id) => (doc.match(new RegExp(`\\| ${id} \\|.*`))?.[0] || '').split('|')[3]?.trim() || '';
  const leadingInt = (cell) => {
    const m = /^(\d+)\b/.exec(cell);
    return m ? Number(m[1]) : null;
  };
  if (leadingInt(expectedCell('B11')) !== SKILLS.length) add('count', `doctor-checks B11 != ${SKILLS.length} skills`);
  if (leadingInt(expectedCell('B10')) !== AGENTS.length) add('count', `doctor-checks B10 != ${AGENTS.length} agents`);
  if (leadingInt(expectedCell('C6')) !== CTOML.length) add('count', `doctor-checks C6 != ${CTOML.length} codex agents`);

  // Counts stated in prose. A wrong count here is not cosmetic: it is how a
  // reader decides whether their install is complete, and how an agent decides
  // whether it has found everything.
  const EXAMPLES = ls(p('skills', 'penny-build', 'examples')).filter((n) => n.endsWith('.spec.ts'));
  const TOPICS = ls(p('skills', 'penny-miser', 'references')).filter((n) => n.endsWith('.md'));
  const counted = [
    ['README.md', read(p('README.md'))],
    ['AGENTS.md', read(p('AGENTS.md'))],
    ['kit.md', kit],
  ];
  for (const [name, src] of counted) {
    for (const [n, noun, re] of [
      // Match explicit inventory totals/fields rather than ordinary prose
      // like "Start 2 agents" or "Try 2 commands".
      [AGENTS.length, 'agents', /(?:skills\s+\d+\s*\|\s*agents\s+(\d+)|(\d+)\s+(?:Claude\s+)?subagents?\s+definitions?)\b/g],
      [CMDS.length, 'commands', /(?:agents\s+\d+\s*\|\s*commands\s+(\d+)|(\d+)\s+(?:slash\s+commands?|command\s+listings?))\b/g],
      [EXAMPLES.length, 'examples', /(\d+)\s+Playwright\s+examples?\b/g],
      [TOPICS.length, 'topics', /(\d+)\s+penny-miser\s+topics?\b/g],
    ]) {
      for (const m of src.matchAll(re)) {
        const val = +(m[1] ?? m[2]);
        if (val !== n) add('count', `${name}: says "${m[0]}" but there are ${n} ${noun}`);
      }
    }
  }
  // penny-miser's own topic table has to list every reference it ships.
  const miser = read(p('skills', 'penny-miser', 'SKILL.md'));
  for (const t of TOPICS) {
    if (!miser.includes(`references/${t}`)) add('count', `penny-miser/SKILL.md does not list references/${t}`);
  }
  // Every example file must be named in the table that claims to list them.
  const pw = read(p('skills', 'penny-build', 'references', 'playwright.md'));
  for (const e of EXAMPLES) {
    if (!pw.includes(e)) add('count', `playwright.md does not list examples/${e}`);
  }
  for (const m of pw.matchAll(/`(\d\d-[a-z0-9-]+\.spec\.ts)`/g)) {
    if (!EXAMPLES.includes(m[1])) add('count', `playwright.md lists examples/${m[1]}, which does not exist`);
  }
  if (EXAMPLES.some((e) => !/^\d\d-/.test(e))) {
    add('count', 'examples/ has a spec that is not named NN-*.spec.ts — the table orders them by that prefix');
  }
}

// -------------------------------------- 9a. argument-hint modes must be real
// A hint is a contract with the user: every mode it offers has to lead
// somewhere. A mode with nothing behind it makes the agent read the whole skill
// and guess, which is the opposite of what the hint is for.
{
  const hintModes = (cmd) => {
    const f = fm(read(p('commands', cmd)));
    const bracket = /\[([^\]]+)\]/.exec(f?.['argument-hint'] || '');
    if (!bracket) return [];
    const modes = bracket[1].split('|').map((s) => s.trim());
    if (modes.some((s) => !/^[a-z0-9-]+$/.test(s))) {
      add('mode', `/${cmd.replace(/\.md$/, '')} hint has malformed mode list "${bracket[0]}"`);
      return [];
    }
    return modes;
  };
  // penny-miser: one reference file per topic.
  for (const mode of hintModes('penny-miser.md')) {
    if (!fs.existsSync(p('skills', 'penny-miser', 'references', `${mode}.md`))) {
      add('mode', `/penny-miser hint offers "${mode}" but skills/penny-miser/references/${mode}.md does not exist`);
    }
  }
  // penny-craft and penny-design: modes are rows in the skill's own table.
  for (const [cmd, skill] of [['penny-craft.md', 'penny-craft'], ['penny-design.md', 'penny-design']]) {
    const src = read(p('skills', skill, 'SKILL.md'));
    for (const mode of hintModes(cmd)) {
      if (!new RegExp(`^\\|(?:[^|]*\\|)?\\s*\`${mode}\`\\s*\\|`, 'm').test(src)) {
        add('mode', `/${cmd.replace(/\.md$/, '')} hint offers "${mode}" but ${skill}/SKILL.md has no mode row for \`${mode}\``);
      }
    }
  }
}

// ------------------------------------ 9c. Claude/Codex instruction drift
//
// Mirror parity (9b) proves the file exists. This proves it still says the same
// things. The two sides are edited separately, so the usual failure is a cap
// tightened or a prohibition added on one platform only -- and the symptom is
// an agent that behaves correctly on Claude and badly on Codex, which nobody
// notices until they switch.
//
// Only the two kinds of statement where a mismatch changes behaviour are
// compared: numeric caps and "Never"/"Do not" prohibitions. Prose wording is
// expected to differ, since Codex takes plain text and Claude takes markdown.
//
// A real platform difference is declared with `# codex-differs: <reason>` in
// the .toml, which exempts that file. Say why; an unexplained exemption is how
// this check stops meaning anything.
{
  const caps = (s) => {
    const out = new Set();
    for (const m of s.matchAll(/\b(head|tail|grep)\s+-[a-zA-Z]*\s*(\d+)/g)) out.add(`${m[1].toLowerCase()}:${m[2]}`);
    for (const m of s.matchAll(/\bNR<=(\d+)/g)) out.add(`awk:${m[1]}`);
    for (const m of s.matchAll(/\b(\d+)[-\s]+lines?\b/g)) out.add(`lines:${m[1]}`);
    for (const m of s.matchAll(/\b(\d+)\s+findings?\b/g)) out.add(`findings:${m[1]}`);
    // Word budgets drift as silently as line caps: raising one side's "400
    // words" to 4000 changes what the agent writes and nothing else notices.
    for (const m of s.matchAll(/\b(\d+)\s+words?\b/g)) out.add(`words:${m[1]}`);
    for (const m of s.matchAll(/\b(\d+)\s+turns?\b/g)) out.add(`turns:${m[1]}`);
    for (const m of s.matchAll(/\bat most (\d+)\b/g)) out.add(`atmost:${m[1]}`);
    return out;
  };
  // Verb parity on prose prohibitions, plus exact target when the target is a
  // backticked identifier/command (e.g. "Never read `credentials`" vs "Never
  // read `fixtures`"), since prose phrasing varies between Markdown and TOML.
  const bans = (s) => {
    const out = new Set();
    const clean = s.replace(/\*\*/g, '');
    for (const m of clean.matchAll(/\b(?:never|do\s+not|don't)\s+(?:`([^`]+)`|([a-z]+)(?:\s+`([^`]+)`)?)/gi)) {
      if (m[1]) {
        out.add(`cmd:${m[1].toLowerCase()}`);
      } else {
        const v = m[2].toLowerCase().replace(/s$/, '');
        // Past-tense / descriptive observations ("never touched", "never tested",
        // "do not sum", "never Met-by-assumption") are not prohibitions.
        if (['sum', 'tested', 'touched', 'met'].includes(v)) continue;
        out.add(m[3] ? `${v}:${m[3].toLowerCase()}` : v);
      }
    }
    return out;
  };
  for (const a of AGENTS) {
    const t = `${a.replace(/\.md$/, '')}.toml`;
    if (!CTOML.includes(t)) continue;                 // 9b already reported it
    const claude = read(p('agents', a));
    const codex = read(p('codex', 'agents', t));
    if (/^#[ \t]*codex-differs:[ \t]*\S/m.test(codex)) continue;
    const body = (s) => {
      const m = s.match(/developer_instructions\s*=\s*"""([\s\S]*?)"""/);
      if (m) return m[1];
      return s.replace(/^---[\s\S]*?^---/m, '');
    };
    const [cc, xc] = [caps(body(claude)), caps(body(codex))];
    for (const c of cc) {
      if (!xc.has(c)) add('drift', `codex/agents/${t}: missing cap ${c} from agents/${a}`);
    }
    for (const c of xc) {
      if (!cc.has(c)) add('drift', `agents/${a}: missing cap ${c} from codex/agents/${t}`);
    }
    const [cb, xb] = [bans(body(claude)), bans(body(codex))];
    for (const b of cb) {
      if (!xb.has(b)) add('drift', `codex/agents/${t}: missing prohibition "${b}" from agents/${a}`);
    }
    for (const b of xb) {
      if (!cb.has(b)) add('drift', `agents/${a}: missing prohibition "${b}" from codex/agents/${t}`);
    }
  }
}

// ------------------------------------------------ 9b. Codex mirror parity
// Every Claude agent has a Codex twin and vice versa. A missing mirror is
// invisible on the platform you are not using: the orchestrator spawns an agent
// that does not exist there and the phase runs with no contract at all.
{
  const toCodex = (n) => `${n.replace(/\.md$/, '')}.toml`;
  for (const a of AGENTS) {
    if (!CTOML.includes(toCodex(a))) add('mirror', `agents/${a} has no codex/agents/${toCodex(a)}`);
  }
  for (const t of CTOML) {
    const claude = `${t.replace(/\.toml$/, '')}.md`;
    if (!AGENTS.includes(claude)) add('mirror', `codex/agents/${t} has no agents/${claude}`);
  }
}

// ----------------------------------------------------- 10. manifests and data
for (const j of ['.claude-plugin/plugin.json', '.claude-plugin/marketplace.json', 'scripts/rates.json']) {
  if (!fs.existsSync(p(j))) { add('json', `${j} missing`); continue; }
  try { JSON.parse(read(p(j))); } catch (e) { add('json', `${j} is invalid JSON: ${e.message}`); }
}
try {
  const plug = JSON.parse(read(p('.claude-plugin', 'plugin.json')));
  const mkt = JSON.parse(read(p('.claude-plugin', 'marketplace.json')));
  if (plug.name !== 'pennywright') add('json', `plugin.json name="${plug.name}"`);
  if (mkt.plugins?.[0]?.name !== 'pennywright') add('json', `marketplace plugin name="${mkt.plugins?.[0]?.name}"`);
  if (mkt.plugins?.[0]?.source !== './') add('json', `marketplace source="${mkt.plugins?.[0]?.source}"`);
} catch { /* reported above */ }

for (const f of ['scripts/context-report.sh', 'scripts/miser-bench.mjs', 'hooks/filter-tool-output.py', 'scripts/rates.json']) {
  if (!fs.existsSync(p(f))) { add('substrate', `${f} missing — a skill invokes it`); continue; }
  const fSize = fs.statSync(p(f)).size;
  if (!fSize) { add('substrate', `${f} is empty`); continue; }
  const tm = p('tokenmiser', f);
  if (!fs.existsSync(tm)) { add('substrate', `${f} missing from tokenmiser/${f}`); continue; }
  const tmSize = fs.statSync(tm).size;
  if (fSize > MAX_FILE_BYTES || tmSize > MAX_FILE_BYTES) {
    if (fSize > MAX_FILE_BYTES) oversizeFiles.push(`${f} (${(fSize / 1024 / 1024).toFixed(1)} MB)`);
    if (tmSize > MAX_FILE_BYTES) oversizeFiles.push(`tokenmiser/${f} (${(tmSize / 1024 / 1024).toFixed(1)} MB)`);
    continue;
  }
  try {
    if (!fs.readFileSync(p(f)).equals(fs.readFileSync(tm))) {
      add('substrate', `${f} drifted from tokenmiser/${f}`);
    }
  } catch (e) {
    add('substrate', `${f} comparison failed: ${e.message}`);
  }
}
if (!fs.existsSync(p('skills/penny-craft/references/guard.md'))) {
  add('substrate', 'skills/penny-craft/references/guard.md missing');
}

// --------------------------------------------------------- 11. codex samples
{
  const cfg = read(p('codex', 'config.toml.sample'));
  const ag = read(p('codex', 'AGENTS.md.sample'));
  for (const nm of codexNames) if (!ag.includes(nm)) add('codex', `AGENTS.md.sample never mentions agent "${nm}"`);
  if (!/\[agents\]/.test(cfg)) add('codex', 'config.toml.sample has no [agents] block');
  if (!/model_reasoning_effort/.test(cfg)) add('codex', 'config.toml.sample never sets model_reasoning_effort');
}

// ------------------------------------------------------- 12. stale identifiers
const STALE = [
  [/\bagentic-app-loop\b/, 'pre-rename repo/product name'],
  [/\bagent-kit\b/, 'pre-rename skill name'],
  [/`build-app`/, 'pre-rename skill name'],
  [/\/kit-(setup|doctor|help)\b/, 'pre-rename command name'],
  [/bin\/(penny|loop)\.mjs/, 'deleted installer'],
  [/npx (github:|tokenmiser)/, 'deleted install path'],
  [/`\/miser-[a-z]+\b/, 'skill merged into penny-miser'],
  [/\bskills\/(miser-|penny-(kit|council|playwright))/, 'skill merged into a pillar'],
  [/`penny-(kit|council|playwright)` skill/, 'skill merged into a pillar'],
  [/@authormark v1 -- do not remove/, 'removed watermark header'],
  [/\bAUTHORSHIP\.(json|log)\b/, 'deleted file'],
  [/\bREUSE\.toml\b/, 'deleted file'],
  [/\bponytail\b/i, 'deleted test suite'],
  [/\bantislop\b/i, 'deleted test suite'],
];
// .rs and .yml are in scope: the Rust port told users to run a command that no
// longer exists, and a workflow naming a deleted path fails only in CI, where
// the reason is buried in a log nobody reads until a PR is red.
for (const f of ALL.filter((x) => /\.(md|sample|toml|json|sh|py|mjs|rs|ya?ml)$/.test(x))) {
  if (rel(f) === 'tools/audit.mjs') continue;   // this file names them on purpose
  const src = read(f);
  for (const [re, why] of STALE) if (re.test(src)) add('stale', `${rel(f)}: ${re.source} (${why})`);
}

// -------------------------------------------------- 13. third-party paste guard
// "Pillars are written here." Fail on pasted third-party license/copyright
// markers in shipped skills, agents, commands, and Codex mirrors.
{
  const MARKERS = [
    /MIT License/,
    /Permission is hereby granted/,
    /Copyright \(c\)/,
    /^\s*(?:#|\/\/|\/\*|<!--)?\s*SPDX-License-Identifier:/m,
  ];
  const shipped = ALL.filter((x) => {
    const r = rel(x);
    return (
      (r.startsWith('skills/') && r.endsWith('.md')) ||
      (r.startsWith('agents/') && r.endsWith('.md')) ||
      (r.startsWith('commands/') && r.endsWith('.md')) ||
      (r.startsWith('codex/agents/') && r.endsWith('.toml'))
    );
  });
  for (const f of shipped) {
    const src = read(f);
    for (const re of MARKERS) {
      if (re.test(src)) add('third-party', `${rel(f)}: contains pasted third-party marker ${re.source}`);
    }
  }
}

// -------------------------------------------------------------- 13. hygiene
for (const f of ALL.filter((x) => /\.(md|sample|toml|json)$/.test(x))) {
  const src = read(f);
  if (/\r\n/.test(src)) add('hygiene', `${rel(f)}: CRLF line endings`);
  if (/[ \t]+$/m.test(src)) add('hygiene', `${rel(f)}: trailing whitespace`);
  if (src.length && !src.endsWith('\n')) add('hygiene', `${rel(f)}: no trailing newline`);
  if (/(^|\s)(TODO|FIXME|XXX):|<placeholder>|\bTBD\b/i.test(src)) add('hygiene', `${rel(f)}: unresolved marker`);
}
// Templates are copied verbatim into the user's repo: nothing of ours in them.
for (const d of SKILLS) {
  for (const t of ls(p('skills', d, 'templates'))) {
    if (/@authormark|Copyright \(c\)/.test(read(p('skills', d, 'templates', t)))) {
      add('hygiene', `skills/${d}/templates/${t}: carries a header — it is copied into the user's repo`);
    }
  }
}

// ---------------------------------------------------------------- report
for (const f of [...new Set(missingFiles)]) {
  add('missing', `${f} does not exist — the plugin ships it and the audit checks it`);
}
for (const f of [...new Set(oversizeFiles)]) {
  add('oversize', `${f} is over the ${MAX_FILE_MB} MB scan cap and was not checked — nothing this plugin ships should be that size`);
}

const head = `scanned ${ALL.length} files | skills ${SKILLS.length} `
  + `| agents ${AGENTS.length} | commands ${CMDS.length} | codex ${CTOML.length}`;
console.log(head);

if (!issues.length) { console.log('\nNO ISSUES'); process.exit(0); }

const byCat = {};
for (const i of issues) (byCat[i.cat] ||= []).push(i.msg);
console.log(`\n${issues.length} ISSUE${issues.length === 1 ? '' : 'S'} in ${Object.keys(byCat).length} categor${Object.keys(byCat).length === 1 ? 'y' : 'ies'}\n`);
for (const [cat, list] of Object.entries(byCat).sort((a, b) => b[1].length - a[1].length)) {
  console.log(`--- ${cat} (${list.length})`);
  for (const m of list.slice(0, 25)) console.log(`  ${m}`);
  if (list.length > 25) console.log(`  ... +${list.length - 25} more`);
}
process.exit(1);
