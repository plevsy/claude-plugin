#!/usr/bin/env node
import { readFileSync, rmSync, existsSync, mkdirSync, appendFileSync, statSync, writeFileSync, chmodSync, renameSync, accessSync, constants, realpathSync, readdirSync, rmdirSync, openSync, writeSync, closeSync, readSync, fstatSync } from 'fs';
import { join, dirname, resolve, delimiter, isAbsolute } from 'path';
import { homedir } from 'os';
import { spawn, execFileSync } from 'child_process';
import { createPublicKey, verify } from 'crypto';

var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/args.ts
function parseArgs(argv, known) {
  const values = new Set(known.values ?? []);
  const booleans = /* @__PURE__ */ new Set([...known.booleans ?? [], "help"]);
  const out = { flags: {}, positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      out.positional.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = a.slice(2, eq === -1 ? void 0 : eq);
    if (booleans.has(name)) {
      if (eq !== -1) throw new UsageError(`--${name} takes no value`);
      out.flags[name] = true;
    } else if (values.has(name)) {
      const v = eq !== -1 ? a.slice(eq + 1) : argv[++i];
      if (v === void 0 || eq === -1 && v.startsWith("--")) throw new UsageError(`--${name} needs a value`);
      out.flags[name] = v;
    } else {
      throw new UsageError(`unknown option --${name}`);
    }
  }
  return out;
}
var UsageError, flag;
var init_args = __esm({
  "src/args.ts"() {
    UsageError = class extends Error {
    };
    flag = (p, name) => {
      const v = p.flags[name];
      return typeof v === "string" ? v : void 0;
    };
  }
});

// src/version.ts
var VERSION, PACKAGE;
var init_version = __esm({
  "src/version.ts"() {
    VERSION = "0.1.0";
    PACKAGE = "@plevsy/dev";
  }
});
function writeAtomic(path, data, mode = 420) {
  mkdirSync(dirname(path), { recursive: true, mode: 448 });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data, { mode });
  chmodSync(tmp, mode);
  renameSync(tmp, path);
}
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return void 0;
  }
}
function writeJson(path, value, mode = 420) {
  writeAtomic(path, JSON.stringify(value, null, 2) + "\n", mode);
}
function readText(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return void 0;
  }
}
function localDate(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
var init_fsutil = __esm({
  "src/fsutil.ts"() {
  }
});
function configDir() {
  return process.env.PLEVSY_CONFIG_DIR || join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "plevsy");
}
function cacheDir() {
  return process.env.PLEVSY_CACHE_DIR || join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "plevsy");
}
var pairingFile, spoolFile, cursorDir, sentFile, errorsFile, lockFile, contextFile, identityFile, claudeCodeFile, dropsFile, ledgerFile, gitOutcomesFile;
var init_paths = __esm({
  "src/paths.ts"() {
    pairingFile = () => join(configDir(), "dev.json");
    spoolFile = () => join(cacheDir(), "spool.jsonl");
    cursorDir = () => join(cacheDir(), "cursors");
    sentFile = () => join(cacheDir(), "sent.json");
    errorsFile = () => join(cacheDir(), "errors.log");
    lockFile = () => join(cacheDir(), "send.lock");
    contextFile = () => join(cacheDir(), "context.json");
    identityFile = () => join(cacheDir(), "identity.json");
    claudeCodeFile = () => join(cacheDir(), "claude-code.json");
    dropsFile = () => join(cacheDir(), "drops.json");
    ledgerFile = () => join(cacheDir(), "ledger.jsonl");
    gitOutcomesFile = () => join(cacheDir(), "git-outcomes.json");
  }
});
function logError(message, now = Date.now()) {
  try {
    const f = errorsFile();
    mkdirSync(dirname(f), { recursive: true, mode: 448 });
    appendFileSync(f, `${new Date(now).toISOString()} ${message.replace(/\s+/g, " ")}
`, { mode: 384 });
    const lines2 = readText(f)?.split("\n").filter(Boolean) ?? [];
    if (lines2.length > KEEP * 2) writeAtomic(f, lines2.slice(-KEEP).join("\n") + "\n", 384);
  } catch {
  }
}
function lastError() {
  return readText(errorsFile())?.split("\n").filter(Boolean).at(-1);
}
var KEEP;
var init_errors = __esm({
  "src/errors.ts"() {
    init_fsutil();
    init_paths();
    KEEP = 200;
  }
});

// src/context.ts
function load() {
  const s = readJson(contextFile());
  return { sessions: s?.sessions ?? {}, repos: s?.repos ?? {} };
}
function overrideFor(sessionId, root) {
  const s = load();
  const repo = root ? s.repos[root] : void 0;
  const sess = sessionId ? s.sessions[sessionId] : void 0;
  if (!repo && !sess) return void 0;
  return { ...repo, ...sess, setAt: (sess ?? repo).setAt };
}
function setOverride(scope, o) {
  const s = load();
  const value = { ...o, setAt: (/* @__PURE__ */ new Date()).toISOString() };
  if (scope.session) {
    s.sessions[scope.session] = value;
    const keys = Object.keys(s.sessions);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SESSIONS))) delete s.sessions[k];
  } else if (scope.root) {
    s.repos[scope.root] = value;
  }
  writeJson(contextFile(), s, 384);
}
function clearOverride(scope) {
  const s = load();
  if (scope.session) delete s.sessions[scope.session];
  else if (scope.root) delete s.repos[scope.root];
  writeJson(contextFile(), s, 384);
}
var MAX_SESSIONS;
var init_context = __esm({
  "src/context.ts"() {
    init_fsutil();
    init_paths();
    MAX_SESSIONS = 200;
  }
});
function repoFromRemote(url) {
  if (!url) return void 0;
  const cleaned = url.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const scp = /^[^@/]+@[^:/]+:(.+)$/.exec(cleaned);
  let path = scp?.[1];
  if (!path) {
    try {
      path = new URL(cleaned).pathname.replace(/^\/+/, "");
    } catch {
      return void 0;
    }
  }
  return path || void 0;
}
function ticketFromBranch(branch, pattern = DEFAULT_TICKET_PATTERN) {
  if (!branch) return void 0;
  const m = pattern.exec(branch);
  return m ? m[1] ?? m[0] : void 0;
}
var DEFAULT_TICKET_PATTERN;
var init_git = __esm({
  "node_modules/@plevsy/sdk/dist/git.js"() {
    DEFAULT_TICKET_PATTERN = /(?<![A-Za-z0-9])([A-Z][A-Z0-9]+-\d+)(?![A-Za-z0-9])/;
  }
});

// src/toml.ts
function parseToml(text) {
  const out = {};
  const lines2 = text.split(/\r?\n/);
  for (let i = 0; i < lines2.length; i++) {
    const line = lines2[i].trim();
    if (line === "" || line.startsWith("#")) continue;
    const m = /^([A-Za-z0-9_-]+)\s*=\s*"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(line);
    if (!m) throw new TomlError(`line ${i + 1}: only key = "string" pairs are supported`);
    out[m[1]] = m[2].replace(/\\(.)/g, (_, c) => c === "n" ? "\n" : c === "t" ? "	" : c);
  }
  return out;
}
function quote(v) {
  return '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"';
}
var TomlError;
var init_toml = __esm({
  "src/toml.ts"() {
    TomlError = class extends Error {
    };
  }
});
function findRoot(from) {
  let dir = resolve(from);
  for (; ; ) {
    if (existsSync(join(dir, ".git"))) return dir;
    const up = dirname(dir);
    if (up === dir) return void 0;
    dir = up;
  }
}
function gitDir(root) {
  const dotGit = join(root, ".git");
  try {
    if (statSync(dotGit).isDirectory()) return dotGit;
    const m = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"));
    if (!m) return void 0;
    const p = m[1].trim();
    return isAbsolute(p) ? p : resolve(root, p);
  } catch {
    return void 0;
  }
}
function readBranch(root) {
  const dir = gitDir(root);
  if (!dir) return void 0;
  const head = readText(join(dir, "HEAD"))?.trim();
  const m = head && /^ref:\s*refs\/heads\/(.+)$/.exec(head);
  return m ? m[1] : void 0;
}
function readProjectConfig(root) {
  const text = readText(join(root, CONFIG_NAME));
  if (text === void 0) return {};
  const flat = parseToml(text);
  const out = {};
  for (const k of ["team", "module", "ticket_pattern", "repo"]) if (flat[k]) out[k] = flat[k];
  return out;
}
function readRelease(root) {
  const v = readJson(join(root, "package.json"))?.version;
  return typeof v === "string" && v.length > 0 && v.length <= 64 ? v : void 0;
}
function ticketPattern(source2) {
  if (!source2) return DEFAULT_TICKET_PATTERN;
  try {
    return new RegExp(source2);
  } catch {
    throw new TomlError(`ticket_pattern is not a valid regular expression`);
  }
}
function ticketFor(branch, pattern) {
  return ticketFromBranch(branch, ticketPattern(pattern));
}
var CONFIG_NAME;
var init_project = __esm({
  "src/project.ts"() {
    init_git();
    init_fsutil();
    init_toml();
    CONFIG_NAME = ".plevsy.toml";
  }
});

// src/attribution.ts
function attribute(cwd, sessionId, _pairing) {
  const root = findRoot(cwd);
  if (!root) return { dev: {} };
  const cfg = readProjectConfig(root);
  const branch = readBranch(root);
  const o = overrideFor(sessionId, root);
  const out = { root, dev: {} };
  if (o?.ticket) {
    out.dev.ticketId = o.ticket;
    out.ticketSource = sessionId && overrideFor(sessionId, void 0)?.ticket ? "session override" : "repository override";
  } else {
    const t = ticketFor(branch, cfg.ticket_pattern);
    if (t) {
      out.dev.ticketId = t;
      out.ticketSource = "branch";
    }
  }
  if (cfg.repo) out.dev.repo = cfg.repo;
  if (branch) out.dev.branch = branch;
  const team = o?.team ?? cfg.team;
  if (team) out.team = team;
  if (cfg.module) out.module = cfg.module;
  const release2 = readRelease(root);
  if (release2) out.release = release2;
  return out;
}
var init_attribution = __esm({
  "src/attribution.ts"() {
    init_context();
    init_project();
  }
});

// src/claude/contract.ts
function count(o, key2, where, required) {
  const v = o[key2];
  if (v === void 0 || v === null && !required) {
    if (required) throw new ContractError(`${where}.${key2} is missing`);
    return void 0;
  }
  if (!isCount(v)) throw new ContractError(`${where}.${key2} is not a non-negative integer`);
  return v;
}
function word(o, key2, where) {
  const v = o[key2];
  if (v === void 0 || v === null) return void 0;
  if (typeof v !== "string" || !WORD.test(v)) throw new ContractError(`${where}.${key2} is not a short lower-case word`);
  return v;
}
function usage(u) {
  if (!isObj(u)) throw new ContractError("message.usage is not an object");
  const w = "message.usage";
  const out = {
    input_tokens: count(u, "input_tokens", w, true),
    output_tokens: count(u, "output_tokens", w, true)
  };
  const read2 = count(u, "cache_read_input_tokens", w, false);
  if (read2 !== void 0) out.cache_read_input_tokens = read2;
  const write = count(u, "cache_creation_input_tokens", w, false);
  if (write !== void 0) out.cache_creation_input_tokens = write;
  if (u.cache_creation !== void 0 && u.cache_creation !== null) {
    if (!isObj(u.cache_creation)) throw new ContractError(`${w}.cache_creation is not an object`);
    const cc = {};
    const m5 = count(u.cache_creation, "ephemeral_5m_input_tokens", `${w}.cache_creation`, false);
    const h1 = count(u.cache_creation, "ephemeral_1h_input_tokens", `${w}.cache_creation`, false);
    if (m5 !== void 0) cc.ephemeral_5m_input_tokens = m5;
    if (h1 !== void 0) cc.ephemeral_1h_input_tokens = h1;
    out.cache_creation = cc;
  }
  if (u.output_tokens_details !== void 0 && u.output_tokens_details !== null) {
    if (!isObj(u.output_tokens_details)) throw new ContractError(`${w}.output_tokens_details is not an object`);
    const t = count(u.output_tokens_details, "thinking_tokens", `${w}.output_tokens_details`, false);
    out.output_tokens_details = t === void 0 ? {} : { thinking_tokens: t };
  }
  const tier = word(u, "service_tier", w);
  if (tier) out.service_tier = tier;
  const speed = word(u, "speed", w);
  if (speed) out.speed = speed;
  return out;
}
function projectAssistant(rec) {
  const msg = rec.message;
  if (!isObj(msg)) throw new ContractError("message is not an object");
  if (msg.model === SYNTHETIC_MODEL) return null;
  if (typeof msg.id !== "string" || !MESSAGE_ID.test(msg.id)) throw new ContractError("message.id is missing or not an id");
  if (typeof msg.model !== "string" || !MODEL.test(msg.model)) throw new ContractError("message.model is missing or not a model id");
  if (typeof rec.timestamp !== "string" || !ISO.test(rec.timestamp)) throw new ContractError("timestamp is missing or not ISO 8601");
  const ts = Date.parse(rec.timestamp);
  if (!Number.isFinite(ts)) throw new ContractError("timestamp is not a valid time");
  const stop = msg.stop_reason;
  if (stop !== void 0 && stop !== null && typeof stop !== "string") throw new ContractError("message.stop_reason is not a string or null");
  const out = { messageId: msg.id, model: msg.model, ts, usage: usage(msg.usage), final: typeof stop === "string" };
  const agent = rec.agentId;
  if (agent !== void 0 && agent !== null) {
    if (typeof agent !== "string" || !AGENT_ID.test(agent)) throw new ContractError("agentId is not an id");
    out.agentId = agent;
  }
  const request = rec.requestId;
  if (request !== void 0 && request !== null) {
    if (typeof request !== "string" || !MESSAGE_ID.test(request)) throw new ContractError("requestId is not an id");
    out.requestId = request;
  }
  return out;
}
function projectVersion(rec) {
  const v = rec.version;
  return typeof v === "string" && VERSION2.test(v) ? v : void 0;
}
function compareVersions(a, b) {
  const pa = a.split(/[-+]/)[0].split(".").map(Number);
  const pb = b.split(/[-+]/)[0].split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}
function projectPromptId(rec) {
  const p = rec.promptId;
  return typeof p === "string" && UUID.test(p) ? p : void 0;
}
function projectSpawnedAgent(rec) {
  const r = rec.toolUseResult;
  if (!isObj(r)) return void 0;
  return typeof r.agentId === "string" && AGENT_ID.test(r.agentId) ? r.agentId : void 0;
}
function projectAgentTypes(rec) {
  const msg = rec.message;
  if (!isObj(msg) || !Array.isArray(msg.content)) return [];
  const out = [];
  for (const block of msg.content) {
    if (!isObj(block) || block.type !== "tool_use" || typeof block.name !== "string" || !SPAWN_TOOLS.has(block.name)) continue;
    const t = isObj(block.input) ? block.input.subagent_type : void 0;
    if (t === void 0 || t === null || t === "") out.push("general-purpose");
    else if (typeof t === "string" && AGENT_TYPE.test(t)) out.push(t);
  }
  return out;
}
var VERIFIED_THROUGH, ContractError, SYNTHETIC_MODEL, MESSAGE_ID, MODEL, AGENT_ID, WORD, UUID, ISO, isObj, isCount, VERSION2, SPAWN_TOOLS, AGENT_TYPE;
var init_contract = __esm({
  "src/claude/contract.ts"() {
    VERIFIED_THROUGH = "2.1.294";
    ContractError = class extends Error {
      constructor(reason) {
        super(reason);
        this.reason = reason;
      }
      reason;
      /** The Claude Code version of the record that failed, or the last one seen before it. */
      version;
    };
    SYNTHETIC_MODEL = "<synthetic>";
    MESSAGE_ID = /^[A-Za-z0-9_-]{1,128}$/;
    MODEL = /^[A-Za-z0-9._:@/[\]-]{1,128}$/;
    AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
    WORD = /^[a-z0-9_-]{1,32}$/;
    UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
    isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
    isCount = (v) => typeof v === "number" && Number.isInteger(v) && v >= 0;
    VERSION2 = /^\d{1,4}\.\d{1,4}\.\d{1,6}([-+][0-9A-Za-z.-]{1,32})?$/;
    SPAWN_TOOLS = /* @__PURE__ */ new Set(["Agent", "Task"]);
    AGENT_TYPE = /^[A-Za-z0-9_.:-]{1,64}$/;
  }
});

// src/claude/fingerprint.ts
function readFingerprint() {
  const f = readJson(claudeCodeFile());
  return f && f.v === 1 ? f : { v: 1 };
}
function knownGood(f) {
  const last = f.lastGood?.version;
  return last && compareVersions(last, VERIFIED_THROUGH) > 0 ? last : VERIFIED_THROUGH;
}
function recordGood(version, now = Date.now()) {
  if (!version) return;
  const f = readFingerprint();
  const clears = f.drift !== void 0 && compareVersions(version, f.drift.version) >= 0;
  const newer = !f.lastGood || compareVersions(version, f.lastGood.version) > 0;
  if (!newer && !clears) return;
  if (newer) f.lastGood = { version, at: new Date(now).toISOString() };
  if (clears) delete f.drift;
  save(f);
}
function recordFailure(version, now = Date.now()) {
  if (!version) return void 0;
  const f = readFingerprint();
  if (compareVersions(version, knownGood(f)) <= 0) return void 0;
  if (f.drift?.version !== version) {
    f.drift = { version, at: new Date(now).toISOString(), shown: false };
    save(f);
  }
  return driftMessage(version);
}
function takeNotice() {
  const f = readFingerprint();
  if (!f.drift || f.drift.shown) return void 0;
  f.drift.shown = true;
  save(f);
  return `Plevsy: ${driftMessage(f.drift.version)} (npm install -g @plevsy/dev, or update the plevsy plugin). Until then, sessions it cannot read are not reported; plevsy-dev status has the details.`;
}
var save, driftMessage;
var init_fingerprint = __esm({
  "src/claude/fingerprint.ts"() {
    init_fsutil();
    init_paths();
    init_contract();
    save = (f) => writeJson(claudeCodeFile(), f, 384);
    driftMessage = (version) => `Claude Code ${version} changed the transcript; update @plevsy/dev`;
  }
});
function newCursor() {
  return { v: 1, offset: 0, open: {}, done: [] };
}
function readFrom(path, offset) {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    if (size < offset) throw new ContractError("the transcript is shorter than what was already read");
    const buf = Buffer.allocUnsafe(size - offset);
    let got = 0;
    while (got < buf.length) {
      const n2 = readSync(fd, buf, got, buf.length - got, offset + got);
      if (n2 === 0) break;
      got += n2;
    }
    return buf.subarray(0, got);
  } finally {
    closeSync(fd);
  }
}
function readTurns(path, state, end) {
  let version = state.version;
  try {
    const r = read(path, state, end, (v) => version = v);
    if (version) r.state.version = version;
    return r;
  } catch (e) {
    if (e instanceof ContractError && version) e.version = version;
    throw e;
  }
}
function read(path, state, end, seen) {
  const buf = readFrom(path, state.offset);
  const last = buf.lastIndexOf(10);
  const next = {
    v: 1,
    offset: state.offset + (last + 1),
    open: { ...state.open },
    done: [...state.done]
  };
  if (state.promptId) next.promptId = state.promptId;
  const spawned = [...state.spawned ?? []];
  const types = new Set(state.agentTypes ?? []);
  const done = new Set(next.done);
  const turns = [];
  let start = 0;
  while (start <= last) {
    const nl = buf.indexOf(10, start);
    const lineEnd = nl === -1 ? last : nl;
    const at = state.offset + start;
    const text = buf.toString("utf8", start, lineEnd).trim();
    start = lineEnd + 1;
    if (text === "") continue;
    let rec;
    try {
      rec = JSON.parse(text);
    } catch {
      throw new ContractError(`the line at byte ${at} is not JSON`);
    }
    if (typeof rec !== "object" || rec === null || Array.isArray(rec)) throw new ContractError(`the line at byte ${at} is not a JSON object`);
    const r = rec;
    const v = projectVersion(r);
    if (v) seen(v);
    if (r.type === "user") {
      const p2 = projectPromptId(r);
      if (p2) next.promptId = p2;
      const a = projectSpawnedAgent(r);
      if (a && !spawned.includes(a)) spawned.push(a);
      continue;
    }
    if (r.type !== "assistant") continue;
    for (const t of projectAgentTypes(r)) types.add(t);
    let p;
    try {
      p = projectAssistant(r);
    } catch (e) {
      if (e instanceof ContractError) throw new ContractError(`assistant record at byte ${at}: ${e.reason}`);
      throw e;
    }
    if (!p || done.has(p.messageId)) continue;
    const open = next.open[p.messageId] ?? { ts: p.ts, model: p.model, usage: p.usage };
    if (!next.open[p.messageId] && next.promptId) open.promptId = next.promptId;
    open.model = p.model;
    open.usage = p.usage;
    if (p.agentId) open.agentId = p.agentId;
    if (p.requestId) open.requestId = p.requestId;
    if (p.final) {
      delete next.open[p.messageId];
      done.add(p.messageId);
      next.done.push(p.messageId);
      turns.push(toTurn(p.messageId, open));
    } else {
      next.open[p.messageId] = open;
    }
  }
  if (end) {
    for (const [id, open] of Object.entries(next.open)) {
      turns.push({ ...toTurn(id, open), partial: true });
      next.done.push(id);
    }
    next.open = {};
  }
  if (next.done.length > DONE_KEEP) next.done = next.done.slice(-DONE_KEEP);
  if (spawned.length) next.spawned = spawned.slice(-SPAWNED_KEEP);
  if (types.size) next.agentTypes = [...types];
  return { turns, state: next };
}
function toTurn(messageId, o) {
  const t = { messageId, model: o.model, ts: o.ts, usage: o.usage };
  if (o.promptId) t.promptId = o.promptId;
  if (o.agentId) t.agentId = o.agentId;
  if (o.requestId) t.requestId = o.requestId;
  return t;
}
var DONE_KEEP, SPAWNED_KEEP;
var init_transcript = __esm({
  "src/claude/transcript.ts"() {
    init_contract();
    DONE_KEEP = 2e3;
    SPAWNED_KEEP = 2e3;
  }
});
function cursorKey(sessionId, agentId) {
  return agentId ? `${sessionId}.${agentId}` : sessionId;
}
function loadCursor(key2) {
  const c = readJson(file(key2));
  return c && c.v === 1 && Number.isInteger(c.offset) && c.offset >= 0 ? c : newCursor();
}
function saveCursor(key2, state) {
  writeJson(file(key2), state, 384);
}
function removeCursor(key2) {
  rmSync(file(key2), { force: true });
}
function clearSession(sessionId) {
  let names;
  try {
    names = readdirSync(cursorDir());
  } catch {
    return;
  }
  for (const n2 of names) {
    if (n2 === `${sessionId}.json` || n2.startsWith(`${sessionId}.`)) rmSync(join(cursorDir(), n2), { force: true });
  }
}
function subagentCursors(sessionId) {
  return openCursors().filter((k) => k.startsWith(`${sessionId}.`));
}
function pendingSubagents() {
  return openCursors().filter((k) => loadCursor(k).pending !== void 0).length;
}
function openCursors() {
  try {
    return readdirSync(cursorDir()).filter((n2) => n2.endsWith(".json")).map((n2) => n2.slice(0, -5));
  } catch {
    return [];
  }
}
var SAFE_ID, file;
var init_cursor = __esm({
  "src/cursor.ts"() {
    init_transcript();
    init_fsutil();
    init_paths();
    SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
    file = (key2) => join(cursorDir(), `${key2}.json`);
  }
});

// src/drops.ts
function readDrops() {
  const d = readJson(dropsFile());
  return d && d.v === 1 && d.reasons ? d : { v: 1, reasons: {} };
}
function recordInfo(reason, where, now = Date.now(), count4 = 1) {
  record("info", reason, where, now, count4);
}
function recordMiss(reason, now = Date.now()) {
  record("misses", reason, {}, now, 1);
}
function recordDrop(reason, where, now = Date.now(), count4 = 1) {
  record("reasons", reason, where, now, count4);
}
function record(kind, reason, where, now, count4) {
  if (count4 <= 0) return;
  try {
    const d = readDrops();
    const last = { at: new Date(now).toISOString() };
    if (where.session) last.session = where.session;
    if (where.path) last.path = where.path;
    if (where.agent) last.agent = where.agent;
    const into = d[kind] ??= {};
    into[reason] = { count: (into[reason]?.count ?? 0) + count4, last };
    writeJson(dropsFile(), d, 384);
  } catch {
  }
}
var SUBAGENT_NEVER_APPEARED, SUBAGENT_UNREADABLE, BUILTIN_AGENT, SESSION_NEVER_APPEARED, SESSION_UNREADABLE, CALL_PAST_HORIZON, MARKER_PAST_HORIZON, SPOOL_FULL, LINE_TOO_LONG, batchRefused, MARKER_REFUSED, MARKER_WITHOUT_EDGE, CLAIM_PAST_HORIZON, CLAIM_REFUSED, CLAIM_WITHOUT_EDGE, OUTCOME_PAST_HORIZON, OUTCOME_REFUSED, OUTCOME_WITHOUT_EDGE, OUTCOME_OUTSIDE_WINDOW, OUTCOME_NOT_A_TICKET, GIT_LOG_FAILED;
var init_drops = __esm({
  "src/drops.ts"() {
    init_fsutil();
    init_paths();
    SUBAGENT_NEVER_APPEARED = "subagent transcript never appeared";
    SUBAGENT_UNREADABLE = "subagent transcript could not be read";
    BUILTIN_AGENT = "built-in agent, usage via export";
    SESSION_NEVER_APPEARED = "session transcript never appeared";
    SESSION_UNREADABLE = "session transcript could not be read at the session end";
    CALL_PAST_HORIZON = "call past the spool horizon";
    MARKER_PAST_HORIZON = "session-end marker past the spool horizon";
    SPOOL_FULL = "spool over its size limit";
    LINE_TOO_LONG = "spool line too long to be an entry";
    batchRefused = (status) => `batch refused by the edge (HTTP ${status})`;
    MARKER_REFUSED = "session-end marker refused by the edge";
    MARKER_WITHOUT_EDGE = "session-end marker for a pairing that is not an edge";
    CLAIM_PAST_HORIZON = "Codex session claim past the spool horizon";
    CLAIM_REFUSED = "Codex session claim refused by the edge";
    CLAIM_WITHOUT_EDGE = "Codex session claim for a pairing that is not an edge";
    OUTCOME_PAST_HORIZON = "git outcome past the spool horizon";
    OUTCOME_REFUSED = "git outcome refused by the edge";
    OUTCOME_WITHOUT_EDGE = "git outcome for a pairing that is not an edge";
    OUTCOME_OUTSIDE_WINDOW = "git outcome outside the hub's 90 days";
    OUTCOME_NOT_A_TICKET = "git outcome whose key is not a ticket id";
    GIT_LOG_FAILED = "git log failed or timed out on the default branch";
  }
});

// src/costinput.ts
function pricedCall(e, mapUsage) {
  const u = mapUsage(e.usage);
  const usage2 = { inputTokens: u.inputTokens, outputTokens: u.outputTokens };
  if (u.cacheReadTokens !== void 0) usage2.cacheReadTokens = u.cacheReadTokens;
  if (u.cacheWriteTokens !== void 0) usage2.cacheWriteTokens = u.cacheWriteTokens;
  if (u.cacheWrite1hTokens !== void 0) usage2.cacheWrite1hTokens = u.cacheWrite1hTokens;
  if (u.reasoningTokens !== void 0) usage2.reasoningTokens = u.reasoningTokens;
  const request = {};
  if (e.usage.service_tier) request.serviceTier = e.usage.service_tier;
  if (e.usage.service_tier === "batch") request.batch = true;
  if (e.usage.speed === "fast") request.fastMode = true;
  const out = { key: e.key, ts: e.ts, provider: "anthropic", model: e.model, usage: usage2, request, tool: e.tool };
  if (e.dev.ticketId) out.ticket = e.dev.ticketId;
  if (e.dev.repo) out.repo = e.dev.repo;
  return out;
}
var init_costinput = __esm({
  "src/costinput.ts"() {
  }
});
function firstKeptDate(now = Date.now()) {
  const d = new Date(now);
  d.setDate(d.getDate() - (LEDGER_DAYS - 1));
  return localDate(d.getTime());
}
function appendLedger(calls2, now = Date.now(), max = LEDGER_MAX_BYTES) {
  if (calls2.length === 0) return;
  const f = ledgerFile();
  mkdirSync(dirname(f), { recursive: true, mode: 448 });
  appendFileSync(f, calls2.map((c) => JSON.stringify(c) + "\n").join(""), { mode: 384 });
  trimLedger(now, max);
}
function appendLocal(calls2, now = Date.now(), max = LEDGER_MAX_BYTES) {
  if (calls2.length === 0) return;
  const f = ledgerFile();
  mkdirSync(dirname(f), { recursive: true, mode: 448 });
  appendFileSync(f, calls2.map((c) => JSON.stringify({ ...c, local: true }) + "\n").join(""), { mode: 384 });
  if (statSync(f).size > max) trimLedger(now, max);
}
function trimLedger(now = Date.now(), max = LEDGER_MAX_BYTES) {
  const f = ledgerFile();
  if (!existsSync(f)) return;
  const lines2 = readFileSync(f, "utf8").split("\n").filter(Boolean);
  const first = firstKeptDate(now);
  let aged = 0;
  let keep = lines2.filter((l) => {
    const c = parseLine(l);
    if (c && localDate(c.ts) < first) {
      aged++;
      return false;
    }
    return c !== void 0;
  });
  let bytes = keep.reduce((n2, l) => n2 + Buffer.byteLength(l) + 1, 0);
  let full = 0;
  while (full < keep.length && bytes > max) bytes -= Buffer.byteLength(keep[full++]) + 1;
  keep = keep.slice(full);
  if (aged === 0 && full === 0 && keep.length === lines2.length && statSync(f).size === bytes) return;
  writeAtomic(f, keep.map((l) => l + "\n").join(""), 384);
  recordDrop(LEDGER_FULL, {}, now, full);
}
function parseLine(l) {
  try {
    const c = JSON.parse(l);
    return c && typeof c.key === "string" && typeof c.ts === "number" && typeof c.model === "string" && c.usage ? c : void 0;
  } catch {
    return void 0;
  }
}
function readLedger() {
  let text;
  try {
    text = readFileSync(ledgerFile(), "utf8");
  } catch {
    return [];
  }
  const byKey = /* @__PURE__ */ new Map();
  for (const l of text.split("\n")) {
    const c = l ? parseLine(l) : void 0;
    if (c) byKey.set(c.key, c);
  }
  return [...byKey.values()];
}
var LEDGER_DAYS, LEDGER_MAX_BYTES, LEDGER_FULL;
var init_ledger = __esm({
  "src/ledger.ts"() {
    init_drops();
    init_fsutil();
    init_paths();
    LEDGER_DAYS = 8;
    LEDGER_MAX_BYTES = 5 * 1024 * 1024;
    LEDGER_FULL = "sent call trimmed from the cost ledger (over 5 MB)";
  }
});
function spoolDays(p) {
  return p?.spoolDays && Number.isInteger(p.spoolDays) && p.spoolDays > 0 ? p.spoolDays : DEFAULT_SPOOL_DAYS;
}
function readPairing() {
  const p = readJson(pairingFile());
  if (p?.local === true) return { local: true, pairedAt: String(p.pairedAt) };
  if (!p || typeof p.endpoint !== "string" || !p.endpoint) return void 0;
  if (!p.edge && (typeof p.ingestKey !== "string" || !p.ingestKey)) return void 0;
  return p;
}
function writePairing(p) {
  writeJson(pairingFile(), p, 384);
}
function isPaired() {
  return existsSync(pairingFile());
}
function pairingMode() {
  try {
    return statSync(pairingFile()).mode & 511;
  } catch {
    return void 0;
  }
}
function mask(key2) {
  return key2.length <= 8 ? "****" : `${key2.slice(0, 4)}\u2026${key2.slice(-4)}`;
}
var DEFAULT_SPOOL_DAYS;
var init_pairing = __esm({
  "src/pairing.ts"() {
    init_fsutil();
    init_paths();
    DEFAULT_SPOOL_DAYS = 3;
  }
});
function appendSpool(entries, max = SPOOL_MAX_BYTES) {
  if (entries.length === 0) return;
  const now = Date.now();
  entries = entries.map((e) => e.at ? e : { ...e, at: now });
  const f = spoolFile();
  mkdirSync(dirname(f), { recursive: true, mode: 448 });
  const add2 = entries.map((e) => JSON.stringify(e) + "\n").join("");
  const size = existsSync(f) ? statSync(f).size : 0;
  if (size + Buffer.byteLength(add2) > max) trim(f, max - Buffer.byteLength(add2));
  appendFileSync(f, add2, { mode: 384 });
}
function trim(f, target) {
  let over = statSync(f).size - Math.max(0, target);
  let drop = 0;
  const rest = [];
  forEachLine(f, (line, bytes) => {
    if (over > 0) {
      over -= bytes;
      drop++;
    } else rest.push(line);
  });
  writeLines(f, rest);
  if (drop > 0) {
    logError(`spool over ${Math.round(SPOOL_MAX_BYTES / 1048576)} MB: dropped the ${drop} oldest unsent entries`);
    recordDrop(SPOOL_FULL, {}, Date.now(), drop);
  }
}
function withinHorizon(entries, days, now = Date.now()) {
  const cutoff = now - days * 24 * 60 * 60 * 1e3;
  const keep = [];
  let calls2 = 0;
  let markers = 0;
  let claims = 0;
  let outcomes = 0;
  let lastSession;
  for (const e of entries) {
    if ((e.at ?? e.ts) >= cutoff) keep.push(e);
    else {
      if (isMarker(e)) markers++;
      else if (isClaim(e)) claims++;
      else if (isOutcome(e)) outcomes++;
      else calls2++;
      lastSession = e.sessionId;
    }
  }
  const where = lastSession ? { session: lastSession } : {};
  if (calls2) logError(`spool: dropped ${calls2} call${calls2 === 1 ? "" : "s"} older than ${days} days`);
  if (markers) logError(`spool: dropped ${markers} session-end marker${markers === 1 ? "" : "s"} older than ${days} days`);
  if (claims) logError(`spool: dropped ${claims} Codex session claim${claims === 1 ? "" : "s"} older than ${days} days`);
  if (outcomes) logError(`spool: dropped ${outcomes} git outcome${outcomes === 1 ? "" : "s"} older than ${days} days`);
  recordDrop(CALL_PAST_HORIZON, where, now, calls2);
  recordDrop(MARKER_PAST_HORIZON, where, now, markers);
  recordDrop(CLAIM_PAST_HORIZON, where, now, claims);
  recordDrop(OUTCOME_PAST_HORIZON, where, now, outcomes);
  return keep;
}
function parseLine2(line) {
  if (!line.trim()) return void 0;
  try {
    const e = JSON.parse(line);
    if (e && e.v === 1 && typeof e.key === "string" && typeof e.ts === "number" && typeof e.sessionId === "string") return e;
  } catch {
  }
  return void 0;
}
function parseSpool(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const e = parseLine2(line);
    if (e) out.push(e);
  }
  return out;
}
function forEachLine(file2, fn, from = 0) {
  const fd = openSync(file2, "r");
  const buf = Buffer.alloc(spoolLimits.chunk);
  let parts = [];
  let held = 0;
  let skipping = false;
  let tooLong = 0;
  let offset = from;
  let pos = from;
  try {
    for (; ; ) {
      const n2 = readSync(fd, buf, 0, buf.length, pos);
      if (n2 === 0) break;
      pos += n2;
      let start = 0;
      for (let nl = buf.indexOf(10, start); nl !== -1 && nl < n2; nl = buf.indexOf(10, start)) {
        const bytes = held + nl - start + 1;
        if (!skipping && held + nl - start <= spoolLimits.maxLine) {
          parts.push(buf.subarray(start, nl));
          fn(Buffer.concat(parts).toString("utf8"), bytes);
        } else tooLong++;
        offset += bytes;
        parts = [];
        held = 0;
        skipping = false;
        start = nl + 1;
      }
      if (start < n2 && !skipping) {
        held += n2 - start;
        if (held > spoolLimits.maxLine) {
          skipping = true;
          parts = [];
        } else parts.push(Buffer.from(buf.subarray(start, n2)));
      } else if (start < n2) held += n2 - start;
    }
  } finally {
    closeSync(fd);
  }
  return { offset, tooLong };
}
function forEachEntry(file2, fn, from = 0) {
  return forEachLine(
    file2,
    (line) => {
      const e = parseLine2(line);
      if (e) fn(e);
    },
    from
  );
}
function readDeduped(file2, from = 0) {
  const byKey = /* @__PURE__ */ new Map();
  const r = forEachEntry(
    file2,
    (e) => {
      byKey.delete(e.key);
      byKey.set(e.key, e);
    },
    from
  );
  return { entries: [...byKey.values()], ...r };
}
function writeLines(f, lines2) {
  mkdirSync(dirname(f), { recursive: true, mode: 448 });
  const tmp = `${f}.${process.pid}.tmp`;
  const fd = openSync(tmp, "w", 384);
  try {
    for (let i = 0; i < lines2.length; i += 1e3) {
      const slice = lines2.slice(i, i + 1e3);
      writeSync(fd, slice.map((l) => l + "\n").join(""));
    }
  } finally {
    closeSync(fd);
  }
  chmodSync(tmp, 384);
  renameSync(tmp, f);
}
function writeEntries(f, entries) {
  writeLines(
    f,
    entries.map((e) => JSON.stringify(e))
  );
}
function recordTooLong(n2) {
  if (n2 === 0) return;
  logError(`spool: skipped ${n2} line${n2 === 1 ? "" : "s"} too long to be an entry`);
  recordDrop(LINE_TOO_LONG, {}, Date.now(), n2);
}
function spoolDepth() {
  const depth = { calls: 0, markers: 0, claims: 0, outcomes: 0, bytes: 0 };
  let oldest = Infinity;
  for (const f of [spoolFile(), ...takenFiles()]) {
    try {
      depth.bytes += statSync(f).size;
      for (const e of readDeduped(f).entries) {
        if (isMarker(e)) depth.markers++;
        else if (isClaim(e)) depth.claims++;
        else if (isOutcome(e)) depth.outcomes++;
        else depth.calls++;
        oldest = Math.min(oldest, e.at ?? e.ts);
      }
    } catch {
    }
  }
  if (oldest !== Infinity) depth.oldest = new Date(oldest).toISOString();
  return depth;
}
function takenFiles() {
  try {
    return readdirSync(cacheDir()).filter((n2) => TAKEN.test(n2)).map((n2) => join(cacheDir(), n2));
  } catch {
    return [];
  }
}
function takeSpool() {
  const f = spoolFile();
  if (!existsSync(f) || statSync(f).size === 0) return void 0;
  const taken = join(cacheDir(), `spool.sending.${process.pid}.jsonl`);
  renameSync(f, taken);
  return taken;
}
function returnToSpool(taken, days, now = Date.now()) {
  const r = readDeduped(taken);
  recordTooLong(r.tooLong);
  const keep = withinHorizon(r.entries, days, now);
  const held = /* @__PURE__ */ new Set();
  const f = spoolFile();
  if (keep.length > 0 && existsSync(f)) forEachEntry(f, (e) => held.add(e.key));
  appendSpool(keep.filter((e) => !held.has(e.key)));
  rmSync(taken, { force: true });
}
var SPOOL_MAX_BYTES, spoolLimits, isMarker, isClaim, isOutcome, isCall, TAKEN;
var init_spool = __esm({
  "src/spool.ts"() {
    init_drops();
    init_errors();
    init_paths();
    SPOOL_MAX_BYTES = 20 * 1024 * 1024;
    spoolLimits = { chunk: 1024 * 1024, maxLine: 1024 * 1024 };
    isMarker = (e) => e.kind === "marker";
    isClaim = (e) => e.kind === "claim";
    isOutcome = (e) => e.kind === "outcome";
    isCall = (e) => e.kind === void 0;
    TAKEN = /^spool\.sending\.(\d+)\.jsonl$/;
  }
});
function readState() {
  const s = readJson(gitOutcomesFile());
  return s && s.v === 1 && s.repos && typeof s.repos === "object" ? s : { v: 1, repos: {} };
}
function commonDir(dir) {
  try {
    const p = readFileSync(join(dir, "commondir"), "utf8").trim();
    return isAbsolute(p) ? p : resolve(dir, p);
  } catch {
    return dir;
  }
}
function readRef(common, name, depth = 0) {
  if (depth > 3) return void 0;
  try {
    const text = readFileSync(join(common, name), "utf8").trim();
    const sym = /^ref:\s*(\S+)$/.exec(text);
    if (sym) return readRef(common, sym[1], depth + 1);
    return HASH.test(text) ? text : void 0;
  } catch {
  }
  try {
    for (const line of readFileSync(join(common, "packed-refs"), "utf8").split("\n")) {
      const [hash, ref] = line.trim().split(" ");
      if (ref === name && hash && HASH.test(hash)) return hash;
    }
  } catch {
  }
  return void 0;
}
function defaultTip(root) {
  const dir = gitDir(root);
  if (!dir) return void 0;
  const common = commonDir(dir);
  const candidates = [];
  try {
    const head = /^ref:\s*(refs\/remotes\/origin\/\S+)$/.exec(readFileSync(join(common, "refs/remotes/origin/HEAD"), "utf8").trim());
    if (head) candidates.push(head[1]);
  } catch {
  }
  candidates.push("refs/remotes/origin/main", "refs/remotes/origin/master");
  for (const ref of candidates) {
    const tip = readRef(common, ref);
    if (tip) return { ref, tip };
  }
  return void 0;
}
function keysIn(message, pattern) {
  const all = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
  const out = /* @__PURE__ */ new Set();
  for (const m of message.matchAll(all)) {
    const key2 = m[1] ?? m[0];
    if (key2) out.add(key2);
  }
  return [...out];
}
function revertedKeys(message, pattern, original) {
  let of = message;
  for (let step = 0; step < 3; step++) {
    const hash = REVERTS.exec(of)?.[1];
    const next = hash ? original(hash) : void 0;
    if (next === void 0) break;
    const keys = keysIn(next, pattern);
    if (keys.length > 0) return keys;
    of = next;
  }
  return keysIn(message, pattern);
}
function classify(message, pattern, original) {
  const subject = message.split("\n", 1)[0] ?? "";
  if (subject.startsWith('Reapply "') || subject.startsWith('Revert "Revert "')) return { kind: "merged", keys: revertedKeys(message, pattern, original) };
  if (subject.startsWith('Revert "')) return { kind: "reverted", keys: revertedKeys(message, pattern, original) };
  return { kind: "merged", keys: keysIn(message, pattern) };
}
function readGitOutcomes(root, opts) {
  const nothing = { entries: [], done: () => {
  } };
  const found = defaultTip(root);
  if (!found) return nothing;
  const state = readState();
  const last = state.repos[root]?.tip;
  if (last === found.tip) return nothing;
  const now = opts.now ?? Date.now();
  const git = opts.git ?? runGit;
  const done = () => remember(root, found.tip, now);
  let pattern;
  try {
    pattern = ticketPattern(opts.pattern);
  } catch {
    return { entries: [], done };
  }
  const cutoff = Math.floor(now / 1e3) - HORIZON_DAYS * 86400;
  const log = (range) => git(["log", "--first-parent", "--no-color", `--since=${cutoff}`, "--format=%ct%x1f%B%x1e", range], root);
  const out = (last ? log(`${last}..${found.tip}`) : void 0) ?? log(found.tip);
  if (out === void 0) {
    logError(`git outcomes: git log on ${found.ref} failed or took over ${GIT_TIMEOUT_MS / 1e3}s; this tip is skipped`);
    recordDrop(GIT_LOG_FAILED, { session: opts.sessionId }, now);
    return { entries: [], done };
  }
  const original = (hash) => git(["log", "-1", "--no-color", "--format=%B", hash], root);
  const byKey = /* @__PURE__ */ new Map();
  let notTickets = 0;
  for (const record2 of out.split("")) {
    const sep = record2.indexOf("");
    if (sep === -1) continue;
    const ct = Number(record2.slice(0, sep).trim());
    if (!Number.isFinite(ct) || ct < cutoff) continue;
    const { kind, keys } = classify(record2.slice(sep + 1).trim(), pattern, original);
    for (const ticket of keys) {
      if (!TICKET_ID.test(ticket)) {
        notTickets++;
        continue;
      }
      const e = { v: 1, kind: "outcome", key: `outcome/${ticket}/${kind}/${day(ct)}`, ts: now, sessionId: opts.sessionId, ticket, outcome: kind, day: day(ct) };
      byKey.set(e.key, e);
    }
  }
  if (notTickets > 0) recordDrop(OUTCOME_NOT_A_TICKET, { session: opts.sessionId }, now, notTickets);
  return { entries: [...byKey.values()], done };
}
function remember(root, tip, now) {
  const state = readState();
  state.repos[root] = { tip, at: now };
  const roots = Object.keys(state.repos);
  if (roots.length > MAX_REPOS) {
    roots.sort((a, b) => state.repos[a].at - state.repos[b].at);
    for (const r of roots.slice(0, roots.length - MAX_REPOS)) delete state.repos[r];
  }
  try {
    mkdirSync(dirname(gitOutcomesFile()), { recursive: true, mode: 448 });
    writeJson(gitOutcomesFile(), state, 384);
  } catch (e) {
    logError(`git outcomes: could not remember the tip read: ${e.message}`);
  }
}
function cloneOutcomes(cwd, sessionId, opts = {}) {
  try {
    const root = findRoot(cwd);
    if (!root) return { entries: [], done: () => {
    } };
    let pattern;
    try {
      pattern = readProjectConfig(root).ticket_pattern;
    } catch {
      pattern = void 0;
    }
    return readGitOutcomes(root, { sessionId, pattern, ...opts });
  } catch (e) {
    logError(`git outcomes: ${e.message}`);
    return { entries: [], done: () => {
    } };
  }
}
var HORIZON_DAYS, GIT_TIMEOUT_MS, MAX_REPOS, TICKET_ID, HASH, REVERTS, runGit, day;
var init_gitoutcomes = __esm({
  "src/gitoutcomes.ts"() {
    init_drops();
    init_errors();
    init_fsutil();
    init_project();
    init_paths();
    HORIZON_DAYS = 90;
    GIT_TIMEOUT_MS = 5e3;
    MAX_REPOS = 200;
    TICKET_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
    HASH = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
    REVERTS = /This reverts commit ([0-9a-f]{7,64})/;
    runGit = (args, cwd) => {
      try {
        return execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "ignore"], timeout: GIT_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024, encoding: "utf8" });
      } catch {
        return void 0;
      }
    };
    day = (unixSeconds) => new Date(unixSeconds * 1e3).toISOString().slice(0, 10);
  }
});
function runHook(stdin, opts = {}) {
  const r = run(stdin, opts);
  if (r.event === "Stop" || r.event === "SubagentStop") {
    const notice = takeNotice();
    if (notice) return { outcome: r.outcome, queued: r.queued, ...r.recorded ? { recorded: r.recorded } : {}, notice };
  }
  return { outcome: r.outcome, queued: r.queued, ...r.recorded ? { recorded: r.recorded } : {} };
}
function run(stdin, opts) {
  const pairing = opts.pairing ?? readPairing();
  if (!pairing) return { outcome: "not-paired", queued: 0 };
  let input;
  try {
    input = JSON.parse(stdin);
  } catch {
    logError("hook: the hook input on stdin is not JSON");
    return { outcome: "bad-input", queued: 0 };
  }
  const event = str(input.hook_event_name);
  const session = str(input.session_id);
  const agent = str(input.agent_id);
  if (event !== "Stop" && event !== "SubagentStop" && event !== "SessionEnd") return { outcome: "ignored", queued: 0 };
  if (!session || !SAFE_ID.test(session) || agent !== void 0 && !SAFE_ID.test(agent)) {
    logError(`hook: ${event} input has no usable session_id or agent_id`);
    return { outcome: "bad-input", queued: 0 };
  }
  const sub = event === "SubagentStop";
  const path = str(sub ? input.agent_transcript_path : input.transcript_path);
  if (!path || sub && !agent) {
    logError(`hook: ${event} input has no ${sub ? "agent_transcript_path or agent_id" : "transcript_path"}`);
    return { outcome: "bad-input", queued: 0 };
  }
  const key2 = cursorKey(session, sub ? agent : void 0);
  const cursor = loadCursor(key2);
  const end = event !== "Stop";
  const who = `claude-code session ${session}${sub ? ` subagent ${agent}` : ""}`;
  let attr;
  const toEntries = (turns, subagent) => turns.map((t) => entry(t, session, subagent, attr ??= attribute(str(input.cwd) ?? process.cwd(), session)));
  const entries = [];
  const saves = [];
  let outcome;
  if (cursor.failed) {
    outcome = "failed-closed";
  } else {
    const r = tryRead(path, cursor, end);
    if (r.ok) {
      entries.push(...toEntries(r.turns, sub));
      saves.push([key2, cursor.spooled ? { ...r.state, spooled: true } : r.state]);
      outcome = "queued";
    } else if (r.kind === "contract") {
      logError(`${who} (${path}): ${r.reason}; nothing more is sent for it`);
      saves.push([key2, { ...cursor, failed: r.reason }]);
      outcome = "failed-closed";
    } else if (sub) {
      const type = str(input.agent_type);
      const pending = { path, agent, since: (/* @__PURE__ */ new Date()).toISOString() };
      if (type && AGENT_TYPE2.test(type)) pending.type = type;
      logError(`${who} (${path}, agent_type ${pending.type ?? "none"}, cwd ${str(input.cwd) ?? "none"}): ${r.reason}; read again at the session's next Stop and at its end`);
      saves.push([key2, { ...cursor, pending }]);
      outcome = "pending";
    } else if (event === "Stop") {
      logError(`${who} (${path}): ${r.reason}; read again at the next Stop`);
      outcome = "pending";
    } else {
      const reason = r.kind === "missing" && cursor.offset === 0 ? SESSION_NEVER_APPEARED : SESSION_UNREADABLE;
      logError(`${who} (${path}): ${r.reason}; dropped: ${reason}`);
      recordDrop(reason, { session, path });
      outcome = "dropped";
    }
  }
  const removes = [];
  if (!sub) {
    const missing = [];
    for (const k of subagentCursors(session)) {
      const { pending, ...c } = loadCursor(k);
      if (!pending || c.failed) continue;
      const w = `claude-code session ${session} subagent ${pending.agent}`;
      const r = tryRead(pending.path, c, true);
      if (r.ok) {
        entries.push(...toEntries(r.turns, true));
        saves.push([k, c.spooled ? { ...r.state, spooled: true } : r.state]);
      } else if (r.kind === "contract") {
        logError(`${w} (${pending.path}): ${r.reason}; nothing more is sent for it`);
        saves.push([k, { ...c, failed: r.reason }]);
      } else if (r.kind === "missing" && c.offset === 0) {
        missing.push([k, c, pending]);
      } else if (event === "SessionEnd") {
        logError(`${w} (${pending.path}): ${r.reason}; dropped: ${SUBAGENT_UNREADABLE}`);
        recordDrop(SUBAGENT_UNREADABLE, { session, agent: pending.agent, path: pending.path });
      }
    }
    if (missing.length > 0) {
      const { spawned, types } = spawnedBy(session, saves);
      for (const [k, c, pending] of missing) {
        const w = `claude-code session ${session} subagent ${pending.agent}`;
        const stops = (pending.stops ?? 0) + (event === "Stop" ? 1 : 0);
        const builtin = !spawned.has(pending.agent) && pending.type !== void 0 && !types.has(pending.type);
        if (event === "Stop" && stops < 2) {
          saves.push([k, { ...c, pending: { ...pending, stops } }]);
        } else if (builtin) {
          logError(`${w} (${pending.path}, agent_type ${pending.type}): no transcript, and no Agent call of the session spawned it: ${BUILTIN_AGENT}`);
          recordInfo(BUILTIN_AGENT, { session, agent: pending.agent, path: pending.path });
          removes.push(k);
        } else if (event === "SessionEnd") {
          logError(`${w} (${pending.path}): the transcript file does not exist; dropped: ${SUBAGENT_NEVER_APPEARED}`);
          recordDrop(SUBAGENT_NEVER_APPEARED, { session, agent: pending.agent, path: pending.path });
        } else {
          saves.push([k, { ...c, pending: { ...pending, stops } }]);
        }
      }
    }
  }
  const until = pairing.local ? Infinity : pairing.localUntil;
  const local = [];
  if (until !== void 0) {
    const later = [];
    for (const e of entries) (e.ts < until ? local : later).push(e);
    if (local.length > 0 && !opts.mapUsage) throw new Error("local calls to record and no usage mapping loaded");
    entries.splice(0, entries.length, ...later);
    if (later.length > 0) for (const s of saves) s[1] = { ...s[1], spooled: true };
  }
  const queued = entries.length;
  const atEdge = () => pairing.localUntil === void 0 || queued > 0 || cursor.spooled || subagentCursors(session).some((k) => loadCursor(k).spooled);
  const git = pairing.local || sub ? void 0 : cloneOutcomes(str(input.cwd) ?? process.cwd(), session, { git: opts.git });
  if (git) entries.push(...git.entries);
  if (event === "SessionEnd" && pairing.edge && atEdge()) entries.push(marker(session));
  if (local.length > 0) appendLocal(local.map((e) => pricedCall(e, opts.mapUsage)));
  appendSpool(entries);
  git?.done();
  if (event === "SessionEnd") clearSession(session);
  else {
    for (const [k, state] of saves) saveCursor(k, state);
    for (const k of removes) removeCursor(k);
  }
  if (entries.length > 0) (opts.startSender ?? startSender)();
  return { outcome, queued, recorded: local.length, event };
}
function spawnedBy(session, saves) {
  const fresh = new Map(saves);
  const spawned = /* @__PURE__ */ new Set();
  const types = /* @__PURE__ */ new Set();
  for (const k of [cursorKey(session), ...subagentCursors(session)]) {
    const c = fresh.get(k) ?? loadCursor(k);
    for (const a of c.spawned ?? []) spawned.add(a);
    for (const t of c.agentTypes ?? []) types.add(t);
  }
  return { spawned, types };
}
function tryRead(path, cursor, end) {
  try {
    const r = readTurns(path, cursor, end);
    recordGood(r.state.version);
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof ContractError) {
      const drift = recordFailure(e.version);
      return { ok: false, kind: "contract", reason: drift ? `${drift} (${e.reason})` : e.reason };
    }
    const code = e?.code;
    if (code === "ENOENT") return { ok: false, kind: "missing", reason: "the transcript file does not exist" };
    return { ok: false, kind: "unreadable", reason: `the transcript could not be read${typeof code === "string" ? ` (${code})` : ""}` };
  }
}
function marker(session) {
  return { v: 1, kind: "marker", key: `marker/${session}`, ts: Date.now(), sessionId: session };
}
function entry(t, session, sub, a) {
  const e = {
    v: 1,
    // The spool's key, and rule 1's for a call with no request id: the
    // event id is rule 2's from the session and the request where there is
    // one (send.ts, eventIdOf).
    key: `${session}/${t.messageId}`,
    ts: t.ts,
    model: t.model,
    usage: t.usage,
    tool: TOOL,
    sessionId: session,
    dev: { ...a.dev }
  };
  if (t.promptId) e.traceId = t.promptId;
  if (t.requestId) e.requestId = t.requestId;
  if (a.root) e.root = a.root;
  if (sub || t.agentId) e.subagent = true;
  if (t.partial) e.partial = true;
  if (a.team) e.team = a.team;
  if (a.module) e.module = a.module;
  if (a.release) e.release = a.release;
  return e;
}
function startSender() {
  try {
    const child = spawn(process.execPath, [process.argv[1], "send"], { detached: true, stdio: "ignore", env: process.env });
    child.unref();
  } catch (e) {
    logError(`hook: could not start the sender: ${e.message}`);
  }
}
var TOOL, AGENT_TYPE2, needsMapping, str;
var init_hook = __esm({
  "src/hook.ts"() {
    init_attribution();
    init_contract();
    init_fingerprint();
    init_transcript();
    init_cursor();
    init_drops();
    init_errors();
    init_costinput();
    init_ledger();
    init_pairing();
    init_spool();
    init_gitoutcomes();
    TOOL = "claude-code";
    AGENT_TYPE2 = /^[A-Za-z0-9_.:-]{1,64}$/;
    needsMapping = (p) => !!p && (p.local === true || p.localUntil !== void 0);
    str = (v) => typeof v === "string" && v.length > 0 ? v : void 0;
  }
});

// src/codexhook.ts
var codexhook_exports = {};
__export(codexhook_exports, {
  CODEX_TOOL: () => CODEX_TOOL,
  runCodexHook: () => runCodexHook
});
function runCodexHook(stdin, opts = {}) {
  const pairing = readPairing();
  if (!pairing) return { outcome: "not-paired", queued: 0 };
  if (pairing.local) return { outcome: "local", queued: 0 };
  if (!pairing.edge) return { outcome: "not-an-edge", queued: 0 };
  let input;
  try {
    input = JSON.parse(stdin);
  } catch {
    logError("codex hook: the hook input on stdin is not JSON");
    return { outcome: "bad-input", queued: 0 };
  }
  const event = str2(input.hook_event_name);
  if (event !== "Stop" && event !== "SubagentStart" && event !== "SessionEnd") return { outcome: "ignored", queued: 0 };
  const session = str2(input.session_id);
  const agent = str2(input.agent_id);
  if (!session || !SAFE_ID.test(session) || event === "SubagentStart" && (!agent || !SAFE_ID.test(agent))) {
    logError(`codex hook: ${event} input has no usable session_id${event === "SubagentStart" ? " or agent_id" : ""}`);
    return { outcome: "bad-input", queued: 0 };
  }
  const entries = [];
  if (event === "SessionEnd") {
    entries.push({ v: 1, kind: "marker", key: `marker/${session}`, ts: Date.now(), sessionId: session });
  } else {
    const conversation = event === "SubagentStart" ? agent : session;
    entries.push(claim(conversation, str2(input.cwd) ?? process.cwd(), event === "SubagentStart" ? session : void 0));
  }
  const queued = entries.length;
  const git = event === "SubagentStart" ? void 0 : cloneOutcomes(str2(input.cwd) ?? process.cwd(), session, { git: opts.git });
  if (git) entries.splice(event === "SessionEnd" ? 0 : entries.length, 0, ...git.entries);
  appendSpool(entries);
  git?.done();
  (opts.startSender ?? startSender)();
  return { outcome: "queued", queued };
}
function claim(conversation, cwd, parent) {
  const a = attribute(cwd, parent ?? conversation);
  const c = { v: 1, kind: "claim", key: `claim/${conversation}`, ts: Date.now(), sessionId: conversation, tool: CODEX_TOOL, dev: { ...a.dev } };
  if (parent) c.parentSessionId = parent;
  if (a.team) c.team = a.team;
  if (a.module) c.module = a.module;
  if (a.release) c.release = a.release;
  if (a.root) c.root = a.root;
  return c;
}
var CODEX_TOOL, str2;
var init_codexhook = __esm({
  "src/codexhook.ts"() {
    init_attribution();
    init_cursor();
    init_errors();
    init_hook();
    init_pairing();
    init_spool();
    init_gitoutcomes();
    CODEX_TOOL = "codex";
    str2 = (v) => typeof v === "string" && v.length > 0 ? v : void 0;
  }
});

// node_modules/@plevsy/sdk/dist/anthropic.js
var anthropic_exports = {};
__export(anthropic_exports, {
  anthropicUsage: () => anthropicUsage,
  wrapAnthropic: () => wrapAnthropic
});
function deliver(sink, make) {
  if (sink.recordCallDeferred) sink.recordCallDeferred(make);
  else sink.recordCall(make());
}
function isWrapped(o) {
  return typeof o === "object" && o !== null && o[WRAPPED] === true;
}
function wrapClient(client, spec2, rewrap) {
  if (isWrapped(client)) return client;
  const root = {};
  const proxy = wrapObject(client, spec2, root, rewrap);
  root.proxy = proxy;
  return proxy;
}
function wrapObject(target, spec2, root, rewrap) {
  const cache = /* @__PURE__ */ new Map();
  const proxy = new Proxy(target, {
    get(t, p) {
      if (p === WRAPPED) return true;
      if (p === "_client" && root.proxy && proxy !== root.proxy) return root.proxy;
      const v = Reflect.get(t, p, t);
      const hit = cache.get(p);
      if (hit && hit.src === v) return hit.out;
      const s = typeof p === "string" && Object.prototype.hasOwnProperty.call(spec2, p) ? spec2[p] : void 0;
      let out = v;
      if (typeof v === "function") {
        const fn = v;
        if (typeof s === "function") {
          out = (...args) => s(fn, t, args, proxy);
        } else if (s === "self") {
          out = (...args) => fn.apply(proxy, args);
        } else if (s === "client") {
          out = (...args) => {
            const r = fn.apply(t, args);
            return r && typeof r === "object" ? rewrap(r) : r;
          };
        } else {
          out = fn.bind(t);
        }
      } else if (s && typeof s === "object" && v && typeof v === "object") {
        out = wrapObject(v, s, root, rewrap);
      }
      cache.set(p, { src: v, out });
      return out;
    }
  });
  return proxy;
}
function safely(fn) {
  try {
    fn();
  } catch {
  }
}
function observe(result2, obs) {
  let settled = false;
  const guarded = (v) => {
    if (settled) return v;
    settled = true;
    try {
      return obs.value(v);
    } catch {
      return v;
    }
  };
  const failed = (e) => {
    if (settled) return;
    settled = true;
    safely(() => obs.error(e));
  };
  const api = result2;
  if (api && typeof api._thenUnwrap === "function" && typeof api.parseResponse === "function" && api.responsePromise && typeof api.responsePromise.then === "function") {
    const parse = api.parseResponse;
    api.parseResponse = function(client, props) {
      const parsed = parse.call(this, client, props);
      if (parsed && typeof parsed.then === "function") {
        parsed.then(guarded, failed);
      } else {
        guarded(parsed);
      }
      return parsed;
    };
    const thenUnwrap = api._thenUnwrap;
    api._thenUnwrap = function(transform) {
      return thenUnwrap.call(this, (v, props) => transform(guarded(v), props));
    };
    api.responsePromise.then(void 0, failed);
    return result2;
  }
  if (api && typeof api.then === "function") {
    return result2.then(guarded, (e) => {
      failed(e);
      throw e;
    });
  }
  return guarded(result2);
}
async function* observeIterator(src, obs) {
  let settled = false;
  try {
    for (; ; ) {
      const r = await src.next();
      if (r.done) break;
      let keep = true;
      try {
        keep = obs.chunk(r.value);
      } catch {
        keep = true;
      }
      if (keep !== false) yield r.value;
    }
    settled = true;
    safely(() => obs.end());
  } catch (e) {
    settled = true;
    safely(() => obs.error(e));
    throw e;
  } finally {
    if (!settled) {
      safely(() => obs.abandoned());
      await src.return?.();
    }
  }
}
function observeStream(stream, obs) {
  const s = stream;
  if (typeof s.iterator === "function") {
    const orig = s.iterator;
    s.iterator = function() {
      return observeIterator(orig.call(this), obs);
    };
    return stream;
  }
  if (typeof s[Symbol.asyncIterator] === "function") {
    return observeIterator(s[Symbol.asyncIterator](), obs);
  }
  return stream;
}
function errorInfo(err) {
  const e = err ?? {};
  const httpStatus = typeof e.status === "number" ? e.status : void 0;
  const name = typeof e.name === "string" ? e.name : "";
  let code = e.error?.error?.type ?? // Anthropic: { type: 'error', error: { type } }
  (typeof e.code === "string" ? e.code : void 0) ?? // OpenAI
  (typeof e.type === "string" ? e.type : void 0) ?? e.error?.type ?? e.error?.code;
  if (!code && typeof e.message === "string") {
    code = /"status"\s*:\s*"([A-Z_]+)"/.exec(e.message)?.[1];
  }
  if (!code) {
    if (/Timeout/i.test(name)) code = "timeout";
    else if (/Abort/i.test(name)) code = "aborted";
    else if (/Connection/i.test(name)) code = "connection_error";
    else code = httpStatus ? `http_${httpStatus}` : name || "error";
  }
  return { errorCode: String(code), httpStatus };
}
function begin(sink, provider2, endpoint, streaming, model) {
  let context;
  safely(() => {
    context = sink.getContext?.();
  });
  return {
    provider: provider2,
    endpoint,
    streaming,
    requestedModel: typeof model === "string" ? model : "unknown",
    context,
    startedAt: Date.now()
  };
}
function emitOk(sink, b, model, usage2, extra) {
  const latencyMs = Date.now() - b.startedAt;
  safely(
    () => deliver(sink, () => ({
      ...b.context,
      provider: b.provider,
      model: model || b.requestedModel,
      usage: force(usage2),
      ts: new Date(b.startedAt),
      request: {
        endpoint: b.endpoint,
        streaming: b.streaming,
        latencyMs,
        status: "ok",
        ...extra && force(extra)
      }
    }))
  );
}
function emitError(sink, b, err, model, usage2, extra) {
  const latencyMs = Date.now() - b.startedAt;
  safely(
    () => deliver(sink, () => {
      const info = errorInfo(err);
      return {
        ...b.context,
        provider: b.provider,
        model: model || b.requestedModel,
        usage: (usage2 && force(usage2)) ?? { inputTokens: 0, outputTokens: 0 },
        ts: new Date(b.startedAt),
        request: {
          endpoint: b.endpoint,
          streaming: b.streaming,
          latencyMs,
          status: "error",
          errorCode: info.errorCode,
          httpStatus: info.httpStatus,
          ...extra && force(extra)
        }
      };
    })
  );
}
function nonNeg(n2) {
  return typeof n2 === "number" && Number.isFinite(n2) ? Math.max(0, n2) : void 0;
}
function anthropicUsage(u) {
  const thinking = nonNeg(u?.output_tokens_details?.thinking_tokens) ?? 0;
  const output = nonNeg(u?.output_tokens) ?? 0;
  const out = {
    inputTokens: nonNeg(u?.input_tokens) ?? 0,
    outputTokens: Math.max(0, output - thinking)
  };
  const w5m = nonNeg(u?.cache_creation?.ephemeral_5m_input_tokens);
  const w1h = nonNeg(u?.cache_creation?.ephemeral_1h_input_tokens);
  if (w5m !== void 0 || w1h !== void 0) {
    out.cacheWriteTokens = w5m ?? 0;
    if (w1h) out.cacheWrite1hTokens = w1h;
  } else {
    const total = nonNeg(u?.cache_creation_input_tokens);
    if (total !== void 0) out.cacheWriteTokens = total;
  }
  const cacheRead = nonNeg(u?.cache_read_input_tokens);
  if (cacheRead !== void 0) out.cacheReadTokens = cacheRead;
  if (thinking > 0) out.reasoningTokens = Math.min(thinking, output);
  return out;
}
function flags(u, body) {
  const out = {};
  if (typeof u?.service_tier === "string" && u.service_tier) out.serviceTier = u.service_tier;
  if (u?.service_tier === "batch") out.batch = true;
  if (u?.speed === "fast" || u?.speed == null && body.speed === "fast") out.fastMode = true;
  if (typeof u?.inference_geo === "string" && u.inference_geo) out.region = u.inference_geo;
  return out;
}
function mergeUsage(into, from) {
  if (!from) return;
  for (const k of Object.keys(from)) {
    const v = from[k];
    if (v !== null && v !== void 0) into[k] = v;
  }
}
function createHandler(sink, endpoint) {
  return (orig, self, args) => {
    const body = args[0] ?? {};
    const streaming = body.stream === true;
    const base = begin(sink, "anthropic", endpoint, streaming, body.model);
    let result2;
    try {
      result2 = orig.apply(self, args);
    } catch (e) {
      emitError(sink, base, e);
      throw e;
    }
    if (!streaming) {
      return observe(result2, {
        value(msg) {
          emitOk(sink, base, msg?.model, () => anthropicUsage(msg?.usage), () => flags(msg?.usage, body));
          return msg;
        },
        error: (e) => emitError(sink, base, e)
      });
    }
    return observe(result2, {
      value(stream) {
        let model;
        const usage2 = {};
        let seen = false;
        return observeStream(stream, {
          chunk(ev) {
            if (ev.type === "message_start") {
              model = ev.message?.model;
              mergeUsage(usage2, ev.message?.usage);
              seen = true;
            } else if (ev.type === "message_delta") {
              mergeUsage(usage2, ev.usage);
            }
          },
          end: () => emitOk(sink, base, model, () => anthropicUsage(usage2), () => flags(usage2, body)),
          error: (e) => emitError(sink, base, e, model, seen ? () => anthropicUsage(usage2) : void 0, () => flags(usage2, body)),
          abandoned: () => emitError(sink, base, { name: "StreamAbandoned", code: "stream_abandoned" }, model, seen ? () => anthropicUsage(usage2) : void 0, () => flags(usage2, body))
        });
      },
      error: (e) => emitError(sink, base, e)
    });
  };
}
function spec(sink) {
  const messages = (endpoint) => ({
    create: createHandler(sink, endpoint),
    // Helpers that call create() internally: run them against the proxy.
    stream: "self",
    parse: "self",
    toolRunner: "self"
  });
  return {
    messages: messages("messages"),
    beta: { messages: messages("beta.messages") },
    withOptions: "client"
  };
}
function wrapAnthropic(client, plevsy) {
  const s = spec(plevsy);
  const rewrap = (c) => wrapClient(c, s, rewrap);
  return wrapClient(client, s, rewrap);
}
var WRAPPED, force;
var init_anthropic = __esm({
  "node_modules/@plevsy/sdk/dist/anthropic.js"() {
    WRAPPED = /* @__PURE__ */ Symbol.for("plevsy.wrapped");
    force = (v) => typeof v === "function" ? v() : v;
  }
});

// src/cmd/hook.ts
var hook_exports = {};
__export(hook_exports, {
  hookMain: () => hookMain
});
async function hookMain(argv = []) {
  if (argv[0] === "--tool" && argv[1] === "codex") {
    try {
      if (!process.stdin.isTTY) (await Promise.resolve().then(() => (init_codexhook(), codexhook_exports))).runCodexHook(readFileSync(0, "utf8"));
    } catch (e) {
      logError(`codex hook: ${e?.message ?? String(e)}`);
    }
    return 0;
  }
  const started = performance.now();
  let queued = 0;
  try {
    if (process.stdin.isTTY) {
      console.error("plevsy-dev hook reads a Claude Code hook input on stdin; it is run by the hooks, not by hand.");
      return 0;
    }
    const pairing = readPairing();
    const mapUsage = needsMapping(pairing) ? (await Promise.resolve().then(() => (init_anthropic(), anthropic_exports))).anthropicUsage : void 0;
    const r = runHook(readFileSync(0, "utf8"), { pairing, mapUsage });
    queued = r.queued;
    if (r.notice) {
      process.stdout.write(JSON.stringify({ systemMessage: r.notice }) + "\n");
      process.stderr.write(r.notice + "\n");
    }
  } catch (e) {
    logError(`hook: ${e?.message ?? String(e)}`);
  }
  if (process.env.PLEVSY_DEV_TIMING) process.stderr.write(JSON.stringify({ startMs: started, doneMs: performance.now(), queued }) + "\n");
  return 0;
}
var init_hook2 = __esm({
  "src/cmd/hook.ts"() {
    init_errors();
    init_hook();
    init_pairing();
  }
});

// src/edgeemail.ts
function withEmails(base, emails, onRefused, keyless = false) {
  return (async (input, init) => {
    if (keyless) init = withoutAuthorization(init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!new URL(url).pathname.endsWith("/v1/events") || typeof init?.body !== "string") return base(input, init);
    const body = JSON.parse(init.body);
    const events = body.events ?? [];
    const unmatched = events.filter((e) => typeof e.event_id !== "string" || !emails.has(e.event_id)).length;
    if (unmatched > 0) {
      onRefused(unmatched);
      throw new EmailUnmatched(unmatched);
    }
    for (const e of events) {
      const email = emails.get(e.event_id);
      if (email) e.dev = { ...e.dev ?? {}, email };
    }
    return base(input, { ...init, body: JSON.stringify(body) });
  });
}
function withoutAuthorization(init) {
  if (!init?.headers) return init;
  const headers = new Headers(init.headers);
  headers.delete("authorization");
  return { ...init, headers };
}
var NO_KEY, EmailUnmatched;
var init_edgeemail = __esm({
  "src/edgeemail.ts"() {
    NO_KEY = "plv_none";
    EmailUnmatched = class extends Error {
      constructor(count4) {
        super(`${count4} event${count4 === 1 ? "" : "s"} in a batch for the edge had no email mapped; the batch was not sent`);
        this.count = count4;
      }
      count;
    };
  }
});
function normalEmail(email) {
  return email.trim().toLowerCase();
}
function gitEmail(root) {
  try {
    const out = execFileSync("git", ["config", "user.email"], { cwd: root, stdio: ["ignore", "pipe", "ignore"], timeout: 2e3 });
    return normalEmail(out.toString("utf8")) || void 0;
  } catch {
    return void 0;
  }
}
var init_identity = __esm({
  "src/identity.ts"() {
  }
});
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}
function acquire() {
  const f = lockFile();
  mkdirSync(dirname(f), { recursive: true, mode: 448 });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(f, "wx", 384);
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return true;
    } catch (e) {
      if (e.code !== "EEXIST") return false;
      try {
        const pid = Number(readFileSync(f, "utf8"));
        const old = Date.now() - statSync(f).mtimeMs > STALE_MS;
        if (!old && Number.isInteger(pid) && pid > 0 && alive(pid)) return false;
        rmSync(f, { force: true });
      } catch {
      }
    }
  }
  return false;
}
function release() {
  try {
    if (Number(readFileSync(lockFile(), "utf8")) === process.pid) rmSync(lockFile(), { force: true });
  } catch {
  }
}
var STALE_MS;
var init_lock = __esm({
  "src/lock.ts"() {
    init_paths();
    STALE_MS = 6e4;
  }
});

// src/sent.ts
function readSent() {
  return readJson(sentFile()) ?? { days: {} };
}
function addSent(add2, last, now = Date.now()) {
  const log = readSent();
  if (add2.calls > 0 || add2.markers > 0 || add2.claims > 0 || add2.outcomes > 0 || add2.refusedNoEmail > 0) {
    const day2 = localDate(now);
    const d = { ...emptyTotals(), ...log.days[day2] };
    for (const k of Object.keys(d)) d[k] += add2[k];
    log.days[day2] = d;
  }
  for (const k of Object.keys(log.days).sort().slice(0, -KEEP_DAYS)) delete log.days[k];
  if (last) log.last = last;
  writeJson(sentFile(), log, 384);
}
function emptyTotals() {
  return { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, noRequestId: 0, noEmail: 0, refusedNoEmail: 0, markers: 0, claims: 0, outcomes: 0 };
}
var KEEP_DAYS;
var init_sent = __esm({
  "src/sent.ts"() {
    init_fsutil();
    init_paths();
    KEEP_DAYS = 14;
  }
});

// node_modules/@plevsy/sdk/dist/index.js
var dist_exports = {};
__export(dist_exports, {
  Plevsy: () => Plevsy,
  SDK_NAME: () => SDK_NAME,
  SDK_VERSION: () => SDK_VERSION,
  createPlevsy: () => createPlevsy,
  hashUserId: () => hashUserId,
  isUuidV7: () => isUuidV7,
  stableEventId: () => stableEventId,
  stableRequestEventId: () => stableRequestEventId
});
function findAls() {
  const g = globalThis;
  if (typeof g.AsyncLocalStorage === "function") return g.AsyncLocalStorage;
  try {
    const mod = g.process?.getBuiltinModule?.("node:async_hooks");
    if (mod && typeof mod.AsyncLocalStorage === "function") return mod.AsyncLocalStorage;
  } catch {
  }
  return void 0;
}
function mergeContext(base, over) {
  if (!over) return base;
  const out = { ...base };
  for (const k of Object.keys(over)) {
    const v = over[k];
    if (v === void 0) continue;
    if (k === "tags") {
      out.tags = { ...base.tags, ...v };
    } else {
      out[k] = v;
    }
  }
  return out;
}
function str3(v, max = 256) {
  if (v === void 0 || v === null) return void 0;
  const s = typeof v === "string" ? v : String(v);
  if (s.length === 0) return void 0;
  return s.length > max ? s.slice(0, max) : s;
}
function count2(v) {
  if (typeof v !== "number" || !Number.isFinite(v)) return void 0;
  return v <= 0 ? 0 : Math.round(v);
}
function provider(p) {
  return PROVIDERS.has(p) ? p : "other";
}
function wireUsage(u) {
  const out = {
    input_tokens: count2(u?.inputTokens) ?? 0,
    output_tokens: count2(u?.outputTokens) ?? 0
  };
  const cw = count2(u?.cacheWriteTokens);
  const cw1h = count2(u?.cacheWrite1hTokens);
  const cr = count2(u?.cacheReadTokens);
  const rt = count2(u?.reasoningTokens);
  if (cw !== void 0) out.cache_write_tokens = cw;
  if (cw1h !== void 0) out.cache_write_1h_tokens = cw1h;
  if (cr !== void 0) out.cache_read_tokens = cr;
  if (rt !== void 0) out.reasoning_tokens = rt;
  return out;
}
function wireRequest(r) {
  if (!r) return void 0;
  const out = {};
  const endpoint = str3(r.endpoint);
  if (endpoint) out.endpoint = endpoint;
  if (typeof r.streaming === "boolean") out.streaming = r.streaming;
  if (typeof r.batch === "boolean") out.batch = r.batch;
  if (typeof r.fastMode === "boolean") out.fast_mode = r.fastMode;
  const region = str3(r.region);
  if (region) out.region = region;
  const latency = count2(r.latencyMs);
  if (latency !== void 0) out.latency_ms = latency;
  if (r.status === "ok" || r.status === "error") out.status = r.status;
  const code = str3(r.errorCode);
  if (code) out.error_code = code;
  if (typeof r.httpStatus === "number" && r.httpStatus >= 100 && r.httpStatus <= 599) {
    out.http_status = Math.trunc(r.httpStatus);
  }
  const tier = str3(r.serviceTier);
  if (tier) out.service_tier = tier;
  return Object.keys(out).length ? out : void 0;
}
function wireDev(d) {
  if (!d) return void 0;
  const out = {};
  const set = (k, v) => {
    const s = str3(v);
    if (s) out[k] = s;
  };
  set("developer_id", d.developerId);
  set("ticket_id", d.ticketId);
  set("repo", d.repo);
  set("branch", d.branch);
  set("tool", d.tool);
  return Object.keys(out).length ? out : void 0;
}
function wireTags(...sources) {
  let out;
  let n2 = 0;
  for (const src of sources) {
    if (!src) continue;
    for (const k of Object.keys(src)) {
      if (k.length === 0 || k.length > 64 || CONTENT_KEYS.has(k)) continue;
      const v = str3(src[k]);
      if (v === void 0) continue;
      out ??= {};
      if (!(k in out)) {
        if (n2 >= 20) continue;
        n2++;
      }
      out[k] = v;
    }
  }
  return out;
}
function minuteStart(ms) {
  return new Date(ms - ms % 6e4).toISOString().replace(".000Z", "Z");
}
function toWire(e, userIdHash, sdk) {
  const ts = typeof e.ts === "number" ? new Date(e.ts).toISOString() : e.ts;
  const attr = { ...e.attr };
  if (userIdHash) attr.user_id_hash = userIdHash;
  if (e.kind === "llm_call") {
    const out2 = {
      kind: "llm_call",
      event_id: e.id,
      ts,
      provider: e.provider,
      model: e.model,
      usage: e.usage
    };
    if (e.request) out2.request = e.request;
    if (Object.keys(attr).length) out2.attr = attr;
    if (e.dev) out2.dev = e.dev;
    if (e.tags) out2.tags = e.tags;
    out2.sdk = sdk;
    if (e.release) out2.release = e.release;
    return out2;
  }
  const out = {
    kind: "use",
    event_id: e.id,
    ts,
    count: e.count,
    attr
  };
  if (e.action) out.action = e.action;
  if (e.release) out.release = e.release;
  if (e.tags) out.tags = e.tags;
  out.sdk = sdk;
  return out;
}
async function hashUserId(salt, userId) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(salt + userId));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += (bytes[i] + 256).toString(16).slice(1);
  return hex;
}
function eventsUrl(endpoint) {
  return endpoint.replace(/\/+$/, "") + "/v1/events";
}
function parseRetryAfter(value, nowMs = Date.now()) {
  if (!value) return void 0;
  const v = value.trim();
  if (/^\d+(\.\d+)?$/.test(v)) return Math.round(parseFloat(v) * 1e3);
  const at = Date.parse(v);
  if (Number.isNaN(at)) return void 0;
  return Math.max(0, at - nowMs);
}
function backoffMs(attempt, baseMs, maxMs, retryAfterMs, rand = Math.random) {
  const ceiling = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  const jittered = Math.round(rand() * ceiling);
  return retryAfterMs !== void 0 ? Math.max(retryAfterMs, jittered) : jittered;
}
function parseAccepted(body, sent) {
  const b = body ?? {};
  const rejected = [];
  if (Array.isArray(b.rejected)) {
    for (const r of b.rejected) {
      if (r && typeof r.index === "number") {
        rejected.push({ index: r.index, reason: typeof r.reason === "string" ? r.reason : "rejected" });
      }
    }
  }
  const accepted = typeof b.accepted === "number" ? b.accepted : sent - rejected.length;
  return { type: "ok", accepted, rejected };
}
async function send(opts, body, eventCount) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  let res;
  try {
    res = await opts.fetch(eventsUrl(opts.endpoint), {
      method: "POST",
      headers: {
        authorization: `Bearer ${opts.ingestKey}`,
        "content-type": "application/json"
      },
      body,
      signal: controller.signal
    });
  } catch (err) {
    return { type: "retry", message: `network error: ${err?.message ?? String(err)}`, cause: err };
  } finally {
    clearTimeout(timer);
  }
  if (res.status >= 200 && res.status < 300) {
    let parsed;
    try {
      const text = await res.text();
      parsed = text ? JSON.parse(text) : void 0;
    } catch {
      parsed = void 0;
    }
    return parseAccepted(parsed, eventCount);
  }
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 500);
  } catch {
  }
  const message = `hub answered ${res.status}${detail ? `: ${detail}` : ""}`;
  if (res.status === 413) return { type: "too_large", status: 413 };
  if (RETRY_STATUSES.has(res.status) || res.status >= 500) {
    return {
      type: "retry",
      status: res.status,
      retryAfterMs: parseRetryAfter(res.headers.get("retry-after")),
      message
    };
  }
  return { type: "fatal", status: res.status, message };
}
function uuidv7(now = Date.now()) {
  if (poolPos + 10 > POOL_SIZE) {
    crypto.getRandomValues(pool);
    poolPos = 0;
  }
  const p = poolPos;
  poolPos += 10;
  let ms = now;
  if (ms <= lastMs) {
    ms = lastMs;
    counter++;
    if (counter > 4095) {
      ms = ++lastMs;
      counter = pool[p] & 127;
    }
  } else {
    lastMs = ms;
    counter = pool[p] & 127;
  }
  const hi = Math.floor(ms / 16777216);
  const lo = ms % 16777216;
  return HEX[hi >>> 16 & 255] + HEX[hi >>> 8 & 255] + HEX[hi & 255] + HEX[lo >>> 16 & 255] + "-" + HEX[lo >>> 8 & 255] + HEX[lo & 255] + "-" + HEX[112 | counter >>> 8 & 15] + HEX[counter & 255] + "-" + HEX[128 | pool[p + 1] & 63] + HEX[pool[p + 2]] + "-" + HEX[pool[p + 3]] + HEX[pool[p + 4]] + HEX[pool[p + 5]] + HEX[pool[p + 6]] + HEX[pool[p + 7]] + HEX[pool[p + 8]];
}
function isUuidV7(s) {
  return typeof s === "string" && V7.test(s);
}
async function stableEventId(ms, key2) {
  if (!Number.isInteger(ms) || ms < 0 || ms > 281474976710655) throw new RangeError("stableEventId: ms must be a Unix time in milliseconds");
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key2)));
  const hi = Math.floor(ms / 16777216);
  const lo = ms % 16777216;
  return HEX[hi >>> 16 & 255] + HEX[hi >>> 8 & 255] + HEX[hi & 255] + HEX[lo >>> 16 & 255] + "-" + HEX[lo >>> 8 & 255] + HEX[lo & 255] + "-" + HEX[112 | h[0] & 15] + HEX[h[1]] + "-" + HEX[128 | h[2] & 63] + HEX[h[3]] + "-" + HEX[h[4]] + HEX[h[5]] + HEX[h[6]] + HEX[h[7]] + HEX[h[8]] + HEX[h[9]];
}
async function stableRequestEventId(tool, sessionId, requestId) {
  for (const [name, v] of [["tool", tool], ["sessionId", sessionId], ["requestId", requestId]]) {
    if (typeof v !== "string" || v === "") throw new TypeError(`stableRequestEventId: ${name} must be a non-empty string`);
  }
  const h = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`plevsy-event-id/2\0${tool}\0${sessionId}\0${requestId}`))
  );
  return HEX[h[0]] + HEX[h[1]] + HEX[h[2]] + HEX[h[3]] + "-" + HEX[h[4]] + HEX[h[5]] + "-" + HEX[112 | h[6] & 15] + HEX[h[7]] + "-" + HEX[128 | h[8] & 63] + HEX[h[9]] + "-" + HEX[h[10]] + HEX[h[11]] + HEX[h[12]] + HEX[h[13]] + HEX[h[14]] + HEX[h[15]];
}
function env(name) {
  const g = globalThis;
  try {
    const v = g.process?.env?.[name];
    if (v) return v;
  } catch {
  }
  try {
    return g.Deno?.env?.get(name) || void 0;
  } catch {
    return void 0;
  }
}
function isEdgeRuntime() {
  const g = globalThis;
  return g.navigator?.userAgent === "Cloudflare-Workers" || typeof g.EdgeRuntime === "string";
}
function utf8Length(s) {
  let n2 = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 128) n2 += 1;
    else if (c < 2048) n2 += 2;
    else if (c >= 55296 && c <= 56319) {
      n2 += 4;
      i++;
    } else n2 += 3;
  }
  return n2;
}
function createPlevsy(config) {
  return new Plevsy(config);
}
var ContextManager, SCHEMA, MAX_BATCH, MAX_BODY_BYTES, PROVIDERS, CONTENT_KEYS, encoder, UserHasher, BoundedQueue, RETRY_STATUSES, HEX, POOL_SIZE, pool, poolPos, lastMs, counter, V7, MAX_COUNT, SEP, UseAggregator, SDK_NAME, SDK_VERSION, SDK, ENVELOPE_BYTES, MAX_RETRIES, nextTask, sleep, Plevsy;
var init_dist = __esm({
  "node_modules/@plevsy/sdk/dist/index.js"() {
    ContextManager = class {
      global = {};
      als;
      constructor(alsClass) {
        const Als = alsClass === null ? void 0 : alsClass ?? findAls();
        this.als = Als ? new Als() : void 0;
      }
      get propagates() {
        return this.als !== void 0;
      }
      current() {
        const scope = this.als?.getStore();
        return scope ? scope.ctx : this.global;
      }
      run(ctx, fn) {
        const scope = { ctx: mergeContext(this.current(), ctx) };
        return this.als ? this.als.run(scope, () => fn(scope)) : fn(scope);
      }
      /**
       * Inside a withContext() scope, merges into that scope (and whatever it
       * starts from then on). Outside any scope, merges into the process-wide
       * context every scope starts from.
       */
      set(ctx) {
        const scope = this.als?.getStore();
        if (scope) scope.ctx = mergeContext(scope.ctx, ctx);
        else this.global = mergeContext(this.global, ctx);
      }
    };
    SCHEMA = "plevsy.event.v3";
    MAX_BATCH = 1e3;
    MAX_BODY_BYTES = 256 * 1024;
    PROVIDERS = /* @__PURE__ */ new Set([
      "anthropic",
      "openai",
      "google",
      "azure_openai",
      "bedrock",
      "mistral",
      "other"
    ]);
    CONTENT_KEYS = /* @__PURE__ */ new Set([
      "prompt",
      "messages",
      "completion",
      "content",
      "input_text",
      "user_id"
    ]);
    encoder = new TextEncoder();
    UserHasher = class {
      constructor(salt, maxEntries = 1e4) {
        this.salt = salt;
        this.maxEntries = maxEntries;
      }
      salt;
      maxEntries;
      cache = /* @__PURE__ */ new Map();
      async hash(userId) {
        const hit = this.cache.get(userId);
        if (hit !== void 0) {
          this.cache.delete(userId);
          this.cache.set(userId, hit);
          return hit;
        }
        const h = await hashUserId(this.salt, userId);
        this.cache.set(userId, h);
        if (this.cache.size > this.maxEntries) {
          this.cache.delete(this.cache.keys().next().value);
        }
        return h;
      }
    };
    BoundedQueue = class {
      constructor(capacity) {
        this.capacity = capacity;
        if (!(capacity >= 1)) throw new RangeError("capacity must be at least 1");
        this.buf = new Array(capacity);
      }
      capacity;
      buf;
      head = 0;
      len = 0;
      get size() {
        return this.len;
      }
      /** Appends; returns the entry dropped to make room, if any. */
      push(item) {
        let dropped;
        if (this.len === this.capacity) {
          dropped = this.shift();
        }
        this.buf[(this.head + this.len) % this.capacity] = item;
        this.len++;
        return dropped;
      }
      shift() {
        if (this.len === 0) return void 0;
        const item = this.buf[this.head];
        this.buf[this.head] = void 0;
        this.head = (this.head + 1) % this.capacity;
        this.len--;
        return item;
      }
      /**
       * Puts items back at the front, in order, for a batch that must be sent
       * again. Returns how many were dropped because newer entries filled the room.
       */
      unshiftAll(items) {
        let dropped = 0;
        for (let i = items.length - 1; i >= 0; i--) {
          if (this.len === this.capacity) {
            dropped += i + 1;
            break;
          }
          this.head = (this.head - 1 + this.capacity) % this.capacity;
          this.buf[this.head] = items[i];
          this.len++;
        }
        return dropped;
      }
      take(n2) {
        const out = [];
        while (out.length < n2 && this.len > 0) out.push(this.shift());
        return out;
      }
    };
    RETRY_STATUSES = /* @__PURE__ */ new Set([408, 429]);
    HEX = [];
    for (let i = 0; i < 256; i++) HEX.push((i + 256).toString(16).slice(1));
    POOL_SIZE = 8 * 1024;
    pool = new Uint8Array(POOL_SIZE);
    poolPos = POOL_SIZE;
    lastMs = -1;
    counter = 0;
    V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    MAX_COUNT = 1e9;
    SEP = "\0";
    UseAggregator = class {
      constructor(maxKeys) {
        this.maxKeys = maxKeys;
      }
      maxKeys;
      buckets = /* @__PURE__ */ new Map();
      get size() {
        return this.buckets.size;
      }
      /** Returns false when the bucket limit is reached and the use was not counted. */
      add(u, nowMs) {
        const minute = nowMs - nowMs % 6e4;
        const a = u.attr;
        let key2 = minute + SEP + (a.feature ?? "") + SEP + (a.module ?? "") + SEP + (a.team ?? "") + SEP + (a.service ?? "") + SEP + (a.customer_id ?? "") + SEP + (u.userId ?? "") + SEP + (u.action ?? "") + SEP + (u.release ?? "");
        if (u.tags) {
          for (const k of Object.keys(u.tags).sort()) key2 += SEP + k + "=" + u.tags[k];
        }
        const b = this.buckets.get(key2);
        if (b) {
          b.input.count += u.count;
          return true;
        }
        if (this.buckets.size >= this.maxKeys) return false;
        this.buckets.set(key2, { minute, input: { ...u } });
        return true;
      }
      /** Seals every bucket whose minute started before `beforeMs` (all, if omitted). */
      seal(beforeMs = Infinity) {
        const out = [];
        for (const [key2, b] of this.buckets) {
          if (b.minute >= beforeMs) continue;
          this.buckets.delete(key2);
          const ts = minuteStart(b.minute);
          let remaining = b.input.count;
          while (remaining > 0) {
            const n2 = Math.min(remaining, MAX_COUNT);
            remaining -= n2;
            const e = {
              kind: "use",
              id: uuidv7(),
              ts,
              count: n2,
              attr: b.input.attr
            };
            if (b.input.userId) e.userId = b.input.userId;
            if (b.input.action) e.action = b.input.action;
            if (b.input.release) e.release = b.input.release;
            if (b.input.tags) e.tags = b.input.tags;
            out.push(e);
          }
        }
        return out;
      }
    };
    SDK_NAME = "@plevsy/sdk";
    SDK_VERSION = "0.3.1";
    SDK = { name: SDK_NAME, version: SDK_VERSION, lang: "typescript" };
    ENVELOPE_BYTES = `{"schema":"${SCHEMA}","events":[]}`.length;
    MAX_RETRIES = 8;
    nextTask = typeof globalThis.setImmediate === "function" ? (fn) => {
      const t = globalThis.setImmediate(fn);
      t.unref?.();
    } : (fn) => {
      setTimeout(fn, 0);
    };
    sleep = (ms) => new Promise((resolve3) => {
      const t = setTimeout(resolve3, ms);
      t.unref?.();
    });
    Plevsy = class {
      transport;
      release;
      defaults;
      hasher;
      queue;
      uses;
      ctx;
      maxBatch;
      maxBatchBytes;
      flushIntervalMs;
      retryBaseMs;
      retryMaxMs;
      onError;
      log;
      devBlock;
      deferred = [];
      deferredScheduled = false;
      timer;
      draining;
      batchCap;
      closed = false;
      reported = /* @__PURE__ */ new Set();
      counters = { queued: 0, sent: 0, rejected: 0, dropped: 0, overflowed: 0, retries: 0 };
      constructor(config = {}) {
        this.onError = config.onError;
        this.log = typeof config.debug === "function" ? config.debug : config.debug ? (m) => console.debug(`[plevsy] ${m}`) : void 0;
        const endpoint = config.endpoint ?? env("PLEVSY_ENDPOINT");
        const ingestKey = config.ingestKey ?? env("PLEVSY_INGEST_KEY");
        const f = config.fetch ?? globalThis.fetch?.bind(globalThis);
        if (endpoint && ingestKey && f) {
          this.transport = {
            endpoint,
            ingestKey,
            timeoutMs: config.requestTimeoutMs ?? 1e4,
            fetch: f
          };
        } else {
          const missing = [!endpoint && "endpoint (PLEVSY_ENDPOINT)", !ingestKey && "ingestKey (PLEVSY_INGEST_KEY)", !f && "fetch"].filter(Boolean).join(", ");
          this.reportOnce("config", { code: "config", message: `Plevsy is disabled: missing ${missing}. Nothing will be sent.` });
        }
        this.release = str3(config.release ?? env("PLEVSY_RELEASE"), 64);
        this.defaults = config.defaults ?? {};
        const salt = config.userSalt ?? env("PLEVSY_USER_SALT");
        this.hasher = salt ? new UserHasher(salt) : void 0;
        this.maxBatch = Math.max(1, Math.min(MAX_BATCH, config.maxBatch ?? 500));
        this.batchCap = this.maxBatch;
        this.maxBatchBytes = Math.max(1024, Math.min(MAX_BODY_BYTES, config.maxBatchBytes ?? MAX_BODY_BYTES - 4096));
        this.queue = new BoundedQueue(Math.max(1, config.maxQueue ?? 1e4));
        this.uses = new UseAggregator(Math.max(1, config.maxUseKeys ?? 1e4));
        this.ctx = new ContextManager(config.asyncLocalStorage);
        this.flushIntervalMs = config.flushIntervalMs ?? (isEdgeRuntime() ? 0 : 2e3);
        this.retryBaseMs = config.retryBaseMs ?? 500;
        this.retryMaxMs = config.retryMaxMs ?? 3e4;
        if (config.exitHooks) this.installExitHooks();
      }
      // ---- attribution ------------------------------------------------------
      /** Runs fn with ctx merged over the current context. The scope is also passed to fn. */
      withContext(ctx, fn) {
        return this.ctx.run(ctx ?? {}, (s) => fn(this.scopeHandle(s)));
      }
      /** Merges into the current withContext() scope, or into the process-wide context outside one. */
      setContext(ctx) {
        try {
          this.ctx.set(ctx);
        } catch (err) {
          this.internal(err);
        }
      }
      getContext() {
        return this.ctx.current();
      }
      /** Whether withContext() scopes follow async calls in this runtime. */
      get contextPropagates() {
        return this.ctx.propagates;
      }
      /** Sets the dev block sent with every call from here on; null clears it. */
      dev(block) {
        this.devBlock = block ? wireDev(block) : void 0;
      }
      // ---- recording ----------------------------------------------------------
      /**
       * Records one call. On the call path this only takes the time, the context
       * and a shallow copy of `call`; the event is built, and its id assigned, on
       * the next task — or by flush()/shutdown(), which take pending records
       * first. Either way the id is fixed before the event is first sent.
       */
      recordCall(call) {
        this.recordIn(this.ctx.current(), call);
      }
      recordIn(base, call) {
        try {
          if (!this.transport || this.closed) return;
          const snap = {
            ...call,
            usage: { ...call.usage },
            request: call.request && { ...call.request },
            tags: call.tags && { ...call.tags },
            dev: call.dev && { ...call.dev }
          };
          this.defer({ base, call: snap, ms: Date.now(), dev: this.devBlock });
        } catch (err) {
          this.internal(err);
        }
      }
      recordUse(use) {
        this.recordUseIn(this.ctx.current(), use);
      }
      /**
       * For the provider wrappers: `make` builds the record after the current
       * task, so the response reaches the application first.
       */
      recordCallDeferred(make) {
        this.deferMake(this.ctx.current(), make);
      }
      deferMake(base, make) {
        if (!this.transport || this.closed) return;
        this.defer({ base, make, ms: Date.now(), dev: this.devBlock });
      }
      defer(d) {
        this.deferred.push(d);
        if (!this.deferredScheduled) {
          this.deferredScheduled = true;
          nextTask(() => this.runDeferred());
        }
      }
      runDeferred() {
        this.deferredScheduled = false;
        const items = this.deferred;
        if (items.length === 0) return;
        this.deferred = [];
        for (const d of items) this.build(d);
      }
      build(d) {
        try {
          const call = d.call ?? d.make();
          const c = mergeContext(d.base, call);
          const given = call.ts instanceof Date ? call.ts.getTime() : NaN;
          const ms = Number.isFinite(given) ? given : d.ms;
          if (call.eventId !== void 0 && !isUuidV7(call.eventId)) {
            this.counters.dropped++;
            this.report({ code: "event_id_invalid", message: `eventId must be a UUID v7 (lower case); the call was not sent.`, eventId: String(call.eventId) });
            return;
          }
          const e = {
            kind: "llm_call",
            id: call.eventId ?? uuidv7(ms),
            ts: ms,
            provider: provider(call.provider),
            model: str3(call.model, 128) ?? "unknown",
            usage: wireUsage(call.usage),
            attr: this.attr(c, true)
          };
          const request = wireRequest(call.request);
          if (request) e.request = request;
          const userId = this.userId(c.userId);
          if (userId) e.userId = userId;
          const tags = c.tags && wireTags(c.tags);
          if (tags) e.tags = tags;
          const dev = call.dev ? wireDev(call.dev) : d.dev;
          if (dev) e.dev = dev;
          const release2 = str3(call.release, 64) ?? this.release;
          if (release2) e.release = release2;
          this.enqueue(e);
        } catch (err) {
          this.internal(err);
        }
      }
      recordUseIn(base, use) {
        try {
          if (!this.transport || this.closed) return;
          const c = mergeContext(
            { feature: base.feature, module: base.module, team: base.team, service: base.service, customerId: base.customerId, userId: base.userId, tags: base.tags },
            use
          );
          const attr = this.attr(c, false);
          if (!attr.feature?.trim() && !attr.module?.trim()) {
            this.report({ code: "use_invalid", message: "recordUse() needs a feature or a module; the use was not counted." });
            return;
          }
          const n2 = use.count ?? 1;
          if (!Number.isInteger(n2) || n2 < 1) {
            this.report({ code: "use_invalid", message: `recordUse() count must be a positive integer, got ${String(n2)}; the use was not counted.` });
            return;
          }
          const u = { attr, count: n2 };
          const userId = this.userId(c.userId);
          if (userId) u.userId = userId;
          const action = str3(use.action, 64);
          if (action) u.action = action;
          if (this.release) u.release = this.release;
          const tags = c.tags && wireTags(c.tags);
          if (tags) u.tags = tags;
          if (!this.uses.add(u, Date.now())) {
            this.counters.overflowed += n2;
            this.reportOnce("use_keys", { code: "queue_overflow", message: "Too many distinct use combinations this minute (maxUseKeys); further new combinations are not counted until the next flush." });
            return;
          }
          this.startTimer();
        } catch (err) {
          this.internal(err);
        }
      }
      attr(c, isCall2) {
        const a = {};
        const feature = str3(c.feature ?? this.defaults.feature);
        const module = str3(c.module ?? this.defaults.module);
        const team = str3(c.team ?? this.defaults.team);
        const service = str3(c.service ?? this.defaults.service);
        const customer = str3(c.customerId);
        if (feature) a.feature = feature;
        if (module) a.module = module;
        if (team) a.team = team;
        if (service) a.service = service;
        if (customer) a.customer_id = customer;
        if (isCall2) {
          const session = str3(c.sessionId);
          const trace = str3(c.traceId);
          if (session) a.session_id = session;
          if (trace) a.trace_id = trace;
        }
        return a;
      }
      userId(id) {
        if (id === void 0 || id === null || id === "") return void 0;
        if (!this.hasher) {
          this.reportOnce("salt", {
            code: "salt_missing",
            message: "A userId was given but no salt is configured, so it was dropped: unsalted hashes of user ids can be reversed. Set `userSalt` in createPlevsy() or the PLEVSY_USER_SALT environment variable."
          });
          return void 0;
        }
        return String(id);
      }
      enqueue(e) {
        const dropped = this.queue.push(e);
        this.counters.queued++;
        if (dropped) {
          this.counters.overflowed++;
          this.reportOnce("overflow", { code: "queue_overflow", message: "The event queue is full (maxQueue); the oldest events are being dropped. See stats().overflowed." });
        }
        this.startTimer();
        if (this.queue.size >= this.batchCap && this.flushIntervalMs > 0 && !this.draining) {
          const t = setTimeout(() => void this.drainSafe(), 0);
          t.unref?.();
        }
      }
      // ---- delivery -----------------------------------------------------------
      startTimer() {
        if (this.timer || this.flushIntervalMs <= 0 || this.closed) return;
        this.timer = setInterval(() => {
          this.sealUses(false);
          if (this.queue.size > 0 && !this.draining) void this.drainSafe();
        }, this.flushIntervalMs);
        this.timer.unref?.();
      }
      sealUses(all) {
        const now = Date.now();
        const sealed = this.uses.seal(all ? Infinity : now - now % 6e4);
        for (const u of sealed) this.enqueue(u);
      }
      /** Sends everything queued, including the uses of the minute still open. */
      async flush() {
        try {
          this.runDeferred();
          this.sealUses(true);
          await this.drainSafe();
        } catch (err) {
          this.internal(err);
        }
      }
      /**
       * Flushes with a deadline, then stops. Events still unsent at the deadline
       * are dropped and reported, and their ids returned.
       */
      async shutdown(opts = {}) {
        const result2 = { unsent: [] };
        if (this.closed) return result2;
        try {
          this.runDeferred();
          this.sealUses(true);
          this.closed = true;
          if (this.timer) clearInterval(this.timer);
          this.timer = void 0;
          const deadline = Date.now() + (opts.timeoutMs ?? 5e3);
          await this.drainSafe(deadline);
          const left = this.queue.size;
          if (left > 0) {
            for (const e of this.queue.take(left)) result2.unsent.push(e.id);
            this.counters.dropped += left;
            this.report({ code: "dropped", message: `Shutdown deadline reached with ${left} events unsent; they were dropped.`, count: left });
          }
        } catch (err) {
          this.internal(err);
        }
        return result2;
      }
      stats() {
        return { ...this.counters };
      }
      drainSafe(deadline) {
        if (!this.transport) return Promise.resolve();
        const run2 = async () => {
          while (this.draining) await this.draining.catch(() => void 0);
          const p = this.drain(deadline).catch((err) => this.internal(err));
          this.draining = p;
          try {
            await p;
          } finally {
            if (this.draining === p) this.draining = void 0;
          }
        };
        return run2();
      }
      async drain(deadline) {
        const t = this.transport;
        while (this.queue.size > 0) {
          const batch = await this.nextBatch();
          if (!batch) continue;
          const { items, body } = batch;
          let attempt = 0;
          for (; ; ) {
            attempt++;
            const outcome = await send(t, body, items.length);
            if (outcome.type === "ok") {
              this.batchCap = this.maxBatch;
              this.counters.sent += outcome.accepted;
              for (const r of outcome.rejected) {
                const e = items[r.index];
                this.counters.rejected++;
                this.report({
                  code: "rejected",
                  message: `The hub rejected event ${r.index}${e ? ` (${e.kind} ${e.id})` : ""}: ${r.reason}`,
                  eventIndex: r.index,
                  eventId: e?.id,
                  kind: e?.kind,
                  reason: r.reason
                });
              }
              this.log?.(`sent ${items.length} events, ${outcome.accepted} accepted`);
              break;
            }
            if (outcome.type === "too_large") {
              if (items.length > 1) {
                this.batchCap = Math.max(1, Math.ceil(items.length / 2));
                this.requeue(items);
              } else {
                this.drop(items, `The hub refused a single event as too large (413).`, 413);
              }
              break;
            }
            if (outcome.type === "fatal") {
              this.drop(items, `Events were not accepted and will not be retried: ${outcome.message}`, outcome.status);
              break;
            }
            const wait = backoffMs(attempt, this.retryBaseMs, this.retryMaxMs, outcome.retryAfterMs);
            const outOfTime = deadline !== void 0 && Date.now() + wait > deadline;
            if (attempt >= MAX_RETRIES || outOfTime) {
              this.requeue(items);
              this.report({ code: outcome.status ? "http" : "network", message: `${outcome.message}; ${items.length} events kept for the next flush.`, httpStatus: outcome.status, count: items.length, cause: outcome.cause });
              return;
            }
            this.counters.retries++;
            this.report({ code: outcome.status ? "http" : "network", message: `${outcome.message}; retrying in ${wait} ms.`, httpStatus: outcome.status, count: items.length, retryInMs: wait, cause: outcome.cause });
            await sleep(wait);
          }
        }
      }
      async nextBatch() {
        const taken = this.queue.take(this.batchCap);
        const items = [];
        const parts = [];
        let bytes = ENVELOPE_BYTES;
        for (let i = 0; i < taken.length; i++) {
          const e = taken[i];
          const hash = e.userId && this.hasher ? await this.hasher.hash(e.userId) : void 0;
          const json = JSON.stringify(toWire(e, hash, SDK));
          const size = utf8Length(json) + (parts.length ? 1 : 0);
          if (bytes + size > this.maxBatchBytes) {
            if (parts.length === 0) {
              this.drop([e], `An event of ${size} bytes exceeds the request limit and was dropped.`);
              continue;
            }
            this.requeue(taken.slice(i));
            break;
          }
          bytes += size;
          parts.push(json);
          items.push(e);
        }
        if (items.length === 0) return void 0;
        return { items, body: `{"schema":"${SCHEMA}","events":[${parts.join(",")}]}` };
      }
      requeue(items) {
        const lost = this.queue.unshiftAll(items);
        if (lost > 0) {
          this.counters.overflowed += lost;
          this.reportOnce("overflow", { code: "queue_overflow", message: "The event queue is full (maxQueue); the oldest events are being dropped. See stats().overflowed." });
        }
      }
      drop(items, message, status) {
        this.counters.dropped += items.length;
        this.report({ code: status ? "http" : "dropped", message, httpStatus: status, count: items.length });
      }
      // ---- reporting ------------------------------------------------------------
      report(e) {
        this.log?.(`${e.code}: ${e.message}`);
        if (!this.onError) return;
        try {
          this.onError(e);
        } catch {
        }
      }
      reportOnce(key2, e) {
        if (this.reported.has(key2)) return;
        this.reported.add(key2);
        this.report(e);
      }
      internal(err) {
        this.report({ code: "internal", message: `Internal SDK error: ${err?.message ?? String(err)}`, cause: err });
      }
      scopeHandle(s) {
        return {
          get context() {
            return s.ctx;
          },
          getContext: () => s.ctx,
          recordCall: (call) => this.recordIn(s.ctx, call),
          recordCallDeferred: (make) => this.deferMake(s.ctx, make),
          recordUse: (use) => this.recordUseIn(s.ctx, use)
        };
      }
      installExitHooks() {
        const proc = globalThis.process;
        if (!proc?.once) return;
        proc.once("beforeExit", () => void this.shutdown());
        for (const sig of ["SIGTERM", "SIGINT"]) {
          const handler = () => {
            void this.shutdown().finally(() => {
              if ((proc.listenerCount?.(sig) ?? 0) === 0) proc.kill?.(proc.pid, sig);
            });
          };
          proc.once(sig, handler);
        }
      }
    };
  }
});
async function runSend(opts = {}) {
  const pairing = readPairing();
  if (!pairing) return { sent: 0, rejected: 0, kept: 0, skipped: "not-paired" };
  if (pairing.local) return { sent: 0, rejected: 0, kept: 0, skipped: "local" };
  if (!acquire()) return { sent: 0, rejected: 0, kept: 0, skipped: "locked" };
  try {
    for (const f of takenFiles()) {
      const pid = Number(/\.(\d+)\.jsonl$/.exec(f)?.[1]);
      if (pid !== process.pid) returnToSpool(f, spoolDays(pairing));
    }
    const total = { sent: 0, rejected: 0, kept: 0 };
    for (let pass = 0; pass < 3; pass++) {
      const taken = takeSpool();
      if (!taken) break;
      const r = await sendTaken(taken, pairing, opts);
      total.sent += r.sent;
      total.rejected += r.rejected;
      total.kept += r.kept;
      total.markers = (total.markers ?? 0) + (r.markers ?? 0);
      total.claims = (total.claims ?? 0) + (r.claims ?? 0);
      total.outcomes = (total.outcomes ?? 0) + (r.outcomes ?? 0);
      if (r.kept > 0) break;
    }
    if (total.sent + total.rejected + total.kept + (total.markers ?? 0) + (total.claims ?? 0) + (total.outcomes ?? 0) === 0) total.skipped = "empty";
    return total;
  } finally {
    release();
  }
}
async function sendTaken(taken, pairing, opts) {
  const read2 = readDeduped(taken);
  recordTooLong(read2.tooLong);
  const late = [];
  const tail = forEachEntry(taken, (e) => late.push(e), read2.offset);
  recordTooLong(tail.tooLong);
  const pending = withinHorizon(read2.entries, spoolDays(pairing));
  const entries = pending.filter(isCall);
  const claims = pending.filter(isClaim);
  const outcomes = pending.filter(isOutcome);
  const markers = pending.filter(isMarker);
  writeEntries(taken, [...pending, ...late]);
  const sdk = { ...await Promise.resolve().then(() => (init_dist(), dist_exports)), ...await Promise.resolve().then(() => (init_anthropic(), anthropic_exports)) };
  const mapUsage = (u) => sdk.anthropicUsage(u);
  const base = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? SEND_TIMEOUT_MS;
  const byRoot = /* @__PURE__ */ new Map();
  const back = [];
  let sent = 0;
  let rejected = 0;
  let fatal;
  for (let i = 0; i < entries.length; i += BATCH) {
    const r = await sendBatch(entries.slice(i, i + BATCH), pairing, base, timeoutMs, byRoot, sdk, mapUsage);
    sent += r.sent;
    rejected += r.rejected;
    back.push(...r.keep);
    appendLedger(r.accepted);
    addSent(r.totals, void 0);
    const rest = entries.slice(i + BATCH);
    if (r.keep.length > 0 || r.fatal) {
      fatal = r.fatal;
      if (r.refused > 0) recordDrop(batchRefused(r.fatal.httpStatus), { session: r.lastSession }, Date.now(), r.refused);
      back.push(...rest);
      break;
    }
    writeEntries(taken, [...rest, ...claims, ...outcomes, ...markers, ...late]);
  }
  const totals = emptyTotals();
  let claimsSent = 0;
  for (const c of claims) {
    if (!pairing.edge) {
      recordDrop(CLAIM_WITHOUT_EDGE, { session: c.sessionId });
      continue;
    }
    const r = await sendClaim(c, pairing, base, timeoutMs);
    if (r === "sent") claimsSent++;
    else if (r === "kept") back.push(c);
    else {
      logError(`edge refused the Codex session claim for ${c.sessionId}: ${r}`);
      recordDrop(CLAIM_REFUSED, { session: c.sessionId });
    }
  }
  totals.claims += claimsSent;
  let outcomesSent = 0;
  if (outcomes.length > 0 && !pairing.edge) recordDrop(OUTCOME_WITHOUT_EDGE, {}, Date.now(), outcomes.length);
  else {
    for (let i = 0; i < outcomes.length; i += OUTCOME_BATCH) {
      const chunk = outcomes.slice(i, i + OUTCOME_BATCH);
      const r = await sendOutcomes(chunk, pairing, base, timeoutMs);
      if (r === "kept") {
        back.push(...outcomes.slice(i));
        break;
      }
      if (typeof r === "string") {
        logError(`edge refused ${chunk.length} git outcome${chunk.length === 1 ? "" : "s"}: ${r}`);
        recordDrop(OUTCOME_REFUSED, {}, Date.now(), chunk.length);
        continue;
      }
      outcomesSent += r.taken;
      if (r.outside > 0) recordDrop(OUTCOME_OUTSIDE_WINDOW, {}, Date.now(), r.outside);
    }
  }
  totals.outcomes += outcomesSent;
  const waiting = new Set(back.filter((e) => !isOutcome(e)).map((e) => isClaim(e) && e.parentSessionId || e.sessionId));
  let markersSent = 0;
  for (const m of markers) {
    if (!pairing.edge) {
      recordDrop(MARKER_WITHOUT_EDGE, { session: m.sessionId });
      continue;
    }
    if (waiting.has(m.sessionId)) {
      back.push(m);
      continue;
    }
    const r = await sendMarker(m, pairing, base, timeoutMs);
    if (r === "sent") markersSent++;
    else if (r === "kept") back.push(m);
    else {
      logError(`edge refused the session-end marker for session ${m.sessionId}: ${r}`);
      recordDrop(MARKER_REFUSED, { session: m.sessionId });
    }
  }
  totals.markers += markersSent;
  appendSpool([...back, ...late]);
  rmSync(taken, { force: true });
  const keptCalls = back.filter(isCall).length;
  if (fatal) logError(`hub refused the batch (HTTP ${fatal.httpStatus})${KEEP_ON.has(fatal.httpStatus) ? `: ${keptCalls} calls kept; check the pairing (plevsy-dev pair)` : `: those calls were dropped and counted, ${keptCalls} after them kept`}`);
  else if (back.length > 0) logError(`hub not reachable or busy: ${back.length} calls kept for the next run`);
  addSent(totals, {
    at: (/* @__PURE__ */ new Date()).toISOString(),
    accepted: sent,
    rejected,
    unsent: keptCalls,
    ...fatal ? { error: `HTTP ${fatal.httpStatus}` } : keptCalls ? { error: "unreachable" } : {}
  });
  return { sent, rejected, kept: keptCalls, markers: markersSent, claims: claimsSent, outcomes: outcomesSent };
}
async function sendBatch(batch, pairing, base, timeoutMs, byRoot, sdk, mapUsage) {
  const errors = [];
  const emails = /* @__PURE__ */ new Map();
  const totals = emptyTotals();
  const plevsy = sdk.createPlevsy({
    endpoint: pairing.endpoint,
    // An edge pairing has no key; the SDK insists on one, and the edge
    // wrapper takes it off again before anything leaves.
    ingestKey: pairing.ingestKey ?? NO_KEY,
    flushIntervalMs: 0,
    maxBatch: BATCH,
    requestTimeoutMs: timeoutMs,
    retryBaseMs: 200,
    retryMaxMs: 1e3,
    onError: (e) => errors.push(e),
    fetch: pairing.edge ? withEmails(base, emails, (n2) => {
      totals.refusedNoEmail += n2;
      logError(`send: ${n2} call${n2 === 1 ? "" : "s"} for the edge had no email mapped; the batch was not sent, and is kept`);
    }, !pairing.ingestKey) : base
  });
  const byId = /* @__PURE__ */ new Map();
  for (const e of batch) {
    const eventId = await eventIdOf(sdk, e);
    byId.set(eventId, e);
    if (pairing.edge) {
      if (e.root && !byRoot.has(e.root)) byRoot.set(e.root, gitEmail(e.root));
      emails.set(eventId, e.root ? byRoot.get(e.root) : void 0);
    }
    plevsy.recordCall(toCall(e, eventId, mapUsage));
  }
  const { unsent } = await plevsy.shutdown({ timeoutMs });
  const keepIds = new Set(unsent);
  const rejected = /* @__PURE__ */ new Set();
  let fatal;
  for (const e of errors) {
    if (e.code === "rejected" && e.eventId) rejected.add(e.eventId);
    const s = e.httpStatus;
    if (e.code === "http" && s && s >= 400 && s < 500 && s !== 408 && s !== 429) fatal ??= e;
  }
  if (fatal && KEEP_ON.has(fatal.httpStatus)) {
    for (const id of byId.keys()) if (!rejected.has(id)) keepIds.add(id);
  }
  const keep = [];
  const accepted = [];
  let sent = 0;
  let refused = 0;
  let lastSession;
  for (const [id, e] of byId) {
    if (keepIds.has(id)) keep.push(e);
    else if (fatal && !rejected.has(id)) {
      refused++;
      lastSession = e.sessionId;
    } else if (!rejected.has(id)) {
      sent++;
      add(totals, e, mapUsage);
      accepted.push(pricedCall(e, mapUsage));
      if (pairing.edge && !emails.get(id)) totals.noEmail++;
    }
  }
  for (const e of errors.filter((x) => x.code === "rejected")) logError(`hub rejected a call: ${e.reason ?? "no reason given"}`);
  return { sent, rejected: rejected.size, keep, accepted, totals, refused, ...fatal ? { fatal } : {}, ...lastSession ? { lastSession } : {} };
}
async function sendClaim(c, pairing, f, timeoutMs) {
  const body = { session_id: c.sessionId, tool: c.tool };
  if (c.parentSessionId) body.parent_session_id = c.parentSessionId;
  if (c.team) body.team = c.team;
  if (c.module) body.module = c.module;
  if (c.dev.repo) body.repo = c.dev.repo;
  if (c.dev.branch) body.branch = c.dev.branch;
  if (c.dev.ticketId) body.ticket_id = c.dev.ticketId;
  if (c.release) body.release = c.release;
  const email = c.root ? gitEmail(c.root) : void 0;
  if (email) body.email = email;
  try {
    const headers = { "content-type": "application/json" };
    if (pairing.ingestKey) headers.authorization = `Bearer ${pairing.ingestKey}`;
    const res = await f(`${pairing.endpoint}/v1/capture/session-claim`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (res.ok) return "sent";
    if (res.status === 400) return "HTTP 400";
    return "kept";
  } catch {
    return "kept";
  }
}
async function sendOutcomes(chunk, pairing, f, timeoutMs) {
  const body = { outcomes: chunk.map((o) => ({ ticket: o.ticket, kind: o.outcome, day: o.day })) };
  try {
    const headers = { "content-type": "application/json" };
    if (pairing.ingestKey) headers.authorization = `Bearer ${pairing.ingestKey}`;
    const res = await f(`${pairing.endpoint}/v1/capture/git-outcomes`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (res.ok) {
      const a = await res.json();
      const n2 = (v) => typeof v === "number" && v > 0 ? v : 0;
      return { taken: n2(a.stored) + n2(a.duplicate), outside: n2(a.too_old) + n2(a.future) };
    }
    if (res.status === 400 || res.status === 413 || res.status === 403) return `HTTP ${res.status}`;
    return "kept";
  } catch {
    return "kept";
  }
}
async function sendMarker(m, pairing, f, timeoutMs) {
  try {
    const headers = { "content-type": "application/json" };
    if (pairing.ingestKey) headers.authorization = `Bearer ${pairing.ingestKey}`;
    const res = await f(`${pairing.endpoint}/v1/capture/session-end`, {
      method: "POST",
      headers,
      body: JSON.stringify({ session_id: m.sessionId }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (res.ok) return "sent";
    if (res.status === 400) return `HTTP 400`;
    return "kept";
  } catch {
    return "kept";
  }
}
function toCall(e, eventId, mapUsage) {
  const request = { endpoint: "messages", status: "ok" };
  if (e.usage.service_tier) request.serviceTier = e.usage.service_tier;
  if (e.usage.service_tier === "batch") request.batch = true;
  if (e.usage.speed === "fast") request.fastMode = true;
  const tags = {};
  if (e.subagent) tags.subagent = "true";
  if (e.partial) tags.partial = "true";
  if (e.requestId) tags.request_id = e.requestId;
  const call = {
    provider: "anthropic",
    model: e.model,
    usage: mapUsage(e.usage),
    request,
    ts: new Date(e.ts),
    eventId,
    sessionId: e.sessionId,
    dev: { ...e.dev, tool: e.tool }
  };
  if (e.traceId) call.traceId = e.traceId;
  if (e.team) call.team = e.team;
  if (e.module) call.module = e.module;
  if (e.release) call.release = e.release;
  if (Object.keys(tags).length) call.tags = tags;
  return call;
}
function add(t, e, mapUsage) {
  const u = mapUsage(e.usage);
  t.calls++;
  if (!e.requestId) t.noRequestId++;
  t.input += u.inputTokens;
  t.output += u.outputTokens;
  t.cacheRead += u.cacheReadTokens ?? 0;
  t.cacheWrite += (u.cacheWriteTokens ?? 0) + (u.cacheWrite1hTokens ?? 0);
  t.reasoning += u.reasoningTokens ?? 0;
}
async function eventIdOf(sdk, e) {
  return e.requestId ? sdk.stableRequestEventId(e.tool, e.sessionId, e.requestId) : sdk.stableEventId(e.ts, e.key);
}
var SEND_TIMEOUT_MS, BATCH, OUTCOME_BATCH, KEEP_ON;
var init_send = __esm({
  "src/send.ts"() {
    init_drops();
    init_edgeemail();
    init_errors();
    init_identity();
    init_lock();
    init_pairing();
    init_sent();
    init_costinput();
    init_ledger();
    init_spool();
    SEND_TIMEOUT_MS = 3e3;
    BATCH = 1e3;
    OUTCOME_BATCH = 100;
    KEEP_ON = /* @__PURE__ */ new Set([401, 403, 404]);
  }
});

// src/cmd/send.ts
var send_exports = {};
__export(send_exports, {
  sendMain: () => sendMain
});
async function sendMain(argv) {
  const p = parseArgs(argv, { booleans: ["verbose"] });
  try {
    const r = await runSend();
    if (p.flags.verbose) console.log(JSON.stringify(r));
    return 0;
  } catch (e) {
    logError(`send: ${e?.message ?? String(e)}`);
    if (p.flags.verbose) console.error(e?.message);
    return 1;
  }
}
var init_send2 = __esm({
  "src/cmd/send.ts"() {
    init_args();
    init_errors();
    init_send();
  }
});

// src/otel.ts
function exportVariables(edge) {
  return {
    CLAUDE_CODE_ENABLE_TELEMETRY: "1",
    OTEL_LOGS_EXPORTER: "otlp",
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_EXPORTER_OTLP_ENDPOINT: edge
  };
}
function contentSet(env2) {
  return Object.entries(env2).filter(([k, v]) => /^OTEL_LOG_/.test(k) && v !== void 0 && v !== null && !["", "0", "false"].includes(String(v).toLowerCase())).map(([k]) => k).sort();
}
function isLoopback(url) {
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(url);
}
function withExport(s, edge) {
  const env2 = { ...envOf(s) };
  const content = contentSet(env2);
  if (content.length) {
    throw new ExportRefused(`${content.join(", ")} ${content.length === 1 ? "is" : "are"} set in ~/.claude/settings.json: Claude Code would export content. Remove ${content.length === 1 ? "it" : "them"}, then run init --user again`);
  }
  const ours = ownedValues(env2);
  for (const [k, v] of Object.entries(exportVariables(edge))) {
    if (k in env2 && env2[k] !== v && !(k in ours)) {
      throw new ExportRefused(`${k} is already set in ~/.claude/settings.json to ${JSON.stringify(env2[k])}, which plevsy-dev did not write: one exporter per machine, and that one is yours. Nothing changed`);
    }
  }
  for (const k of Object.keys(ours)) delete env2[k];
  delete env2[MARKER];
  return { ...s, env: { ...env2, ...exportVariables(edge), [MARKER]: edge } };
}
function ownedValues(env2) {
  const edge = env2[MARKER];
  if (typeof edge !== "string") return {};
  const out = {};
  for (const [k, v] of Object.entries(exportVariables(edge))) if (env2[k] === v) out[k] = v;
  return out;
}
function withoutExport(s) {
  const env2 = { ...envOf(s) };
  const edge = env2[MARKER];
  if (typeof edge !== "string") return { settings: s, removed: [], left: [] };
  const ours = ownedValues(env2);
  const removed = [...Object.keys(ours), MARKER];
  const left = Object.keys(exportVariables(edge)).filter((k) => k in env2 && !(k in ours));
  for (const k of removed) delete env2[k];
  const settings = { ...s, env: env2 };
  if (Object.keys(env2).length === 0) delete settings.env;
  return { settings, removed, left };
}
function exportState(s) {
  const env2 = envOf(s);
  const endpoint = typeof env2.OTEL_EXPORTER_OTLP_ENDPOINT === "string" ? env2.OTEL_EXPORTER_OTLP_ENDPOINT : void 0;
  const expected = endpoint ? exportVariables(endpoint) : void 0;
  const configured = !!expected && Object.entries(expected).every(([k, v]) => env2[k] === v);
  return { configured, ours: typeof env2[MARKER] === "string", content: contentSet(env2), ...endpoint ? { endpoint } : {} };
}
var MARKER, envOf, ExportRefused;
var init_otel = __esm({
  "src/otel.ts"() {
    MARKER = "PLEVSY_DEV_OTEL";
    envOf = (s) => s.env && typeof s.env === "object" && !Array.isArray(s.env) ? s.env : {};
    ExportRefused = class extends Error {
    };
  }
});
function codexHome() {
  return process.env.CODEX_HOME || join(homedir(), ".codex");
}
function codexBlock(edge) {
  return [
    CODEX_BEGIN,
    `otel.exporter = { otlp-http = { endpoint = ${quote(codexEndpoint(edge))}, protocol = "json" } }`,
    "otel.tool_result.max_bytes = 0",
    CODEX_END
  ].join("\n") + "\n";
}
function writeCodexConfig(text) {
  const path = codexConfigPath();
  const before = readText(path);
  if (before === text) return false;
  if (text === "" && before !== void 0) {
    rmSync(path, { force: true });
    return true;
  }
  let mode = 384;
  try {
    mode = statSync(path).mode & 511;
  } catch {
  }
  writeAtomic(path, text, mode);
  return true;
}
function withoutBlock(text) {
  return text.replace(BLOCK, "");
}
function foreignOtel(text) {
  let table = "";
  const lines2 = withoutBlock(text).split(/\r?\n/);
  for (const [i, raw] of lines2.entries()) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const header = /^\[\[?\s*([^\]]+?)\s*\]\]?/.exec(line);
    if (header) {
      table = header[1].replace(/"/g, "").replace(/\s*\.\s*/g, ".");
      if (table === "otel" || table.startsWith("otel.")) return { line: i + 1, text: line };
      continue;
    }
    if (table === "" && /^"?otel"?\s*[.=]/.test(line)) return { line: i + 1, text: line };
  }
  return void 0;
}
function withCodexExport(text, edge) {
  const current = text ?? "";
  const foreign = foreignOtel(current);
  if (foreign) {
    throw new CodexRefused(
      `~/.codex/config.toml already configures Codex's telemetry (line ${foreign.line}: ${foreign.text}), which plevsy-dev did not write: one exporter per machine, and that one is yours. Nothing changed`
    );
  }
  return codexBlock(edge) + withoutBlock(current);
}
function codexExportState(text) {
  const t = text ?? "";
  const block = BLOCK.exec(t)?.[0];
  const endpoint = block ? /endpoint\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(block)?.[1] : void 0;
  const foreign = foreignOtel(t);
  return { configured: !!block, ...endpoint ? { endpoint } : {}, ...foreign ? { foreign } : {} };
}
function codexTrusts(root, text = readText(codexConfigPath())) {
  if (!text) return false;
  const names = /* @__PURE__ */ new Set([root]);
  try {
    names.add(realpathSync(root));
  } catch {
  }
  let inProject = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const header = /^\[\s*projects\s*\.\s*(["'])(.+)\1\s*\]$/.exec(line);
    if (header) {
      inProject = names.has(header[2]);
      continue;
    }
    if (/^\[/.test(line)) inProject = false;
    else if (inProject && /^trust_level\s*=\s*["']trusted["']/.test(line)) return true;
  }
  return false;
}
var codexConfigPath, codexHooksPath, CODEX_HOOK_EVENTS, CODEX_HOOK_TIMEOUT, CODEX_COMMAND, CODEX_BEGIN, CODEX_END, BLOCK, codexEndpoint, CodexRefused;
var init_codex = __esm({
  "src/codex.ts"() {
    init_fsutil();
    init_toml();
    codexConfigPath = () => join(codexHome(), "config.toml");
    codexHooksPath = (root) => join(root, ".codex", "hooks.json");
    CODEX_HOOK_EVENTS = ["Stop", "SubagentStart", "SessionEnd"];
    CODEX_HOOK_TIMEOUT = 3;
    CODEX_COMMAND = "command -v plevsy-dev >/dev/null 2>&1 && plevsy-dev hook --tool codex || true";
    CODEX_BEGIN = "# plevsy:begin (written by plevsy-dev init --user; plevsy-dev uninstall --user removes it)";
    CODEX_END = "# plevsy:end";
    BLOCK = /^# plevsy:begin[^\n]*\n[\s\S]*?^# plevsy:end[^\n]*(\n|$)/m;
    codexEndpoint = (edge) => `${edge.replace(/\/+$/, "")}/v1/logs`;
    CodexRefused = class extends Error {
    };
  }
});
function isOurs(command) {
  return typeof command === "string" && OURS.test(command);
}
function readSettings(path) {
  const text = readText(path);
  if (text === void 0 || text.trim() === "") return {};
  try {
    const s = JSON.parse(text);
    if (typeof s !== "object" || s === null || Array.isArray(s)) throw new Error();
    return s;
  } catch {
    throw new SettingsError(`${path} is not a JSON object; not touching it`);
  }
}
function withoutOurs(s) {
  if (!s.hooks || typeof s.hooks !== "object") return s;
  const hooks = {};
  for (const [event, groups] of Object.entries(s.hooks)) {
    if (!Array.isArray(groups)) {
      hooks[event] = groups;
      continue;
    }
    const kept = groups.map((g) => Array.isArray(g?.hooks) ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h?.command)) } : g).filter((g) => !Array.isArray(g?.hooks) || g.hooks.length > 0);
    if (kept.length > 0) hooks[event] = kept;
  }
  const out = { ...s, hooks };
  if (Object.keys(hooks).length === 0) delete out.hooks;
  return out;
}
function withOurs(s, command, events = HOOK_EVENTS, timeout = HOOK_TIMEOUT) {
  const out = withoutOurs(s);
  const hooks = { ...out.hooks ?? {} };
  for (const event of events) {
    hooks[event] = [...hooks[event] ?? [], { hooks: [{ type: "command", command, timeout }] }];
  }
  if (!("hooks" in s)) return { ...out, hooks };
  return Object.fromEntries(Object.keys(s).filter((k) => k === "hooks" || k in out).map((k) => [k, k === "hooks" ? hooks : out[k]]));
}
function hasOurs(s) {
  const events = [];
  for (const [event, groups] of Object.entries(s.hooks ?? {})) {
    if (Array.isArray(groups) && groups.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => isOurs(h?.command)))) events.push(event);
  }
  return events;
}
function writeSettings(path, s) {
  const next = JSON.stringify(s, null, 2) + "\n";
  if (readText(path) === next) return false;
  if (!existsSync(path) && Object.keys(s).length === 0) return false;
  writeAtomic(path, next);
  return true;
}
function pluginEnabled(s) {
  const ep = s.enabledPlugins;
  return !!ep && typeof ep === "object" && Object.entries(ep).some(([k, v]) => /^plevsy@/.test(k) && v === true);
}
var HOOK_EVENTS, HOOK_TIMEOUT, PROJECT_COMMAND, USER_COMMAND_INSTALLED, USER_COMMAND_NPX, OURS, SettingsError;
var init_settings = __esm({
  "src/settings.ts"() {
    init_fsutil();
    init_version();
    HOOK_EVENTS = ["Stop", "SubagentStop", "SessionEnd"];
    HOOK_TIMEOUT = 5;
    PROJECT_COMMAND = "command -v plevsy-dev >/dev/null 2>&1 && plevsy-dev hook || true";
    USER_COMMAND_INSTALLED = "plevsy-dev hook";
    USER_COMMAND_NPX = `npx -y ${PACKAGE}@${VERSION} hook`;
    OURS = /(^|[\s/&|;])plevsy-dev(\.mjs)?"? hook\b|@plevsy\/dev(@\S+)? hook\b/;
    SettingsError = class extends Error {
    };
  }
});
function claudeHome() {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}
function onPath(bin) {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    try {
      accessSync(join(dir, bin), constants.X_OK);
      return true;
    } catch {
    }
  }
  return false;
}
function safeSettings(path) {
  try {
    return readSettings(path);
  } catch {
    return {};
  }
}
function claudeWiring(root) {
  const user = safeSettings(userSettingsPath());
  const project = root ? safeSettings(projectSettingsPath(root)) : {};
  const local = root ? safeSettings(join(root, ".claude", "settings.local.json")) : {};
  let via;
  let problem;
  if (hasOurs(project).length) {
    if (onPath("plevsy-dev")) via = "project hooks";
    else problem = "the project hooks run plevsy-dev only when installed: npm install -g @plevsy/dev";
  }
  if (!via && hasOurs(user).length) via = "user hooks";
  if (!via && (pluginEnabled(user) || pluginEnabled(project) || pluginEnabled(local))) via = "plugin";
  if (via) problem = void 0;
  return { via, problem };
}
function codexCoverage(root) {
  const pairing = readPairing();
  if (pairing?.local) return CODEX_LOCAL;
  if (!pairing?.edge) return "not wired: Codex reports through its export to an edge (plevsy-dev pair --edge <url>)";
  const st = codexExportState(readText(codexConfigPath()));
  if (!st.configured) return "not wired: its export is not set (plevsy-dev init --user)";
  if (st.endpoint !== codexEndpoint(pairing.endpoint)) return `not wired: its export goes to ${st.endpoint}, not your edge (plevsy-dev init --user)`;
  if (!root) return "export set; run plevsy-dev init in a repository to claim its conversations";
  if (hasOurs(safeSettings(codexHooksPath(root))).length === 0) return "not wired here: no Codex hooks in this repository (plevsy-dev init)";
  if (!codexTrusts(root)) return `${CODEX_EXACT}, once you trust this folder and its hooks in Codex`;
  return CODEX_EXACT;
}
function coverage(root) {
  const rows = [];
  const home = homedir();
  const at = (dirs) => dirs.filter(([p]) => existsSync(p)).map(([, label]) => label).join(", ");
  const claudeFound = at([...root ? [[join(root, ".claude"), ".claude/"]] : [], [claudeHome(), "~/.claude"]]);
  if (claudeFound) {
    const w = claudeWiring(root);
    const paired = isPaired() ? readPairing()?.local ? `exact (${w.via}), kept on this machine: local mode` : `exact (${w.via})` : "not wired: not paired yet (plevsy-dev pair)";
    const cov = w.via ? paired : `not wired: ${w.problem ?? "run plevsy-dev init"}`;
    rows.push({ agent: "Claude Code", found: claudeFound, coverage: cov });
  }
  const codex = at([...root ? [[join(root, ".codex"), ".codex/"]] : [], [codexHome(), "~/.codex"]]);
  if (codex) rows.push({ agent: "Codex CLI", found: codex, coverage: codexCoverage(root) });
  const gemini = at([...root ? [[join(root, ".gemini"), ".gemini/"]] : [], [join(home, ".gemini"), "~/.gemini"]]);
  if (gemini) rows.push({ agent: "Gemini CLI", found: gemini, coverage: GEMINI_REASON });
  const cursor = at([...root ? [[join(root, ".cursor"), ".cursor/"]] : [], [join(home, ".cursor"), "~/.cursor"]]);
  if (cursor) rows.push({ agent: "Cursor", found: cursor, coverage: ADMIN_API });
  const copilot = root ? at([[join(root, ".github", "copilot-instructions.md"), ".github/copilot-instructions.md"]]) : "";
  if (copilot) rows.push({ agent: "GitHub Copilot", found: copilot, coverage: ADMIN_API });
  return rows;
}
function printTable(rows, out = console.log) {
  if (rows.length === 0) {
    out("  No AI coding tools found (looked for .claude/, .codex/, .gemini/, .cursor/ here and in your home directory).");
    return;
  }
  const w1 = Math.max(...rows.map((r) => r.agent.length));
  const w2 = Math.max(...rows.map((r) => r.found.length));
  for (const r of rows) out(`  ${r.agent.padEnd(w1)}  ${r.found.padEnd(w2)}  ${r.coverage}`);
}
var userSettingsPath, projectSettingsPath, CODEX_EXACT, GEMINI_REASON, ADMIN_API, CODEX_LOCAL;
var init_agents = __esm({
  "src/agents.ts"() {
    init_codex();
    init_fsutil();
    init_pairing();
    init_settings();
    userSettingsPath = () => join(claudeHome(), "settings.json");
    projectSettingsPath = (root) => join(root, ".claude", "settings.json");
    CODEX_EXACT = "exact (its export, each conversation claimed by the hooks)";
    GEMINI_REASON = "not wired: Gemini CLI hooks carry no complete usage (AfterModel has totalTokenCount only, per streamed chunk); per-call usage is only in its OpenTelemetry export (planned). https://github.com/google-gemini/gemini-cli/blob/main/docs/hooks/reference.md";
    ADMIN_API = "totals only via provider admin API (planned)";
    CODEX_LOCAL = "not captured in local mode: Codex reports only through its export to an edge";
  }
});

// src/local.ts
function exportsLeaving() {
  const out = [];
  const claude = exportState(safeSettings(userSettingsPath()));
  if (claude.configured && claude.endpoint) {
    out.push({
      what: `Claude Code's OpenTelemetry export still goes to ${claude.endpoint}`,
      fix: claude.ours ? "plevsy-dev init --user removes it" : "plevsy-dev did not write it: remove it from ~/.claude/settings.json"
    });
  }
  const codex = codexExportState(readText(codexConfigPath()));
  if (codex.configured) out.push({ what: `Codex's OpenTelemetry export still goes to ${codex.endpoint ?? "an edge"}`, fix: "plevsy-dev init --user removes it" });
  if (codex.foreign) {
    out.push({
      what: `~/.codex/config.toml configures Codex's telemetry (line ${codex.foreign.line})`,
      fix: "plevsy-dev did not write it: remove it there"
    });
  }
  return out;
}
var LOCAL_MODE, TO_AN_EDGE;
var init_local = __esm({
  "src/local.ts"() {
    init_agents();
    init_codex();
    init_fsutil();
    init_otel();
    LOCAL_MODE = [
      "Local mode: plevsy-dev reads your Claude Code transcripts as it does when paired, and keeps each call's",
      "model, tokens, ticket and repository in ~/.cache/plevsy/ledger.jsonl, for plevsy-dev status to price.",
      "Nothing leaves this machine: no request of any kind, no git email read, no developer id, no spool.",
      "Codex CLI is not captured: its usage exists only in its export to an edge.",
      "plevsy-dev status shows the cost at list price, from the catalog bundled with plevsy-dev.",
      "Later, plevsy-dev pair --edge <url> keeps the ledger, and no call made before that moment is ever sent."
    ];
    TO_AN_EDGE = "to report to your team: plevsy-dev pair --edge <url>. The ledger stays, and no call made before that moment is ever sent";
  }
});

// src/probe.ts
async function probeIngest(endpoint, key2, f = fetch, timeoutMs = 5e3) {
  const url = endpoint.replace(/\/+$/, "") + "/v1/events";
  const headers = { "content-type": "application/json" };
  if (key2) headers.authorization = `Bearer ${key2}`;
  let res;
  try {
    res = await f(url, {
      method: "POST",
      headers,
      body: '{"schema":"plevsy.event.v3","events":[]}',
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (e) {
    return { ok: false, detail: `not reachable (${e?.name === "TimeoutError" ? `no answer in ${timeoutMs / 1e3} s` : "network error"})` };
  }
  let body;
  try {
    const parsed = await res.json();
    if (parsed && typeof parsed === "object") body = parsed;
  } catch {
    body = void 0;
  }
  if (!key2 && body?.error === "prod_edge") return { ok: false, detail: "this is a production edge, which takes no traffic from developer machines: ask for your team's development edge" };
  if (!key2 && body?.error === "not_paired") return { ok: false, detail: "this edge has not paired with its hub yet" };
  if (!key2 && body?.error === "no_salt") return { ok: false, detail: "this edge has not heard from its hub yet; try again in a minute" };
  if (res.status === 401 || res.status === 403) {
    return { ok: false, detail: key2 ? `the ingest key was refused (HTTP ${res.status})` : `this endpoint wants a key (HTTP ${res.status}): is it a hub? Pair with --endpoint and a key, or ask for your team's edge` };
  }
  if (res.status === 404 || res.status === 405) return { ok: false, detail: `no Plevsy ingest at this URL (HTTP ${res.status})` };
  if (res.status === 400 || res.status === 202) {
    if (body) return { ok: true, detail: key2 ? "reachable, key accepted" : "reachable, takes traffic with no key" };
    return { ok: false, detail: `HTTP ${res.status} without a Plevsy answer: is this a Plevsy hub or edge?` };
  }
  return { ok: false, detail: `unexpected answer (HTTP ${res.status})` };
}
var init_probe = __esm({
  "src/probe.ts"() {
  }
});

// src/prompt.ts
function promptSecret(question) {
  return new Promise((resolve3, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      reject(new Error("no terminal to ask on"));
      return;
    }
    process.stderr.write(question);
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          done();
          resolve3(value);
          return;
        }
        if (ch === "") {
          done();
          reject(new Error("cancelled"));
          return;
        }
        if (ch === "\x7F" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    const done = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write("\n");
    };
    stdin.on("data", onData);
  });
}
var init_prompt = __esm({
  "src/prompt.ts"() {
  }
});

// src/cmd/pair.ts
var pair_exports = {};
__export(pair_exports, {
  EXPORT_COVERS_EVERY_REPOSITORY: () => EXPORT_COVERS_EVERY_REPOSITORY,
  pairMain: () => pairMain
});
async function pairMain(argv, f = fetch) {
  const p = parseArgs(argv, { values: ["edge", "endpoint", "key", "salt", "spool-days", "query-url", "query-key"], booleans: ["no-test", "local"] });
  if (p.flags.help) {
    console.log(HELP);
    return 0;
  }
  if (flag(p, "salt") !== void 0) {
    throw new UsageError("--salt is gone: the edge holds your tenant's salt and hashes your git email itself, so this machine needs none");
  }
  if (flag(p, "query-key") !== void 0 || flag(p, "query-url") !== void 0) {
    throw new UsageError("--query-key and --query-url are gone: the hub keeps cost by developer id, which the edge makes, so status cannot ask for it");
  }
  if (p.flags.local) return pairLocal(p);
  if (process.env.PLEVSY_USER_SALT) console.error("warning: PLEVSY_USER_SALT is ignored: the edge holds the salt now");
  const days = flag(p, "spool-days");
  if (days !== void 0 && !/^[1-9]\d{0,2}$/.test(days)) throw new UsageError(`--spool-days takes a whole number of days from 1 to 999, not ${days}`);
  const prev = readPairing();
  const edge = flag(p, "edge");
  const endpoint = edge ?? flag(p, "endpoint") ?? process.env.PLEVSY_ENDPOINT ?? prev?.endpoint;
  if (!endpoint) throw new UsageError("where to send? pass --edge <url> (or --endpoint <url> for a hub)");
  if (!/^https?:\/\//.test(endpoint)) throw new UsageError(`${endpoint} is not an http(s) URL`);
  const isEdge = edge !== void 0 || flag(p, "endpoint") === void 0 && !process.env.PLEVSY_ENDPOINT && !!prev?.edge;
  if (isEdge && flag(p, "key") !== void 0) throw new UsageError("an edge needs no key: pair --edge <url> is all it takes");
  if (endpoint.startsWith("http://") && !isLoopback(endpoint)) {
    console.error(
      isEdge ? "warning: plain http to a host that is not this machine: your git email would travel in clear to the edge" : "warning: plain http to a host that is not this machine: the ingest key would travel in clear"
    );
  }
  let key2;
  if (!isEdge) {
    key2 = flag(p, "key") ?? process.env.PLEVSY_INGEST_KEY ?? (prev?.endpoint === endpoint ? prev.ingestKey : void 0);
    if (!key2) {
      try {
        key2 = (await promptSecret("Ingest key: ")).trim();
      } catch {
        throw new UsageError("no ingest key: set PLEVSY_INGEST_KEY or run pair in a terminal");
      }
    }
    if (!key2) throw new UsageError("no ingest key given");
  }
  const pairing = { endpoint: endpoint.replace(/\/+$/, ""), pairedAt: (/* @__PURE__ */ new Date()).toISOString() };
  if (isEdge) pairing.edge = true;
  if (key2) pairing.ingestKey = key2;
  const spoolDays2 = days !== void 0 ? Number(days) : prev?.spoolDays;
  if (spoolDays2) pairing.spoolDays = spoolDays2;
  const localUntil = prev?.local ? Date.now() : prev?.localUntil;
  if (localUntil) pairing.localUntil = localUntil;
  if (!p.flags["no-test"]) {
    const r = await probeIngest(pairing.endpoint, key2, f);
    console.log(`${isEdge ? "edge" : "hub"} ${pairing.endpoint}: ${r.detail}`);
    if (!r.ok) {
      console.error("Not stored. Fix the above, or pass --no-test to store anyway.");
      return 1;
    }
  }
  writePairing(pairing);
  rmSync(identityFile(), { force: true });
  if (prev?.local) console.log("Local mode left. The cost ledger stays, and no call made before now is ever sent.");
  console.log(`Paired: ${pairing.endpoint}${key2 ? `, key ${mask(key2)}` : ", no key"}, stored in ${pairingFile()} (mode 0600).`);
  if (isEdge) {
    console.log("Developer id: your git email goes to the edge, which hashes it and keeps only the hash.");
    console.log(EXPORT_COVERS_EVERY_REPOSITORY);
    console.log("Next: plevsy-dev init --user, to wire Claude Code's hooks and its export.");
  } else {
    console.log("No developer id: a hub never receives an email. Pair with --edge for one.");
  }
  return 0;
}
function pairLocal(p) {
  for (const [name, why] of [
    ["edge", "local mode sends to no edge"],
    ["endpoint", "local mode sends to no hub"],
    ["key", "local mode sends nothing, so there is no key to keep"],
    ["spool-days", "local mode keeps no spool: each call goes straight to the cost ledger"]
  ]) {
    if (flag(p, name) !== void 0) throw new UsageError(`--local takes no --${name}: ${why}`);
  }
  if (p.flags["no-test"]) throw new UsageError("--local takes no --no-test: there is no endpoint to check");
  if (process.env.PLEVSY_ENDPOINT || process.env.PLEVSY_INGEST_KEY) console.error("warning: PLEVSY_ENDPOINT and PLEVSY_INGEST_KEY are ignored in local mode");
  const prev = readPairing();
  writePairing({ local: true, pairedAt: (/* @__PURE__ */ new Date()).toISOString() });
  rmSync(identityFile(), { force: true });
  console.log(`Paired: local, stored in ${pairingFile()} (mode 0600).`);
  for (const l of LOCAL_MODE) console.log(l);
  const q = spoolDepth();
  const queued = q.calls + q.markers + q.claims + q.outcomes;
  if (queued > 0 && prev && !prev.local) {
    console.log(`${queued} item${queued === 1 ? "" : "s"} queued for ${prev.endpoint} stay queued and are not sent in local mode; they go if you pair with it again within the spool horizon.`);
  }
  for (const l of exportsLeaving()) console.log(`warning: ${l.what}, so something still leaves this machine: ${l.fix}`);
  console.log("Next: plevsy-dev init --user, to wire Claude Code's hooks.");
  return 0;
}
var HELP, EXPORT_COVERS_EVERY_REPOSITORY;
var init_pair = __esm({
  "src/cmd/pair.ts"() {
    init_args();
    init_otel();
    init_pairing();
    init_paths();
    init_local();
    init_probe();
    init_prompt();
    init_spool();
    HELP = `plevsy-dev pair --edge <url> | --endpoint <url> | --local [options]

  --edge <url>        your team's development edge (the normal case): nothing else is needed
  --endpoint <url>    a Plevsy hub, when there is no edge (or PLEVSY_ENDPOINT); asks for its key
  --local             no hub, no edge: read the transcripts and price them here; nothing leaves this machine
  --key <key>         with --endpoint, the ingest key; better: PLEVSY_INGEST_KEY, or leave it out to be asked
  --spool-days <n>    how long unsent calls wait before they are dropped (default ${DEFAULT_SPOOL_DAYS})
  --no-test           store without checking the endpoint

Stored in ~/.config/plevsy/dev.json with mode 0600. Through an edge, the edge
makes your developer id from your git email; a hub gets none.`;
    EXPORT_COVERS_EVERY_REPOSITORY = "Claude Code's OpenTelemetry export, which plevsy-dev init --user points at this edge, covers every repository on this machine, not only the ones you run init in. The edge drops what no transcript claims: sessions in repositories without the plevsy-dev hooks.";
  }
});
function upsertBlock(path, body) {
  const block = `${BEGIN}
${body.trim()}
${END}
`;
  const text = readText(path);
  if (text === void 0) {
    writeAtomic(path, block);
    return "created";
  }
  let next;
  if (BLOCK2.test(text)) next = text.replace(BLOCK2, (m) => (m.startsWith("\n") ? "\n\n" : "") + block);
  else next = text.replace(/\s*$/, "") + (text.trim() ? "\n\n" : "") + block;
  if (next === text) return "unchanged";
  writeAtomic(path, next);
  return "updated";
}
function removeBlock(path) {
  const text = readText(path);
  if (text === void 0 || !BLOCK2.test(text) && !POLICY.test(text)) return "absent";
  const next = text.replace(BLOCK2, "\n").replace(POLICY, "\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "").replace(/\n*$/, "\n");
  if (next.trim() === "") {
    rmSync(path, { force: true });
    return "deleted";
  }
  writeAtomic(path, next);
  return "removed";
}
function hasBlock(path) {
  return existsSync(path) && BLOCK2.test(readText(path) ?? "");
}
function readPolicyBlock(text) {
  const m = POLICY.exec(text);
  return m ? m[1].trim() : void 0;
}
function withPolicyBlock(text, body) {
  const block = `${POLICY_BEGIN}
${body.trim()}
${POLICY_END}
`;
  if (POLICY.test(text)) return text.replace(POLICY, (m) => (m.startsWith("\n") ? "\n\n" : "") + block);
  const main2 = BLOCK2.exec(text);
  if (main2) {
    const at = main2.index + main2[0].length;
    const rest = text.slice(at);
    return text.slice(0, at).replace(/\n*$/, "\n") + "\n" + block + (rest.trim() ? "\n" + rest.replace(/^\n+/, "") : "");
  }
  return text.replace(/\s*$/, "") + (text.trim() ? "\n\n" : "") + block;
}
function upsertPolicyBlock(path, body, onlyIfAbsent = false) {
  const text = readText(path) ?? "";
  if (onlyIfAbsent && POLICY.test(text)) return "kept";
  const next = withPolicyBlock(text, body);
  if (next === text) return "unchanged";
  writeAtomic(path, next);
  return text === "" ? "created" : "updated";
}
var BEGIN, END, BLOCK2, POLICY_BEGIN, POLICY_END, POLICY;
var init_markers = __esm({
  "src/markers.ts"() {
    init_fsutil();
    BEGIN = "<!-- plevsy:begin (written by plevsy-dev init; plevsy-dev uninstall removes it) -->";
    END = "<!-- plevsy:end -->";
    BLOCK2 = /\n*<!-- plevsy:begin[^\n]*-->[\s\S]*?<!-- plevsy:end -->\n?/;
    POLICY_BEGIN = "<!-- plevsy:policy:begin (written by plevsy-dev advise; plevsy-dev uninstall removes it) -->";
    POLICY_END = "<!-- plevsy:policy:end -->";
    POLICY = /\n*<!-- plevsy:policy:begin[^\n]*-->([\s\S]*?)<!-- plevsy:policy:end -->\n?/;
  }
});
function servers(s) {
  const m = s.mcpServers;
  return m && typeof m === "object" && !Array.isArray(m) ? m : void 0;
}
function isOurServer(entry2) {
  if (!entry2 || typeof entry2 !== "object") return false;
  const e = entry2;
  return e.command === "plevsy-dev" && Array.isArray(e.args) && e.args[0] === "mcp";
}
function register(path, server) {
  const s = readSettings(path);
  const existing = servers(s)?.[SERVER_NAME];
  if (existing !== void 0 && !isOurServer(existing)) return "taken";
  const next = { ...s, mcpServers: { ...servers(s) ?? {}, [SERVER_NAME]: { command: server.command, args: [...server.args] } } };
  return writeSettings(path, next) ? "written" : "unchanged";
}
function isRegistered(path) {
  try {
    return isOurServer(servers(readSettings(path))?.[SERVER_NAME]);
  } catch {
    return false;
  }
}
function withoutServer(s) {
  const m = servers(s);
  if (!m || !isOurServer(m[SERVER_NAME])) return { settings: s, removed: false };
  const { [SERVER_NAME]: _ours, ...rest } = m;
  const out = { ...s, mcpServers: rest };
  if (Object.keys(rest).length === 0) delete out.mcpServers;
  return { settings: out, removed: true };
}
function withEnabled(s) {
  const list = Array.isArray(s.enabledMcpjsonServers) ? s.enabledMcpjsonServers : [];
  if (list.includes(SERVER_NAME)) return s;
  return { ...s, enabledMcpjsonServers: [...list, SERVER_NAME] };
}
function withoutEnabled(s) {
  if (!Array.isArray(s.enabledMcpjsonServers) || !s.enabledMcpjsonServers.includes(SERVER_NAME)) return { settings: s, removed: false };
  const rest = s.enabledMcpjsonServers.filter((n2) => n2 !== SERVER_NAME);
  const out = { ...s, enabledMcpjsonServers: rest };
  if (rest.length === 0) delete out.enabledMcpjsonServers;
  return { settings: out, removed: true };
}
var SERVER_NAME, CLAUDE_SERVER, CURSOR_SERVER, mcpJsonPath, cursorMcpPath;
var init_mcpconfig = __esm({
  "src/mcpconfig.ts"() {
    init_settings();
    SERVER_NAME = "plevsy";
    CLAUDE_SERVER = { command: "plevsy-dev", args: ["mcp"] };
    CURSOR_SERVER = { command: "plevsy-dev", args: ["mcp", "--project", "${workspaceFolder}"] };
    mcpJsonPath = (root) => join(root, ".mcp.json");
    cursorMcpPath = (root) => join(root, ".cursor", "mcp.json");
  }
});

// src/policy.ts
function unavailable(reason, extra = {}) {
  recordMiss(missReason(reason));
  return { status: "unavailable", reason, ...extra };
}
async function fetchPolicy(pairing, team, kind, opts = {}) {
  if (!pairing) return unavailable("not_paired");
  if (pairing.local) return unavailable("local_mode");
  if (!pairing.edge) return unavailable("not_an_edge");
  if (!team) return unavailable("no_team");
  const url = `${pairing.endpoint}/v1/policy?${new URLSearchParams({ team, task_kind: kind, method: opts.method ?? ASKED_METHOD })}`;
  let res;
  let body;
  try {
    res = await (opts.fetch ?? fetch)(url, { method: "GET", signal: AbortSignal.timeout(opts.timeoutMs ?? POLICY_TIMEOUT_MS) });
    body = await res.json().catch(() => void 0);
  } catch {
    return unavailable("edge_unreachable");
  }
  if (res.status === 200) return isAnswer(body) && readable(body, opts.method ?? ASKED_METHOD) ? body : unavailable("invalid_answer");
  const code = body && typeof body === "object" && typeof body.error === "string" ? body.error : void 0;
  const retry = retryAfter(res.headers.get("retry-after"));
  const withRetry = retry === void 0 ? {} : { retry_after: retry };
  if (res.status === 503 && code === "policy_unavailable") return unavailable("policy_unavailable", withRetry);
  if (res.status === 503 && code === "not_paired") return unavailable("edge_not_paired", withRetry);
  if (res.status === 403 && code === "prod_edge") return unavailable("prod_edge");
  return unavailable("edge_refused", { ...withRetry, detail: `HTTP ${res.status}${code ? ` ${code}` : ""}` });
}
async function fetchAll(pairing, team, opts = {}) {
  const answers = await Promise.all(TASK_KINDS.map((k) => fetchPolicy(pairing, team, k, opts)));
  return Object.fromEntries(TASK_KINDS.map((k, i) => [k, answers[i]]));
}
function retryAfter(h) {
  if (h === null || !/^\d+$/.test(h.trim())) return void 0;
  return Number(h.trim());
}
function isAdopted(v) {
  if (!isObject(v) || Object.keys(v).some((k) => !ADOPTED_KEYS.has(k))) return false;
  return date(v.since) && nonEmpty(v.previous_model) && count3(v.tickets) && typeof v.comparable === "boolean" && decimal(v.realised_saving) && decimal(v.previous_today) && decimal(v.current_today) && oneOf(v.estimate_reason, ESTIMATE_REASONS) && oneOf(v.tokenizer, TOKENIZERS);
}
function isAnswer(b) {
  if (!isObject(b)) return false;
  const v2 = "method" in b;
  if (v2 && b.method !== METHOD_V2) return false;
  const keys = v2 ? KEYS_V2 : KEYS_V1;
  if (Object.keys(b).some((k) => !keys.has(k))) return false;
  const s = b.sample;
  if (!isObject(s) || !exactly(s, ["n", "threshold"]) || !count3(s.n) || !Number.isInteger(s.threshold)) return false;
  if (!date(b.computed_at) || typeof b.stale !== "boolean") return false;
  if (v2) {
    const c = b.current;
    if (c !== void 0 && (!isObject(c) || !exactly(c, ["model", "n"]) || !nonEmpty(c.model) || !count3(c.n))) return false;
    if (b.adopted !== void 0 && (b.status !== "adopted" || !isAdopted(b.adopted))) return false;
    const l = b.adoption_lapsed;
    if (l !== void 0) {
      if (!isObject(l) || !exactly(l, ["previous_model", "reason"]) || !nonEmpty(l.previous_model) || l.reason !== "previous_model_not_in_catalog") return false;
      if (b.status !== "no_recommendation" || b.reason !== "no_alternative") return false;
    }
    if (b.status === "adopted") return b.model === void 0 && b.reason === void 0 && b.adopted !== void 0 && c !== void 0;
  }
  if (b.status === "recommended") return nonEmpty(b.model) && b.reason === void 0;
  if (b.status === "no_recommendation") return b.model === void 0 && oneOf(b.reason, NO_RECOMMENDATION_REASONS);
  return false;
}
function modelOf(a) {
  if (a.status === "recommended") return { model: a.model, as: "use" };
  if (!("method" in a)) return void 0;
  if (a.status === "adopted" && a.current) return { model: a.current.model, as: "use" };
  if (a.status === "no_recommendation" && a.reason === "no_alternative" && a.current) return { model: a.current.model, as: "default" };
  return void 0;
}
function savingText(a) {
  const tickets = `${a.tickets} ticket${a.tickets === 1 ? "" : "s"}`;
  if (a.realised_saving !== void 0) return `saved ${a.realised_saving} on ${tickets} (last ${WINDOW_DAYS} days)`;
  return `${tickets} since; the saving is not priced (${a.estimate_reason ?? "not_priced"})`;
}
function advice(kind, r) {
  if (r.status === "unavailable") {
    const why = UNAVAILABLE_TEXT[r.reason] + (r.detail ? ` (${r.detail})` : "") + (r.retry_after !== void 0 ? `; retry after ${r.retry_after} s` : "");
    return `policy unavailable for ${kind} tickets: ${why}; use the Model policy table in AGENTS.md or CLAUDE.md`;
  }
  const stale = r.stale ? `; stale: the edge could not reach its hub, the policy is from ${r.computed_at}` : "";
  if (r.status === "recommended") return `use ${r.model} for ${kind} tickets (${evidence(r)})${stale}`;
  const v2 = "method" in r ? r : void 0;
  if (v2?.status === "adopted" && v2.adopted && v2.current) {
    const m = v2.current.model;
    return `adopted ${isoDay(v2.adopted.since)}: ${m}, ${savingText(v2.adopted)}; use ${m} for ${kind} tickets${stale}`;
  }
  const lapsed = v2?.adoption_lapsed ? `; an earlier adoption lapsed: ${v2.adoption_lapsed.previous_model} left the price catalog` : "";
  if (v2?.reason === "no_alternative" && v2.current) {
    const m = v2.current.model;
    return `this team uses ${m} for ${kind} tickets (n=${v2.current.n}); no cheaper model has been tried, so there is nothing to compare; ${m} may be your default${lapsed}${stale}`;
  }
  return `no recommendation for ${kind} tickets: ${r.reason ? REASON_TEXT[r.reason] : "none"}, ${evidence(r)}${lapsed}${stale}`;
}
var TASK_KINDS, METHOD_V1, METHOD_V2, ASKED_METHOD, methodOf, WINDOW_DAYS, POLICY_TIMEOUT_MS, NO_RECOMMENDATION_REASONS, ESTIMATE_REASONS, TOKENIZERS, missReason, readable, KEYS_V1, KEYS_V2, ADOPTED_KEYS, isObject, exactly, nonEmpty, count3, date, decimal, oneOf, REASON_TEXT, UNAVAILABLE_TEXT, evidence, isoDay;
var init_policy = __esm({
  "src/policy.ts"() {
    init_drops();
    TASK_KINDS = ["bug", "chore", "feature", "spike", "other"];
    METHOD_V1 = "plevsy.recommendation.v1";
    METHOD_V2 = "plevsy.recommendation.v2";
    ASKED_METHOD = METHOD_V2;
    methodOf = (a) => "method" in a && a.method === METHOD_V2 ? METHOD_V2 : METHOD_V1;
    WINDOW_DAYS = 90;
    POLICY_TIMEOUT_MS = 1500;
    NO_RECOMMENDATION_REASONS = ["mixed_only", "no_alternative", "below_threshold", "outcome_worse", "saving_small", "no_tickets", "unknown_cohort"];
    ESTIMATE_REASONS = ["no_catalog", "not_priced", "provider_ambiguous"];
    TOKENIZERS = ["same", "different", "unverified"];
    missReason = (r) => `model policy unavailable: ${r}`;
    readable = (a, asked) => asked === METHOD_V2 || methodOf(a) === METHOD_V1;
    KEYS_V1 = /* @__PURE__ */ new Set(["model", "status", "reason", "sample", "computed_at", "stale"]);
    KEYS_V2 = /* @__PURE__ */ new Set([...KEYS_V1, "method", "current", "adopted", "adoption_lapsed"]);
    ADOPTED_KEYS = /* @__PURE__ */ new Set(["since", "previous_model", "tickets", "realised_saving", "previous_today", "current_today", "estimate_reason", "tokenizer", "comparable"]);
    isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
    exactly = (o, keys) => Object.keys(o).length === keys.length && keys.every((k) => k in o);
    nonEmpty = (v) => typeof v === "string" && v.length > 0;
    count3 = (v) => Number.isInteger(v) && v >= 0;
    date = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
    decimal = (v) => v === void 0 || typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v);
    oneOf = (v, values) => v === void 0 || values.includes(v);
    REASON_TEXT = {
      mixed_only: "its tickets mix models",
      no_alternative: "one model only",
      below_threshold: "too few tickets",
      outcome_worse: "the cheaper model reopens more",
      saving_small: "the saving is too small",
      no_tickets: "no tickets",
      unknown_cohort: "the policy does not hold this team or kind"
    };
    UNAVAILABLE_TEXT = {
      not_paired: "this machine is not paired with an edge",
      local_mode: "local mode asks no one",
      not_an_edge: "paired with a hub, which serves no policy to a machine",
      no_team: "no team in .plevsy.toml",
      edge_unreachable: "no edge reachable",
      policy_unavailable: "the edge holds no policy from its hub yet",
      edge_not_paired: "the edge is not paired with a hub",
      prod_edge: "the edge is a production edge, which serves no developer machine",
      edge_refused: "the edge refused the request",
      invalid_answer: "the edge's answer was not a policy answer"
    };
    evidence = (a) => `n=${a.sample.n} of ${a.sample.threshold}`;
    isoDay = (t) => new Date(t).toISOString().slice(0, 10);
  }
});

// src/policyblock.ts
function placeholderPolicy() {
  return `${POLICY_HEADING}

${PER_ROLE}

No policy fetched yet: \`plevsy-dev advise --write\` writes this table from your team's policy. Until then, choose the model as you would.`;
}
function modelCell(a) {
  const m = modelOf(a);
  const lapsed = "method" in a && a.adoption_lapsed ? `; an earlier adoption lapsed: ${a.adoption_lapsed.previous_model} left the price catalog` : "";
  if (m && a.status === "recommended") return `\`${m.model}\``;
  if (m && "method" in a && a.status === "adopted") return `\`${m.model}\` (adopted ${isoDay(a.adopted.since)} instead of ${a.adopted.previous_model})`;
  if (m) return `\`${m.model}\` (current, nothing to compare${lapsed})`;
  return `no recommendation: ${a.reason ? REASON_TEXT2[a.reason] : "none"}${lapsed}`;
}
function savedLine(answers) {
  const parts = TASK_KINDS.flatMap((k) => {
    const a = answers[k];
    if (!("method" in a) || a.status !== "adopted" || !a.adopted) return [];
    const t = `${a.adopted.tickets} ticket${a.adopted.tickets === 1 ? "" : "s"}`;
    return [a.adopted.realised_saving !== void 0 ? `${k} ${a.adopted.realised_saving} on ${t}` : `${k} not priced (${a.adopted.estimate_reason ?? "not_priced"}), ${t}`];
  });
  return parts.length ? `Saved since adopting, at today's prices, over at most the last ${WINDOW_DAYS} days: ${parts.join("; ")}.` : void 0;
}
function renderPolicy(team, answers) {
  const rows = TASK_KINDS.map((k) => `| ${k} | ${modelCell(answers[k])} | ${evidence(answers[k])} |`);
  const all = TASK_KINDS.map((k) => answers[k]);
  const computed = all.map((a) => a.computed_at).sort().at(-1);
  const stale = all.some((a) => a.stale) ? " Stale: the edge could not reach its hub, so this is the last policy it confirmed." : "";
  const method = all.every((a) => methodOf(a) === METHOD_V2) ? METHOD_V2 : METHOD_V1;
  const current = all.some((a) => modelOf(a)?.as === "default") ? " Where nothing cheaper was tried, the model the team uses is named as the default." : "";
  const saved = savedLine(answers);
  return `${POLICY_HEADING}

${PER_ROLE} A kind with no recommendation leaves the choice to you.${current}

| Task kind | Model | Evidence |
| --------- | ----- | -------- |
${rows.join("\n")}
${saved ? `
${saved}
` : ""}
Evidence: the fewest tickets of the models compared, of the threshold. Team \`${team}\`, method \`${method}\`.
Computed ${computed} by the hub's recommendations pass.${stale}`;
}
function sameTable(a, b) {
  const norm = (t) => t.trim().replace(COMPUTED, "").replace(SAVED, "");
  return a !== void 0 && norm(a) === norm(b);
}
var POLICY_HEADING, PER_ROLE, REASON_TEXT2, COMPUTED, SAVED;
var init_policyblock = __esm({
  "src/policyblock.ts"() {
    init_policy();
    POLICY_HEADING = "## Model policy (Plevsy)";
    PER_ROLE = "Per task kind, not per role: a planner, an implementer, a reviewer and a tester on the same ticket get the same model, because the evidence records no roles.";
    REASON_TEXT2 = {
      mixed_only: "its tickets mix models",
      no_alternative: "one model only",
      below_threshold: "too few tickets",
      outcome_worse: "the cheaper model reopens more",
      saving_small: "the saving is too small",
      no_tickets: "no tickets",
      unknown_cohort: "the policy does not hold this team or kind"
    };
    COMPUTED = /^Computed .*$/m;
    SAVED = /^Saved since adopting.*$/m;
  }
});

// src/cmd/init.ts
var init_exports = {};
__export(init_exports, {
  CONFIG_HEADER: () => CONFIG_HEADER,
  attributionBlock: () => attributionBlock,
  initMain: () => initMain,
  modelLine: () => modelLine,
  renderConfig: () => renderConfig
});
function renderConfig(c) {
  const lines2 = [CONFIG_HEADER];
  for (const k of ["team", "module", "ticket_pattern", "repo"]) if (c[k]) lines2.push(`${k} = ${quote(c[k])}`);
  return lines2.join("\n") + "\n";
}
function modelLine(mcp) {
  return mcp ? "- Before spawning a subagent for a ticket, call plevsy model_policy with the ticket's task kind and pass its model; if unavailable, use the table below." : "- Before spawning a subagent for a ticket, pass it the model the Model policy table below gives for the ticket's task kind.";
}
function attributionBlock(c, mcp = false) {
  return `## AI usage attribution (Plevsy)

Model usage from AI coding tools in this repository is reported to Plevsy by
hooks that run outside the model: tokens and model per call, never prompts,
code or tool input. Calls are attributed to${c.team ? ` team \`${c.team}\`,` : ""} the repository${c.repo ? ` \`${c.repo}\`` : ""}, and the
ticket in the branch name (pattern \`${c.ticket_pattern ?? DEFAULT_TICKET_PATTERN.source}\`).

- Work on a ticket branch, e.g. \`feature/ABC-123-short-name\`, so usage lands on the ticket.
- To attribute a session to another ticket: \`plevsy-dev context --ticket ABC-456\`.
- Nothing else is needed from you for the attribution.
${modelLine(mcp)}`;
}
function gitRemote(root) {
  try {
    return execFileSync("git", ["remote", "get-url", "origin"], { cwd: root, stdio: ["ignore", "pipe", "ignore"], timeout: 2e3 }).toString().trim() || void 0;
  } catch {
    return void 0;
  }
}
async function initMain(argv, cwd = process.cwd()) {
  const p = parseArgs(argv, { values: ["team", "module", "ticket-pattern", "repo"], booleans: ["user", "insecure", "mcp"] });
  if (p.flags.help) {
    console.log(HELP2);
    return 0;
  }
  const root = findRoot(cwd);
  if (!root) throw new UsageError("not in a git repository: run init at the root of the repository to wire");
  const prev = readProjectConfig(root);
  const cfg = { ...prev };
  for (const [flagName, key2] of [["team", "team"], ["module", "module"], ["ticket-pattern", "ticket_pattern"], ["repo", "repo"]]) {
    const v = flag(p, flagName);
    if (v !== void 0) cfg[key2] = v;
  }
  ticketPattern(cfg.ticket_pattern);
  const claudeHere = existsSync(join(root, ".claude")) || existsSync(claudeHome());
  const codexHere = existsSync(join(root, ".codex")) || existsSync(codexHome());
  const pairing = readPairing();
  const local = pairing?.local === true;
  let exportTo;
  let codexConfig;
  if (p.flags.user && (claudeHere || codexHere) && pairing?.edge) {
    const edge = pairing.endpoint;
    if (edge.startsWith("http://") && !isLoopback(edge) && !p.flags.insecure) {
      throw new UsageError(
        `${edge} is plain http to a host that is not this machine: the coding tools' exports would carry your email in clear. Use the edge's https URL, or pass --insecure to accept that`
      );
    }
    if (claudeHere) {
      exportTo = edge;
      try {
        withExport(readSettings(userSettingsPath()), exportTo);
      } catch (e) {
        if (e instanceof ExportRefused) throw new UsageError(e.message);
        throw e;
      }
    }
    if (codexHere) {
      try {
        codexConfig = withCodexExport(readText(codexConfigPath()), edge);
      } catch (e) {
        if (e instanceof CodexRefused) throw new UsageError(e.message);
        throw e;
      }
    }
  }
  cfg.ticket_pattern ??= DEFAULT_TICKET_PATTERN.source;
  cfg.repo ??= repoFromRemote(gitRemote(root));
  const configPath = join(root, CONFIG_NAME);
  const configText = renderConfig(cfg);
  const configChanged = readText(configPath) !== configText;
  if (configChanged) writeAtomic(configPath, configText);
  console.log(`${CONFIG_NAME}: ${configChanged ? prev.ticket_pattern || prev.team || prev.repo ? "updated" : "written" : "unchanged"}`);
  if (!claudeHere) {
    console.log("Claude Code: not found (no .claude/ here or in your home directory); no hooks written");
  } else if (p.flags.user) {
    const path = userSettingsPath();
    const command = onPath("plevsy-dev") ? USER_COMMAND_INSTALLED : USER_COMMAND_NPX;
    const before = readSettings(path);
    const hooked = withOurs(before, command);
    const cleared = local ? withoutExport(hooked) : void 0;
    const changed = writeSettings(path, exportTo ? withExport(hooked, exportTo) : cleared?.settings ?? hooked);
    console.log(`~/.claude/settings.json: hooks${exportTo ? " and export" : ""} ${changed ? "written" : "unchanged"} (${command})`);
    if (cleared?.removed.length) console.log(`  Claude Code's export, which plevsy-dev wrote for an edge, removed (${cleared.removed.join(", ")})`);
    if (cleared?.left.length) console.log(`  left ${cleared.left.join(", ")}: changed since plevsy-dev wrote ${cleared.left.length === 1 ? "it" : "them"}`);
    if (command === USER_COMMAND_NPX) console.log("  npx resolves the package on every hook run; npm install -g @plevsy/dev makes the hook start faster");
    if (exportTo) console.log(`  Claude Code's OpenTelemetry export goes to ${exportTo}: logs only, no content, every repository on this machine`);
    else if (!pairing?.edge && !local) console.log("  Export not written: it goes to an edge, and you are not paired with one (plevsy-dev pair --edge <url>)");
  } else {
    const path = projectSettingsPath(root);
    const changed = writeSettings(path, withOurs(readSettings(path), PROJECT_COMMAND));
    console.log(`.claude/settings.json: hooks ${changed ? "written" : "unchanged"}`);
    const st = exportState(safeSettings(userSettingsPath()));
    if (!local) {
      console.log(
        st.configured ? `  Claude Code's export (user scope, every repository): configured, to ${st.endpoint}` : "  Claude Code's export is user scope, and not configured: plevsy-dev init --user sets it"
      );
    }
    if (!onPath("plevsy-dev")) {
      console.log("  These hooks run an installed plevsy-dev only (so they do nothing for teammates without it):");
      console.log("  npm install -g @plevsy/dev");
    }
  }
  if (codexHere) {
    const path = codexHooksPath(root);
    let changed;
    try {
      changed = writeSettings(path, withOurs(readSettings(path), CODEX_COMMAND, CODEX_HOOK_EVENTS, CODEX_HOOK_TIMEOUT));
      console.log(`.codex/hooks.json: Codex hooks ${changed ? "written" : "unchanged"} (Stop and SubagentStart claim each conversation, SessionEnd ends it)`);
    } catch (e) {
      if (!(e instanceof SettingsError)) throw e;
      console.log(`.codex/hooks.json: ${e.message}`);
    }
    if (changed !== void 0 && local) {
      console.log("  Codex is not captured in local mode: these hooks do nothing until you pair with an edge");
    } else if (changed !== void 0) {
      if (!codexTrusts(root)) {
        console.log("  Codex runs them once you trust them, in Codex: open Codex in this repository once, trust the folder,");
        console.log('  then choose "Trust all and continue" when it asks to review the hooks. plevsy-dev writes no trust.');
      } else if (changed) {
        console.log('  Codex asks you to review hooks that changed: choose "Trust all and continue" the next time you open it here.');
      }
    }
    if (codexConfig !== void 0) {
      const changed2 = writeCodexConfig(codexConfig);
      console.log(`~/.codex/config.toml: export ${changed2 ? "written" : "unchanged"}, to ${codexEndpoint(pairing.endpoint)}: logs only, as JSON`);
      console.log("  tool_result.max_bytes = 0: Codex sends a tool call's output with its telemetry by default. Its command line it");
      console.log("  sends whatever is set; the edge drops both, and counts that they came.");
      console.log("  Codex's own metrics go to OpenAI by default, whatever Plevsy sets: plevsy-dev leaves metrics_exporter alone.");
      console.log("  Codex's export covers every repository on this machine, not only this one. Calls from repositories without");
      console.log("  the Plevsy hooks reach the edge with your account's email, are hashed there, and are dropped.");
    } else if (local) {
      const text = readText(codexConfigPath());
      if (p.flags.user && text !== void 0 && writeCodexConfig(withoutBlock(text))) {
        console.log("~/.codex/config.toml: Codex's export, which plevsy-dev wrote for an edge, removed");
      }
    } else if (p.flags.user && !pairing?.edge) {
      console.log("  Codex's export not written: it goes to an edge, and you are not paired with one (plevsy-dev pair --edge <url>)");
    } else if (!p.flags.user) {
      const st = codexExportState(readText(codexConfigPath()));
      console.log(
        st.configured ? `  Codex's export (user scope, every repository): configured, to ${st.endpoint}` : "  Codex's export is user scope, and not configured: plevsy-dev init --user sets it"
      );
    }
  }
  if (local && (claudeHere || codexHere)) {
    console.log("OpenTelemetry exports: not configured, since local mode sends nothing and there is nowhere to send them");
    for (const l of exportsLeaving()) console.log(`  warning: ${l.what}, so something still leaves this machine: ${l.fix}`);
  }
  const cursorHere = existsSync(join(root, ".cursor")) || existsSync(join(homedir(), ".cursor"));
  const mcp = !!p.flags.mcp || isRegistered(mcpJsonPath(root)) || isRegistered(cursorMcpPath(root));
  if (!mcp) {
    console.log("MCP server: not registered; plevsy-dev init --mcp registers model_policy for Claude Code and Cursor");
  } else {
    const entries = [[".mcp.json", mcpJsonPath(root), CLAUDE_SERVER]];
    if (cursorHere) entries.push([".cursor/mcp.json", cursorMcpPath(root), CURSOR_SERVER]);
    for (const [label, path, server] of entries) {
      try {
        const r = register(path, server);
        console.log(r === "taken" ? `${label}: left as it is: it has a server named plevsy that plevsy-dev did not write` : `${label}: MCP server plevsy ${r}`);
      } catch (e) {
        if (!(e instanceof SettingsError)) throw e;
        console.log(`${label}: ${e.message}`);
      }
    }
    if (claudeHere) {
      const path = projectSettingsPath(root);
      try {
        const changed = writeSettings(path, withEnabled(readSettings(path)));
        console.log(`.claude/settings.json: plevsy in enabledMcpjsonServers ${changed ? "written" : "unchanged"} (Claude Code honours it once you trust the folder)`);
      } catch (e) {
        if (!(e instanceof SettingsError)) throw e;
        console.log(`.claude/settings.json: ${e.message}`);
      }
    }
    if (!onPath("plevsy-dev")) console.log("  The server runs an installed plevsy-dev: npm install -g @plevsy/dev");
  }
  const targets = ["CLAUDE.md", "AGENTS.md"].filter((f) => existsSync(join(root, f)));
  if (targets.length === 0) targets.push(claudeHere ? "CLAUDE.md" : "AGENTS.md");
  for (const f of targets) {
    console.log(`${f}: attribution block ${upsertBlock(join(root, f), attributionBlock(cfg, mcp))}`);
    const policy = upsertPolicyBlock(join(root, f), placeholderPolicy(), true);
    if (policy !== "kept") console.log(`${f}: Model policy table ${policy === "unchanged" ? "unchanged" : "written, empty until plevsy-dev advise --write"}`);
  }
  const branch = readBranch(root);
  const ticket = ticketFor(branch, cfg.ticket_pattern);
  console.log(`
Repository ${cfg.repo ?? "(no origin remote)"}, branch ${branch ?? "(detached)"}, ticket ${ticket ?? "(none in the branch name)"}${cfg.team ? `, team ${cfg.team}` : ""}`);
  console.log("\nCoverage");
  printTable(coverage(root));
  if (!isPaired()) console.log("\nNot paired yet: nothing is captured until you run  plevsy-dev pair --edge <url>  (or pair --local)");
  return 0;
}
var HELP2, CONFIG_HEADER;
var init_init = __esm({
  "src/cmd/init.ts"() {
    init_git();
    init_agents();
    init_args();
    init_codex();
    init_fsutil();
    init_markers();
    init_mcpconfig();
    init_policyblock();
    init_local();
    init_otel();
    init_pairing();
    init_project();
    init_settings();
    init_toml();
    HELP2 = `plevsy-dev init [options]    (in a git repository)

  --team <name>             the team this repository's usage is attributed to
  --module <name>           optional: the module within the team's product
  --ticket-pattern <regex>  how to find the ticket in a branch name (default: a Jira key)
  --repo <owner/name>       default: from the origin remote
  --user                    put the hooks in ~/.claude/settings.json instead of the project's, and
                            point Claude Code's and Codex's OpenTelemetry exports at your edge (user scope only)
  --insecure                with --user: allow a plain-http edge that is not on this machine
  --mcp                     also register plevsy-dev mcp (model_policy) in .mcp.json and .cursor/mcp.json;
                            kept by every later init, removed by uninstall

Writes .plevsy.toml, the hooks, and a block in CLAUDE.md / AGENTS.md. Idempotent.`;
    CONFIG_HEADER = "# Written by plevsy-dev init. No keys or personal data: commit it. plevsy-dev uninstall removes it.";
  }
});

// src/cmd/uninstall.ts
var uninstall_exports = {};
__export(uninstall_exports, {
  uninstallMain: () => uninstallMain
});
function unhook(path, label, alsoExport = false) {
  let s;
  try {
    s = readSettings(path);
  } catch (e) {
    console.log(`${label}: ${e.message}`);
    return;
  }
  const ex = alsoExport ? withoutExport(s) : { settings: s, removed: [], left: [] };
  if (alsoExport) {
    if (ex.removed.length) console.log(`${label}: export settings removed (${ex.removed.join(", ")})`);
    if (ex.left.length) console.log(`${label}: left ${ex.left.join(", ")}: changed since plevsy-dev wrote ${ex.left.length === 1 ? "it" : "them"}`);
  }
  if (hasOurs(s).length === 0) {
    console.log(`${label}: no plevsy hooks`);
    if (ex.removed.length) writeOrRemove(path, ex.settings);
    return;
  }
  const next = withoutOurs(ex.settings);
  if (Object.keys(next).length === 0) {
    rmSync(path, { force: true });
    try {
      if (readdirSync(dirname(path)).length === 0) rmdirSync(dirname(path));
    } catch {
    }
    console.log(`${label}: hooks removed (the file held nothing else and was deleted)`);
  } else {
    writeSettings(path, next);
    console.log(`${label}: hooks removed`);
  }
}
async function uninstallMain(argv, cwd = process.cwd()) {
  const p = parseArgs(argv, { booleans: ["user", "all"] });
  if (p.flags.help) {
    console.log(HELP3);
    return 0;
  }
  const root = findRoot(cwd);
  if (root) {
    unhook(projectSettingsPath(root), ".claude/settings.json");
    unregister(projectSettingsPath(root), ".claude/settings.json", (s) => {
      const r = withoutEnabled(s);
      return { ...r, what: "plevsy removed from enabledMcpjsonServers" };
    });
    for (const [label, path] of [[".mcp.json", mcpJsonPath(root)], [".cursor/mcp.json", cursorMcpPath(root)]]) {
      unregister(path, label, (s) => ({ ...withoutServer(s), what: "MCP server plevsy removed" }));
    }
    if (existsSync(codexHooksPath(root))) unhook(codexHooksPath(root), ".codex/hooks.json");
    const cfg = join(root, CONFIG_NAME);
    const text = readText(cfg);
    if (text === void 0) console.log(`${CONFIG_NAME}: absent`);
    else if (text.startsWith(CONFIG_HEADER)) {
      rmSync(cfg, { force: true });
      console.log(`${CONFIG_NAME}: removed`);
    } else console.log(`${CONFIG_NAME}: kept (its first line is not init's header, so it was edited by hand)`);
    for (const f of ["CLAUDE.md", "AGENTS.md"]) console.log(`${f}: ${removeBlock(join(root, f))}`);
  } else {
    console.log("not in a git repository: nothing project-level to remove");
  }
  if (p.flags.user || p.flags.all) {
    unhook(userSettingsPath(), "~/.claude/settings.json", true);
    const text = readText(codexConfigPath());
    if (text !== void 0) {
      const removed = writeCodexConfig(withoutBlock(text));
      console.log(`~/.codex/config.toml: ${removed ? "export block removed" : "no plevsy block"}`);
    }
  }
  if (p.flags.all) {
    const recorded = existsSync(ledgerFile()) ? readLedger().length : void 0;
    rmSync(pairingFile(), { force: true });
    rmSync(cacheDir(), { recursive: true, force: true });
    console.log("pairing and cache: removed");
    if (recorded !== void 0) console.log(`cost ledger: removed, with the ${recorded} call${recorded === 1 ? "" : "s"} it held`);
  }
  return 0;
}
function writeOrRemove(path, s) {
  if (Object.keys(s).length === 0) rmSync(path, { force: true });
  else writeSettings(path, s);
}
function unregister(path, label, take) {
  if (!existsSync(path)) return;
  let s;
  try {
    s = readSettings(path);
  } catch (e) {
    if (!(e instanceof SettingsError)) throw e;
    console.log(`${label}: ${e.message}`);
    return;
  }
  const r = take(s);
  if (!r.removed) return;
  writeOrRemove(path, r.settings);
  console.log(`${label}: ${r.what}${Object.keys(r.settings).length === 0 ? " (the file held nothing else and was deleted)" : ""}`);
}
var HELP3;
var init_uninstall = __esm({
  "src/cmd/uninstall.ts"() {
    init_agents();
    init_args();
    init_fsutil();
    init_markers();
    init_ledger();
    init_paths();
    init_project();
    init_codex();
    init_otel();
    init_mcpconfig();
    init_settings();
    init_init();
    HELP3 = `plevsy-dev uninstall [--user] [--all]

  (default)  in a repository: the project hooks, .plevsy.toml, the CLAUDE.md / AGENTS.md blocks,
             and the MCP server in .mcp.json and .cursor/mcp.json
  --user     also the hooks and Claude Code's export settings in ~/.claude/settings.json,
             and the export block in ~/.codex/config.toml
  --all      also the pairing (~/.config/plevsy/dev.json) and the cache (~/.cache/plevsy), unsent calls
             and the cost ledger included`;
  }
});

// src/catalog/decimal.ts
var Decimal;
var init_decimal = __esm({
  "src/catalog/decimal.ts"() {
    Decimal = class _Decimal {
      constructor(mantissa, scale) {
        this.mantissa = mantissa;
        this.scale = scale;
      }
      mantissa;
      scale;
      static ZERO = new _Decimal(0n, 0);
      static of(n2) {
        if (typeof n2 === "number" && !Number.isSafeInteger(n2)) throw new RangeError(`${n2} is not a safe integer`);
        return new _Decimal(BigInt(n2), 0);
      }
      /** Parses a decimal string as shopspring/decimal does: digits, a point, an exponent. */
      static parse(text) {
        const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text);
        if (!m || m[2] === "" && (m[3] ?? "") === "") throw new SyntaxError(`${JSON.stringify(text)} is not a decimal`);
        const [, sign, whole, frac = "", exp = "0"] = m;
        let mantissa = BigInt((whole || "0") + frac);
        if (sign === "-") mantissa = -mantissa;
        let scale = frac.length - Number(exp);
        if (scale < 0) {
          mantissa *= 10n ** BigInt(-scale);
          scale = 0;
        }
        return new _Decimal(mantissa, scale);
      }
      isNegative() {
        return this.mantissa < 0n;
      }
      isZero() {
        return this.mantissa === 0n;
      }
      at(scale) {
        return this.mantissa * 10n ** BigInt(scale - this.scale);
      }
      add(o) {
        const s = Math.max(this.scale, o.scale);
        return new _Decimal(this.at(s) + o.at(s), s);
      }
      mul(o) {
        return new _Decimal(this.mantissa * o.mantissa, this.scale + o.scale);
      }
      /** Multiplies by 10^n: shift(-6) turns a per-million rate into a per-token one. */
      shift(n2) {
        if (n2 <= 0) return new _Decimal(this.mantissa, this.scale - n2);
        const s = this.scale - n2;
        return s >= 0 ? new _Decimal(this.mantissa, s) : new _Decimal(this.mantissa * 10n ** BigInt(-s), 0);
      }
      compare(o) {
        const s = Math.max(this.scale, o.scale);
        const a = this.at(s);
        const b = o.at(s);
        return a < b ? -1 : a > b ? 1 : 0;
      }
      equals(o) {
        return this.compare(o) === 0;
      }
      /** The exact value with no trailing zeros, as shopspring's String() writes it. */
      toString() {
        let m = this.mantissa;
        let s = this.scale;
        while (s > 0 && m % 10n === 0n) {
          m /= 10n;
          s--;
        }
        const neg = m < 0n;
        let digits = (neg ? -m : m).toString();
        if (s > 0) {
          digits = digits.padStart(s + 1, "0");
          digits = `${digits.slice(0, -s)}.${digits.slice(-s)}`;
        }
        return neg ? `-${digits}` : digits;
      }
      /** Rounded half away from zero to `places` decimals, for printing only. */
      toFixed(places) {
        if (this.scale <= places) {
          const m = this.at(places);
          return new _Decimal(m, places).padded(places);
        }
        const div = 10n ** BigInt(this.scale - places);
        const neg = this.mantissa < 0n;
        const abs = neg ? -this.mantissa : this.mantissa;
        let q = abs / div;
        if (abs % div * 2n >= div) q++;
        return new _Decimal(neg ? -q : q, places).padded(places);
      }
      padded(places) {
        const neg = this.mantissa < 0n;
        let digits = (neg ? -this.mantissa : this.mantissa).toString();
        if (places > 0) {
          digits = digits.padStart(places + 1, "0");
          digits = `${digits.slice(0, -places)}.${digits.slice(-places)}`;
        }
        return neg ? `-${digits}` : digits;
      }
    };
  }
});

// src/catalog/json.ts
function parseStrict(text) {
  let i = 0;
  const ws = () => {
    while (i < text.length && " 	\n\r".includes(text[i])) i++;
  };
  const fail = (what) => {
    throw new JSONError(`${what} at offset ${i}`);
  };
  const value = () => {
    ws();
    const c = text[i];
    if (c === "{") return object();
    if (c === "[") return array();
    if (c === '"') return string();
    if (c === "t" && text.startsWith("true", i)) return i += 4, true;
    if (c === "f" && text.startsWith("false", i)) return i += 5, false;
    if (c === "n" && text.startsWith("null", i)) return i += 4, null;
    if (c === "-" || c !== void 0 && c >= "0" && c <= "9") return number();
    return fail("unexpected input");
  };
  const object = () => {
    i++;
    const out2 = /* @__PURE__ */ Object.create(null);
    ws();
    if (text[i] === "}") return i++, out2;
    for (; ; ) {
      ws();
      if (text[i] !== '"') fail("expected a key");
      const key2 = string();
      if (Object.prototype.hasOwnProperty.call(out2, key2)) fail(`duplicate key ${JSON.stringify(key2)}`);
      ws();
      if (text[i] !== ":") fail("expected a colon");
      i++;
      out2[key2] = value();
      ws();
      if (text[i] === ",") {
        i++;
        continue;
      }
      if (text[i] === "}") return i++, out2;
      fail("expected a comma or a closing brace");
    }
  };
  const array = () => {
    i++;
    const out2 = [];
    ws();
    if (text[i] === "]") return i++, out2;
    for (; ; ) {
      out2.push(value());
      ws();
      if (text[i] === ",") {
        i++;
        continue;
      }
      if (text[i] === "]") return i++, out2;
      fail("expected a comma or a closing bracket");
    }
  };
  const string = () => {
    const start = i;
    i++;
    for (; ; ) {
      const c = text[i];
      if (c === void 0) fail("unterminated string");
      if (c === '"') break;
      if (c === "\\") i += 2;
      else if (c < " ") fail("a control character in a string");
      else i++;
    }
    i++;
    try {
      return JSON.parse(text.slice(start, i));
    } catch {
      return fail("a malformed string");
    }
  };
  const number = () => {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) fail("a malformed number");
    i += m[0].length;
    return new JSONNumber(m[0]);
  };
  const out = value();
  ws();
  if (i !== text.length) fail("trailing content after the top-level value");
  return out;
}
function canonicalNumber(n2) {
  if (/^-?\d+$/.test(n2.text)) {
    const v = BigInt(n2.text);
    if (v >= INT64_MIN && v <= INT64_MAX) return v.toString();
  }
  const f = Number(n2.text);
  if (!Number.isFinite(f)) throw new JSONError(`number ${n2.text} is not finite`);
  if (!Number.isInteger(f)) throw new JSONError(`number ${n2.text} is fractional; a catalog writes decimals as strings`);
  if (Math.abs(f) >= 1e21) throw new JSONError(`number ${n2.text} is too large to canonicalise`);
  return BigInt(f).toString();
}
function canonicalize(value, exclude = []) {
  const write = (v, top) => {
    if (v === null) return "null";
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "string") return JSON.stringify(v);
    if (v instanceof JSONNumber) return canonicalNumber(v);
    if (Array.isArray(v)) return `[${v.map((x) => write(x, false)).join(",")}]`;
    const keys = Object.keys(v).filter((k) => !(top && exclude.includes(k))).sort(byCodeUnits);
    return `{${keys.map((k) => `${JSON.stringify(k)}:${write(v[k], false)}`).join(",")}}`;
  };
  if (value === null || typeof value !== "object" || Array.isArray(value) || value instanceof JSONNumber) {
    throw new JSONError("the top-level value is not an object");
  }
  return write(value, true);
}
var JSONNumber, JSONError, INT64_MIN, INT64_MAX, byCodeUnits;
var init_json = __esm({
  "src/catalog/json.ts"() {
    JSONNumber = class {
      constructor(text) {
        this.text = text;
      }
      text;
    };
    JSONError = class extends Error {
    };
    INT64_MIN = -(2n ** 63n);
    INT64_MAX = 2n ** 63n - 1n;
    byCodeUnits = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  }
});
function verifyCatalog(text, keys = TRUSTED_KEYS) {
  let doc;
  try {
    doc = parseStrict(text);
  } catch (e) {
    return refuse("malformed", `not a catalog: ${e.message}`);
  }
  if (!isObject2(doc)) return refuse("malformed", "not a catalog: the document is not an object");
  const schema = doc.schema;
  if (typeof schema !== "string") return refuse("malformed", "not a catalog: schema is not a string");
  if (!SCHEMAS.includes(schema)) {
    return refuse("unsupported_schema", `schema ${JSON.stringify(schema)} is not one of ${SCHEMAS.join(", ")}`);
  }
  const sig = doc.signature;
  if (sig === void 0 || sig === null) return refuse("no_signature", "the catalog is not signed");
  if (!isObject2(sig)) return refuse("malformed", "not a catalog: signature is not an object");
  const keyId = sig.key_id ?? "";
  const value = sig.value ?? "";
  if (typeof keyId !== "string" || typeof value !== "string") return refuse("malformed", "not a catalog: the signature block is not two strings");
  if (keyId === "" && value === "") return refuse("no_signature", "the catalog is not signed");
  if (keyId === "") return refuse("no_signature", "the signature block names no key_id");
  if (value === "") return refuse("no_signature", "the signature block carries no value");
  const encoded = Object.hasOwn(keys, keyId) ? keys[keyId] : void 0;
  if (encoded === void 0) {
    return refuse("untrusted_key", `signed by key ${JSON.stringify(keyId)}, which this plevsy-dev does not trust (trusted: ${Object.keys(keys).sort().join(", ")})`, keyId);
  }
  const signature = Buffer.from(value, "base64");
  if (signature.length !== 64 || signature.toString("base64") !== value) return refuse("bad_signature", "the signature is not 64 bytes of base64");
  let payload;
  try {
    payload = canonicalize(doc, ["signature"]);
  } catch (e) {
    return refuse("malformed", `not a catalog: ${e.message}`);
  }
  const key2 = createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(encoded, "base64")]), format: "der", type: "spki" });
  if (!verify(null, Buffer.from(payload, "utf8"), key2, signature)) return refuse("bad_signature", "the catalog signature does not verify");
  return decode(doc, schema, keyId);
}
function date2(v, where, problems) {
  if (typeof v !== "string" || !DATE.test(v)) {
    problems.push(`${where}: must be a YYYY-MM-DD string`);
    return NaN;
  }
  const ms = Date.parse(`${v}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== v) problems.push(`${where}: ${v} is not a date`);
  return ms;
}
function decimal2(v, where, problems) {
  if (typeof v !== "string") {
    problems.push(`${where}: must be a decimal string, not a number`);
    return Decimal.ZERO;
  }
  if (v.trim() === "") {
    problems.push(`${where}: must not be empty`);
    return Decimal.ZERO;
  }
  try {
    return Decimal.parse(v);
  } catch {
    problems.push(`${where}: ${JSON.stringify(v)} is not a decimal`);
    return Decimal.ZERO;
  }
}
function decode(doc, schema, keyId) {
  const problems = [];
  const version = doc.catalog_version;
  let v = 0;
  if (!(version instanceof JSONNumber) || !/^-?\d+$/.test(version.text)) problems.push("catalog_version: must be an integer");
  else {
    const big2 = BigInt(version.text);
    if (big2 <= 0n) problems.push(`catalog_version: must be positive, got ${version.text}`);
    else if (big2 > BigInt(Number.MAX_SAFE_INTEGER)) problems.push("catalog_version: too large");
    else v = Number(big2);
  }
  const publishedAt = doc.published_at;
  if (typeof publishedAt !== "string" || !RFC3339.test(publishedAt) || Number.isNaN(Date.parse(publishedAt))) {
    problems.push("published_at: is required, as an RFC 3339 time");
  }
  const currency = str4(doc.currency);
  if (currency === "") problems.push("currency: is required");
  const models = [];
  const rawModels = doc.models;
  if (!Array.isArray(rawModels) || rawModels.length === 0) problems.push("models: must not be empty");
  const seen = /* @__PURE__ */ new Set();
  let tiered = false;
  for (const [i, m] of (Array.isArray(rawModels) ? rawModels : []).entries()) {
    if (!isObject2(m)) {
      problems.push(`models[${i}]: is not an object`);
      continue;
    }
    const where = `models[${i}] (${str4(m.provider)}/${str4(m.model_id)})`;
    const provider2 = str4(m.provider);
    const modelId = str4(m.model_id);
    if (!PROVIDERS2.includes(provider2)) problems.push(`${where}: provider ${JSON.stringify(provider2)} is not known`);
    if (modelId === "") problems.push(`${where}: model_id is required`);
    const key2 = `${provider2}/${modelId}`.toLowerCase();
    if (seen.has(key2)) problems.push(`models[${i}]: ${provider2}/${modelId} appears twice`);
    seen.add(key2);
    const aliases = [];
    if (m.aliases !== void 0 && m.aliases !== null) {
      if (!Array.isArray(m.aliases)) problems.push(`${where}: aliases must be a list`);
      else
        for (const a of m.aliases) {
          if (typeof a !== "string" || a === "") problems.push(`${where}: aliases must be non-empty strings`);
          else aliases.push(a);
        }
    }
    const rawPrices = m.prices;
    if (!Array.isArray(rawPrices) || rawPrices.length === 0) problems.push(`${where}: prices must not be empty`);
    const prices = priceList(rawPrices, where, problems);
    const model = { provider: provider2, modelId, aliases, prices };
    if (m.tiers !== void 0 || m.tier_unverified !== void 0) tiered = true;
    decodeTiers(m, model, where, problems);
    models.push(model);
  }
  if (tiered && schema !== SCHEMA_V3) problems.push(`tiers and tier_unverified need ${JSON.stringify(SCHEMA_V3)}; ${JSON.stringify(schema)} forbids them`);
  const modifiers = [];
  const rawMods = doc.modifiers;
  if (rawMods !== void 0 && rawMods !== null && !Array.isArray(rawMods)) problems.push("modifiers: must be a list");
  for (const [i, mod] of (Array.isArray(rawMods) ? rawMods : []).entries()) {
    if (!isObject2(mod)) {
      problems.push(`modifiers[${i}]: is not an object`);
      continue;
    }
    const provider2 = str4(mod.provider);
    const kind = str4(mod.kind);
    const region = str4(mod.region);
    if (!PROVIDERS2.includes(provider2)) problems.push(`modifiers[${i}]: provider ${JSON.stringify(provider2)} is not known`);
    if (!MODIFIER_KINDS.includes(kind)) problems.push(`modifiers[${i}]: kind ${JSON.stringify(kind)} is not a known modifier`);
    if (kind === "region" && region === "") problems.push(`modifiers[${i}]: region modifiers require a region`);
    if (kind !== "region" && region !== "") problems.push(`modifiers[${i}]: ${kind} modifiers must not set a region`);
    const multiplier = decimal2(mod.multiplier, `modifiers[${i}]: multiplier`, problems);
    if (multiplier.isNegative()) problems.push(`modifiers[${i}]: multiplier must not be negative`);
    const validFrom = date2(mod.valid_from, `modifiers[${i}]: valid_from`, problems);
    modifiers.push({ provider: provider2, kind, modelId: str4(mod.model_id), region, multiplier, validFrom });
  }
  if (problems.length) refuse("invalid", `the catalog is signed but invalid: ${problems.slice(0, 3).join("; ")}${problems.length > 3 ? ` (and ${problems.length - 3} more)` : ""}`);
  return { schema, version: v, publishedAt, currency, models, modifiers, keyId };
}
function priceList(raw, where, problems) {
  const prices = [];
  const seenPrice = /* @__PURE__ */ new Set();
  for (const p of Array.isArray(raw) ? raw : []) {
    if (!isObject2(p)) {
      problems.push(`${where}: a price is not an object`);
      continue;
    }
    const tokenClass = str4(p.token_class);
    if (!TOKEN_CLASSES.includes(tokenClass)) {
      problems.push(`${where}: token_class ${JSON.stringify(p.token_class)} is not a known class`);
      continue;
    }
    const perMTok = decimal2(p.price_per_mtok, `${where}: ${tokenClass} price_per_mtok`, problems);
    if (perMTok.isNegative()) problems.push(`${where}: ${tokenClass}: price_per_mtok must not be negative`);
    const validFrom = date2(p.valid_from, `${where}: ${tokenClass} valid_from`, problems);
    const k = `${tokenClass}/${str4(p.valid_from)}`;
    if (seenPrice.has(k)) problems.push(`${where}: ${tokenClass}: two prices share valid_from ${str4(p.valid_from)}`);
    seenPrice.add(k);
    prices.push({ tokenClass, perMTok, validFrom });
  }
  return prices;
}
function integer(v, where, problems) {
  if (!(v instanceof JSONNumber) || !/^-?\d+$/.test(v.text)) {
    problems.push(`${where}: must be an integer`);
    return void 0;
  }
  return BigInt(v.text);
}
function counts(v, where, problems) {
  const out = [];
  if (v !== void 0 && v !== null && !Array.isArray(v)) {
    problems.push(`${where}: must be a list`);
    return out;
  }
  for (const c of Array.isArray(v) ? v : []) {
    if (typeof c !== "string" || !PROMPT_CLASSES.includes(c)) {
      problems.push(`${where}: ${JSON.stringify(c)} is not part of a prompt (one of ${PROMPT_CLASSES.join(", ")})`);
      continue;
    }
    if (out.includes(c)) problems.push(`${where}: ${JSON.stringify(c)} appears twice`);
    out.push(c);
  }
  if (!out.includes("input")) problems.push(`${where} must include "input"`);
  return out;
}
function source(o, where, problems) {
  const s = o.source;
  let ok = false;
  if (typeof s === "string" && s !== "") {
    try {
      const u = new URL(s);
      ok = u.protocol === "https:" && u.host !== "";
    } catch {
      ok = false;
    }
  }
  if (!ok) problems.push(`${where}.source must be the provider page's https URL, got ${JSON.stringify(s ?? "")}`);
  if (o.retrieved_at === void 0 || o.retrieved_at === null) problems.push(`${where}.retrieved_at is required`);
  else date2(o.retrieved_at, `${where}.retrieved_at`, problems);
}
function decodeTiers(m, model, where, problems) {
  const rawTiers = m.tiers;
  const rawFlag = m.tier_unverified;
  const hasTiers = rawTiers !== void 0 && rawTiers !== null;
  const hasFlag = rawFlag !== void 0 && rawFlag !== null;
  if (hasTiers && hasFlag) {
    problems.push(`${where}: a model carries tiers or tier_unverified, never both`);
    return;
  }
  if (hasTiers) {
    if (!isObject2(rawTiers)) {
      problems.push(`${where}: tiers is not an object`);
      return;
    }
    const tierCounts = counts(rawTiers.counts, `${where}: tiers.counts`, problems);
    source(rawTiers, `${where}: tiers`, problems);
    const rawAbove = rawTiers.above;
    if (!Array.isArray(rawAbove) || rawAbove.length === 0) problems.push(`${where}: tiers.above must not be empty`);
    const base = classesOf(model.prices);
    const above = [];
    let previous = 0n;
    for (const [j, t] of (Array.isArray(rawAbove) ? rawAbove : []).entries()) {
      const at = `${where}: tiers.above[${j}]`;
      if (!isObject2(t)) {
        problems.push(`${at}: is not an object`);
        continue;
      }
      const promptTokens = integer(t.prompt_tokens, `${at}: prompt_tokens`, problems) ?? 0n;
      if (promptTokens <= previous) problems.push(`${at}: prompt_tokens ${promptTokens} must be greater than ${previous}`);
      previous = promptTokens;
      const prices = priceList(t.prices, at, problems);
      const got = classesOf(prices);
      if (got.join(",") !== base.join(",")) problems.push(`${at}: prices classes ${got.join(", ")}, the model's prices ${base.join(", ")}`);
      above.push({ promptTokens, prices });
    }
    model.tiers = { counts: tierCounts, above };
  }
  if (hasFlag) {
    if (!isObject2(rawFlag)) {
      problems.push(`${where}: tier_unverified is not an object`);
      return;
    }
    const flagCounts = counts(rawFlag.counts, `${where}: tier_unverified.counts`, problems);
    source(rawFlag, `${where}: tier_unverified`, problems);
    const promptTokens = integer(rawFlag.prompt_tokens, `${where}: tier_unverified.prompt_tokens`, problems) ?? 0n;
    if (promptTokens <= 0n) problems.push(`${where}: tier_unverified.prompt_tokens must be positive, got ${promptTokens}`);
    if (typeof rawFlag.reason !== "string" || rawFlag.reason === "") problems.push(`${where}: tier_unverified.reason is required: say what the page leaves open`);
    model.tierUnverified = { counts: flagCounts, promptTokens };
  }
}
var TRUSTED_KEYS, SCHEMAS, SCHEMA_V3, PROMPT_CLASSES, TOKEN_CLASSES, MODIFIER_KINDS, PROVIDERS2, CatalogRefused, refuse, SPKI_ED25519, isObject2, DATE, RFC3339, str4, classesOf;
var init_catalog = __esm({
  "src/catalog/catalog.ts"() {
    init_decimal();
    init_json();
    TRUSTED_KEYS = {
      "plevsy-20260910": "HATGPIRX1778hfZQErnYFEspHBcILcTRDau4drv0dM0=",
      "plevsy-20260911": "BgRy8rKCAKk/CZ9Fku711ZITF4czJh3HcSTfEif1dTM=",
      "plevsy-catalog-v1": "ICrQ64/XZJnJagTsgcMjQ2FOeoAA9Ifl0xcJssc31+8="
    };
    SCHEMAS = ["plevsy.catalog.v1", "plevsy.catalog.v2", "plevsy.catalog.v3"];
    SCHEMA_V3 = "plevsy.catalog.v3";
    PROMPT_CLASSES = ["input", "cache_read", "cache_write_5m", "cache_write_1h"];
    TOKEN_CLASSES = ["input", "output", "cache_read", "cache_write_5m", "cache_write_1h", "reasoning"];
    MODIFIER_KINDS = ["batch", "fast_mode", "region"];
    PROVIDERS2 = ["anthropic", "openai", "google", "azure_openai", "bedrock", "mistral", "other"];
    CatalogRefused = class extends Error {
      constructor(reason, message, keyId) {
        super(message);
        this.reason = reason;
        this.keyId = keyId;
      }
      reason;
      keyId;
    };
    refuse = (reason, message, keyId) => {
      throw new CatalogRefused(reason, message, keyId);
    };
    SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");
    isObject2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof JSONNumber);
    DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
    RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
    str4 = (v) => typeof v === "string" ? v : "";
    classesOf = (prices) => [...new Set(prices.map((p) => p.tokenClass))].sort();
  }
});

// src/pricing.ts
function big(n2) {
  if (n2 === void 0) return void 0;
  if (typeof n2 === "bigint") return n2;
  if (!Number.isSafeInteger(n2)) throw new RangeError(`token count ${n2} is not a safe integer`);
  return BigInt(n2);
}
function countsByClass(u) {
  const out = [
    ["input", big(u.inputTokens)],
    ["output", big(u.outputTokens)]
  ];
  const optional = [
    ["cache_read", u.cacheReadTokens],
    ["cache_write_5m", u.cacheWriteTokens],
    ["cache_write_1h", u.cacheWrite1hTokens],
    ["reasoning", u.reasoningTokens]
  ];
  for (const [cls, n2] of optional) if (n2 !== void 0) out.push([cls, big(n2)]);
  return out;
}
function latestAt(points, ts) {
  let found;
  for (const p of points ?? []) {
    if (p.validFrom > ts) break;
    found = p.price;
  }
  return found;
}
function lookupWithFallback(prices, cls, ts) {
  const exact = latestAt(prices.get(cls), ts);
  if (exact) return exact;
  const peer = PEER[cls];
  if (peer) {
    const p = latestAt(prices.get(peer), ts);
    if (p) return p;
  }
  const sub = FALLBACK[cls];
  return sub ? latestAt(prices.get(sub), ts) : void 0;
}
function byClassOf(prices) {
  const byClass = /* @__PURE__ */ new Map();
  for (const p of prices) {
    const points = byClass.get(p.tokenClass) ?? [];
    points.push({ validFrom: p.validFrom, price: p.perMTok });
    byClass.set(p.tokenClass, points);
  }
  for (const points of byClass.values()) points.sort((a, b) => a.validFrom - b.validFrom);
  return byClass;
}
function promptLength(u, counts2) {
  let n2 = 0n;
  let unsplit = false;
  for (const c of counts2) {
    if (c === "input") n2 += big(u.inputTokens);
    else if (c === "cache_read") n2 += big(u.cacheReadTokens) ?? 0n;
    else if (c === "cache_write_5m") {
      n2 += big(u.cacheWriteTokens) ?? 0n;
      unsplit = true;
    } else {
      n2 += big(u.cacheWrite1hTokens) ?? 0n;
      unsplit = true;
    }
  }
  if (unsplit) n2 += big(u.cacheWriteUnsplitTokens) ?? 0n;
  return n2;
}
function tierOf(t, u) {
  if (!t) return 0n;
  const length = promptLength(u, t.counts);
  let tier = 0n;
  for (const a of t.above) if (length > a.over) tier = a.over;
  return tier;
}
function tierName(t, over, u) {
  if (t && t.above.length > 0) return over === 0n ? `up_to_${t.above[0].over}` : `over_${over}`;
  if (t?.unverified !== void 0 && promptLength(u, t.counts) > t.unverified) return `unverified_over_${t.unverified}`;
  return "";
}
var overFlaggedThreshold, fold, key, DATE_SUFFIX, FALLBACK, PEER, Prices;
var init_pricing = __esm({
  "src/pricing.ts"() {
    init_catalog();
    init_decimal();
    overFlaggedThreshold = (r) => r.tier.startsWith("unverified_over_");
    fold = (s) => s.trim().toLowerCase();
    key = (provider2, model) => `${provider2}\0${model}`;
    DATE_SUFFIX = /-(?:\d{8}|\d{4}-\d{2}-\d{2})$/;
    FALLBACK = {
      cache_read: "input",
      cache_write_5m: "input",
      cache_write_1h: "input",
      reasoning: "output"
    };
    PEER = { cache_write_5m: "cache_write_1h", cache_write_1h: "cache_write_5m" };
    Prices = class {
      version;
      currency;
      prices = /* @__PURE__ */ new Map();
      tiers = /* @__PURE__ */ new Map();
      aliases = /* @__PURE__ */ new Map();
      modifiers = /* @__PURE__ */ new Map();
      constructor(catalog) {
        this.version = catalog.version;
        this.currency = catalog.currency;
        for (const m of catalog.models) {
          const provider2 = fold(m.provider);
          const id = fold(m.modelId);
          this.prices.set(key(provider2, id), byClassOf(m.prices));
          if (m.tiers) {
            const above = m.tiers.above.map((t) => ({ over: t.promptTokens, prices: byClassOf(t.prices) }));
            above.sort((a, b) => a.over < b.over ? -1 : a.over > b.over ? 1 : 0);
            this.tiers.set(key(provider2, id), { counts: m.tiers.counts, above });
          }
          if (m.tierUnverified) {
            this.tiers.set(key(provider2, id), { counts: m.tierUnverified.counts, above: [], unverified: m.tierUnverified.promptTokens });
          }
          this.aliases.set(key(provider2, id), id);
          for (const alias of m.aliases) this.aliases.set(key(provider2, fold(alias)), id);
        }
        for (const mod of catalog.modifiers) {
          const provider2 = fold(mod.provider);
          const list = this.modifiers.get(provider2) ?? [];
          list.push({ kind: mod.kind, model: fold(mod.modelId), region: fold(mod.region), validFrom: mod.validFrom, value: mod.multiplier });
          this.modifiers.set(provider2, list);
        }
        for (const list of this.modifiers.values()) list.sort((a, b) => a.validFrom - b.validFrom);
      }
      /** The cost of one call at list price, at the moment it was made (Unix ms). */
      resolve(provider2, model, ts, usage2, req = {}) {
        const p = fold(provider2);
        const id = this.modelId(p, model);
        if (id === void 0) return { status: "unpriced", tier: "" };
        const tiers = this.tiers.get(key(p, id));
        const over = tierOf(tiers, usage2);
        const tier = tierName(tiers, over, usage2);
        const unpriced = { status: "unpriced", tier };
        const prices = over === 0n ? this.prices.get(key(p, id)) : tiers.above.find((t) => t.over === over).prices;
        if (!prices) return unpriced;
        if (!latestAt(prices.get("input"), ts) || !latestAt(prices.get("output"), ts)) return unpriced;
        let total = Decimal.ZERO;
        for (const [cls, count4] of countsByClass(usage2)) {
          if (count4 <= 0n) continue;
          const price = lookupWithFallback(prices, cls, ts);
          if (!price) continue;
          total = total.add(Decimal.of(count4).mul(price).shift(-6));
        }
        for (const m of this.matchingModifiers(p, id, ts, req)) total = total.mul(m);
        const unsplit = big(usage2.cacheWriteUnsplitTokens);
        return { cost: total, status: unsplit !== void 0 && unsplit > 0n ? "partial" : "priced", tier };
      }
      /** Whether the catalog names this model at all, by any of its names. */
      knows(provider2, model) {
        return this.modelId(fold(provider2), model) !== void 0;
      }
      modelId(provider2, model) {
        const candidate = fold(model);
        if (candidate === "") return void 0;
        const direct = this.aliases.get(key(provider2, candidate));
        if (direct !== void 0) return direct;
        const stripped = candidate.replace(DATE_SUFFIX, "");
        if (stripped !== candidate) return this.aliases.get(key(provider2, stripped));
        return void 0;
      }
      matchingModifiers(provider2, id, ts, req) {
        const mods = this.modifiers.get(provider2);
        if (!mods) return [];
        const latest = /* @__PURE__ */ new Map();
        const region = fold(req.region ?? "");
        for (const m of mods) {
          if (m.validFrom > ts) break;
          if (m.model !== "" && m.model !== id) continue;
          if (m.kind === "batch" && !req.batch) continue;
          if (m.kind === "fast_mode" && !req.fastMode) continue;
          if (m.kind === "region" && (region === "" || m.region !== region)) continue;
          latest.set(m.kind, m.value);
        }
        return MODIFIER_KINDS.flatMap((k) => latest.has(k) ? [latest.get(k)] : []);
      }
    };
  }
});
function shownKeyId(id) {
  const chars = [...id];
  return JSON.stringify(chars.length > MAX_SHOWN_KEY_ID ? `${chars.slice(0, MAX_SHOWN_KEY_ID).join("")}\u2026` : id);
}
function bundledText() {
  try {
    return readFileSync(new URL("./catalog.json", import.meta.url), "utf8");
  } catch {
    return void 0;
  }
}
function verified(where, text, keys) {
  try {
    return { catalog: verifyCatalog(text, keys) };
  } catch (e) {
    if (!(e instanceof CatalogRefused)) throw e;
    const why = REASONS[e.reason];
    recordDrop(catalogRefused(where, why), {});
    if (e.reason === "unsupported_schema") return { why: `${why}; ${NEWER}` };
    if (e.reason === "untrusted_key" && e.keyId !== void 0) {
      return { why: `signed by key ${shownKeyId(e.keyId)}, which this plevsy-dev does not trust; a newer plevsy-dev may` };
    }
    return { why };
  }
}
async function loadCatalog(pairing, opts = {}) {
  const keys = opts.keys ?? TRUSTED_KEYS;
  const text = (opts.bundled ?? bundledText)();
  const bundled = text === void 0 ? { why: "no bundled copy in this install" } : verified("bundled", text, keys);
  if (pairing?.local && bundled.catalog) return { source: "bundled", catalog: bundled.catalog, prices: new Prices(bundled.catalog) };
  let note;
  if (!pairing) note = "not paired";
  else if (pairing.local) note = "local mode asks no one";
  else if (!pairing.edge) note = "paired with a hub, which serves no catalog to a machine";
  else {
    const fromEdge = await fetchEdge(pairing.endpoint, opts.fetch ?? fetch, opts.timeoutMs ?? EDGE_TIMEOUT_MS);
    if ("text" in fromEdge) {
      const edge = verified("edge", fromEdge.text, keys);
      if (edge.catalog && (!bundled.catalog || edgeWins(edge.catalog, bundled.catalog))) {
        return { source: "edge", catalog: edge.catalog, prices: new Prices(edge.catalog) };
      }
      if (edge.catalog && edge.catalog.version === bundled.catalog.version) {
        recordDrop(catalogRefused("edge", "the same version in a schema that says less"), {});
        note = `the edge serves catalog ${edge.catalog.version} in ${edge.catalog.schema}, the bundled copy in ${bundled.catalog.schema}`;
      } else if (edge.catalog) {
        const why = `the edge serves catalog ${edge.catalog.version}, older than the bundled ${bundled.catalog.version}`;
        recordDrop(catalogRefused("edge", "older than the bundled copy"), {});
        note = why;
      } else note = `the edge's catalog was refused: ${edge.why}`;
    } else note = fromEdge.why;
  }
  if (bundled.catalog) return { source: "bundled", catalog: bundled.catalog, prices: new Prices(bundled.catalog), note };
  return { source: "none", note: `${note}; the bundled copy: ${bundled.why}` };
}
async function fetchEdge(endpoint, f, timeoutMs) {
  try {
    const res = await f(`${endpoint}/v1/catalog.json`, { headers: { [SCHEMAS_HEADER]: SCHEMAS_VALUE }, signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 404) return { why: "your edge has no catalog from its hub yet" };
    if (res.status === 406) {
      recordDrop(catalogRefused("edge", "no schema this plevsy-dev reads"), {});
      return { why: `your edge serves its catalog in no schema this plevsy-dev reads; ${NEWER}` };
    }
    if (res.status === 403) return { why: "your edge does not serve developer machines (a production edge)" };
    if (!res.ok) return { why: `your edge answered HTTP ${res.status}` };
    const length = Number(res.headers.get("content-length") ?? 0);
    if (length > MAX_CATALOG_BYTES) return { why: "your edge sent a catalog larger than this plevsy-dev reads" };
    const text = await res.text();
    if (Buffer.byteLength(text) > MAX_CATALOG_BYTES) return { why: "your edge sent a catalog larger than this plevsy-dev reads" };
    return { text };
  } catch {
    return { why: "no edge reachable" };
  }
}
var MAX_SHOWN_KEY_ID, SCHEMAS_HEADER, SCHEMAS_VALUE, NEWER, rank, edgeWins, EDGE_TIMEOUT_MS, MAX_CATALOG_BYTES, catalogRefused, REASONS;
var init_source = __esm({
  "src/catalog/source.ts"() {
    init_drops();
    init_pricing();
    init_catalog();
    MAX_SHOWN_KEY_ID = 64;
    SCHEMAS_HEADER = "X-Plevsy-Catalog-Schemas";
    SCHEMAS_VALUE = SCHEMAS.join(", ");
    NEWER = "a newer plevsy-dev reads it";
    rank = (schema) => SCHEMAS.indexOf(schema);
    edgeWins = (edge, bundled) => edge.version > bundled.version || edge.version === bundled.version && rank(edge.schema) >= rank(bundled.schema);
    EDGE_TIMEOUT_MS = 1500;
    MAX_CATALOG_BYTES = 4 * 1024 * 1024;
    catalogRefused = (where, why) => `${where} catalog refused: ${why}`;
    REASONS = {
      malformed: "not a catalog",
      unsupported_schema: "a schema this plevsy-dev does not know",
      no_signature: "not signed",
      untrusted_key: "signed by a key this plevsy-dev does not trust",
      bad_signature: "the signature does not verify",
      invalid: "signed but invalid"
    };
  }
});
function calls() {
  const byKey = /* @__PURE__ */ new Map();
  for (const c of readLedger()) byKey.set(c.key, c);
  for (const f of [spoolFile(), ...takenFiles()]) {
    let text;
    try {
      text = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    for (const e of parseSpool(text)) if (isCall(e) && !byKey.has(e.key)) byKey.set(e.key, pricedCall(e, anthropicUsage));
  }
  return [...byKey.values()];
}
function weekStart(now = Date.now()) {
  const d = new Date(now);
  d.setDate(d.getDate() - 6);
  return localDate(d.getTime());
}
function costReport(catalog, all = calls(), now = Date.now()) {
  const report = { catalog, today: emptyWindow(), week: emptyWindow(), unpriced: /* @__PURE__ */ new Map(), unpricedKnown: /* @__PURE__ */ new Set(), flagged: 0 };
  const prices = catalog.prices;
  if (!prices) return report;
  const today = localDate(now);
  const first = weekStart(now);
  for (const c of all) {
    const day2 = localDate(c.ts);
    if (day2 < first || day2 > today) continue;
    const r = prices.resolve(c.provider, c.model, c.ts, c.usage, c.request);
    const windows = day2 === today ? [report.week, report.today] : [report.week];
    for (const w of windows) {
      for (const line of [
        w.total,
        lineOf(w.byTicket, c.ticket ?? NO_TICKET),
        lineOf(w.byRepo, c.repo ?? NO_REPO),
        lineOf(w.byTool, c.tool)
      ]) {
        line.calls++;
        if (r.cost) line.cost = line.cost.add(r.cost);
        else line.unpriced++;
        if (r.status === "partial") line.partial = true;
      }
    }
    if (!r.cost) {
      report.unpriced.set(c.model, (report.unpriced.get(c.model) ?? 0) + 1);
      if (prices.knows(c.provider, c.model)) report.unpricedKnown.add(c.model);
    }
    if (overFlaggedThreshold(r)) report.flagged++;
  }
  return report;
}
function unpricedWhy(c, known) {
  if (known) return `with no price in force in catalog ${c.version} for when it was made`;
  if (c.schema === SCHEMA_V3) return `of a model catalog ${c.version} does not name`;
  return `with no price in catalog ${c.version} as plevsy-dev reads it (${c.schema}, which leaves out a model priced by prompt length)`;
}
function lineOf(m, key2) {
  let l = m.get(key2);
  if (!l) m.set(key2, l = emptyLine());
  return l;
}
function money(d, currency, partial = false) {
  const cent = Decimal.parse("0.005");
  const amount = !d.isZero() && d.compare(cent) < 0 ? `< ${symbol(currency)}0.01` : `${symbol(currency)}${d.toFixed(2)}`;
  const text = currency === "USD" ? amount : `${amount} ${currency}`;
  return partial ? `at least ${text}` : text;
}
function lineMoney(l, currency) {
  if (l.calls > 0 && l.unpriced === l.calls) return "unpriced";
  return money(l.cost, currency, l.partial || l.unpriced > 0);
}
function lineCalls(l) {
  const n2 = `${l.calls} call${l.calls === 1 ? "" : "s"}`;
  if (l.unpriced === 0) return n2;
  return l.unpriced === l.calls ? `${n2}, all unpriced` : `${n2}, ${l.unpriced} unpriced`;
}
function costJson(r) {
  const line = (l) => ({ cost: l.cost.toString(), partial: l.partial, calls: l.calls, unpriced: l.unpriced });
  const window = (w) => ({
    total: line(w.total),
    byTicket: Object.fromEntries([...w.byTicket].map(([k, v]) => [k, line(v)])),
    byRepository: Object.fromEntries([...w.byRepo].map(([k, v]) => [k, line(v)])),
    byTool: Object.fromEntries([...w.byTool].map(([k, v]) => [k, line(v)]))
  });
  const c = r.catalog.catalog;
  return {
    atListPrice: true,
    catalog: { source: r.catalog.source, version: c?.version, publishedAt: c?.publishedAt, note: r.catalog.note },
    currency: c?.currency,
    today: c ? window(r.today) : void 0,
    last7Days: c ? window(r.week) : void 0,
    unpriced: Object.fromEntries(r.unpriced),
    overFlaggedThreshold: r.flagged
  };
}
var NO_TICKET, NO_REPO, emptyLine, emptyWindow, symbol;
var init_cost = __esm({
  "src/cost.ts"() {
    init_anthropic();
    init_catalog();
    init_decimal();
    init_costinput();
    init_fsutil();
    init_pricing();
    init_ledger();
    init_spool();
    init_paths();
    init_spool();
    NO_TICKET = "(no ticket)";
    NO_REPO = "(no repository)";
    emptyLine = () => ({ cost: Decimal.ZERO, partial: false, calls: 0, unpriced: 0 });
    emptyWindow = () => ({ total: emptyLine(), byTicket: /* @__PURE__ */ new Map(), byRepo: /* @__PURE__ */ new Map(), byTool: /* @__PURE__ */ new Map() });
    symbol = (currency) => currency === "USD" ? "$" : "";
  }
});

// src/cmd/status.ts
var status_exports = {};
__export(status_exports, {
  bytesText: () => bytesText,
  statusMain: () => statusMain
});
async function statusMain(argv, cwd = process.cwd(), opts = {}) {
  const p = parseArgs(argv, { values: ["session"], booleans: ["json", "send"] });
  if (p.flags.help) {
    console.log("plevsy-dev status [--send] [--json]\n\n  --send   send what is queued now, in the foreground\n  --json   machine-readable");
    return 0;
  }
  if (p.flags.send) {
    const r = await runSend();
    const said = r.skipped === "local" ? "nothing: local mode sends nothing" : r.skipped;
    if (!p.flags.json) console.log(`send: ${said ?? `${r.sent} accepted, ${r.rejected} rejected, ${r.kept} kept for later`}`);
  }
  const pairing = readPairing();
  const session = typeof p.flags.session === "string" ? p.flags.session : void 0;
  const a = attribute(cwd, session);
  const rows = coverage(a.root);
  const today = readSent().days[localDate()];
  const last = readSent().last;
  const depth = spoolDepth();
  const err = lastError();
  const mode = pairingMode();
  const fp = readFingerprint();
  const pending = pendingSubagents();
  const local = pairing?.local === true;
  if (local) trimLedger(opts.now);
  const all = calls();
  const priced = costReport(await loadCatalog(pairing, { fetch: opts.fetch }), all, opts.now);
  const first = weekStart(opts.now);
  const localCalls = all.filter((c) => c.local && localDate(c.ts) >= first).length;
  const leaving = local ? exportsLeaving() : [];
  const { reasons: drops, info = {}, misses = {} } = readDrops();
  if (p.flags.json) {
    console.log(JSON.stringify({ version: VERSION, paired: !!pairing, local, ...local ? { leavesMachine: leaving.map((l) => l.what) } : {}, endpoint: pairing?.endpoint, edge: !!pairing?.edge, spoolDays: spoolDays(pairing), export: exportLine(pairing), codex: codexLine(pairing, a.root), coverage: rows, attribution: a, today, queue: depth, openSessions: openCursors().length, pendingSubagents: pending, cost: costJson(priced), drops, notSent: info, policyMisses: misses, claudeCode: { lastGood: fp.lastGood, drift: fp.drift, verifiedThrough: VERIFIED_THROUGH }, last, lastError: err }, null, 2));
    return 0;
  }
  console.log(`plevsy-dev ${VERSION}`);
  if (pairing?.local) {
    console.log(`Paired       local: ${leaving.length ? "but something still leaves this machine (below)" : "nothing leaves this machine"}`);
    for (const l of leaving) console.log(`             warning: ${l.what}: ${l.fix}`);
  } else if (pairing) {
    const key2 = pairing.ingestKey ? `key ${mask(pairing.ingestKey)}` : "no key";
    const bits = [`${pairing.edge ? "edge" : "hub"} ${pairing.endpoint}`, key2, `spool horizon ${spoolDays(pairing)} days`];
    console.log(`Paired       ${bits.join(", ")}`);
    if (pairing.edge && pairing.ingestKey) console.log("             a key is stored and no longer needed: plevsy-dev pair --edge <url> again drops it");
    if (mode !== void 0 && mode & 63) console.log(`             warning: ~/.config/plevsy/dev.json is readable by others (mode ${mode.toString(8)}); chmod 600 it`);
  } else {
    console.log("Paired       no: nothing is captured until you run  plevsy-dev pair --edge <url>  (or pair --local, to keep it on this machine)");
  }
  if (a.root) {
    console.log(`Repository   ${a.dev.repo ?? "(no repo in .plevsy.toml: run plevsy-dev init)"}`);
    console.log(`Branch       ${a.dev.branch ?? "(detached)"}  ticket ${a.dev.ticketId ? `${a.dev.ticketId} (${a.ticketSource})` : "(none)"}`);
    console.log(`Team         ${a.team ?? "(none)"}${a.module ? `  module ${a.module}` : ""}${a.release ? `  release ${a.release}` : ""}`);
    if (local) console.log("Developer    none: local mode reads no email");
    else if (pairing?.edge) console.log("Developer    your git user.email goes to the edge, which hashes it; this machine keeps neither");
    else if (pairing) console.log("Developer    none: paired with a hub, which never receives an email. Pair with --edge for a developer id");
  } else {
    console.log("Repository   (not in a git repository)");
  }
  const ex = exportLine(pairing);
  const cx = codexLine(pairing, a.root);
  console.log(`Export       ${ex.line}`);
  for (const w2 of ex.warnings) console.log(`             warning: ${w2}`);
  if (cx) {
    console.log(`Codex        ${cx.line}`);
    for (const w2 of cx.warnings) console.log(`             ${w2}`);
  }
  console.log("\nCoverage");
  printTable(rows);
  const w = claudeWiring(a.root);
  if (w.problem) console.log(`  ${w.problem}`);
  if (fp.drift) console.log(`  ${driftMessage(fp.drift.version)} (npm install -g @plevsy/dev, or update the plevsy plugin); read up to ${knownGood(fp)}`);
  else console.log(`  Claude Code transcripts ${fp.lastGood ? `last read from ${fp.lastGood.version}` : `none read yet; checked through ${VERIFIED_THROUGH}`}`);
  console.log(`
Today (${localDate()})`);
  if (local) {
    const n2 = priced.today.total.calls;
    console.log(`  ${n2} call${n2 === 1 ? "" : "s"} recorded on this machine, none sent: local mode`);
  } else if (today) {
    console.log(`  ${today.calls} call${today.calls === 1 ? "" : "s"} sent  input ${n(today.input)}  output ${n(today.output)}  cache read ${n(today.cacheRead)}  cache write ${n(today.cacheWrite)}  reasoning ${n(today.reasoning)}`);
    console.log(`  ${today.noRequestId ?? 0} with no request id  ${today.markers ?? 0} session-end marker${today.markers === 1 ? "" : "s"} sent  ${today.claims ?? 0} Codex session claim${today.claims === 1 ? "" : "s"} sent  ${today.outcomes ?? 0} git outcome${today.outcomes === 1 ? "" : "s"} sent`);
    if (today.noEmail) console.log(`  ${today.noEmail} sent to the edge with no git email in their repository: no developer id`);
    if (today.refusedNoEmail) console.log(`  ${today.refusedNoEmail} held back: a batch for the edge had a call with no email mapped (kept, retried)`);
  } else {
    console.log("  nothing sent yet");
  }
  printCost(priced, !!cx, local, localCalls);
  if (local) {
    console.log(`
Later        ${TO_AN_EDGE}`);
    const queued = depth.calls + depth.markers + depth.claims + depth.outcomes;
    if (queued > 0) console.log(`Queue        ${queued} item${queued === 1 ? "" : "s"} queued by an earlier pairing, not sent in local mode`);
  } else console.log(`
Queue        ${depth.calls} call${depth.calls === 1 ? "" : "s"} waiting, ${depth.markers} session-end marker${depth.markers === 1 ? "" : "s"}, ${depth.claims} Codex claim${depth.claims === 1 ? "" : "s"} and ${depth.outcomes} git outcome${depth.outcomes === 1 ? "" : "s"} pending${last ? `; last send ${last.at}: ${last.accepted} accepted, ${last.rejected} rejected, ${last.unsent} kept${last.error ? ` (${last.error})` : ""}` : ""}`);
  console.log(depth.bytes > 0 ? `Spool        ${bytesText(depth.bytes)} on disk${depth.oldest ? `, oldest waiting since ${depth.oldest}` : ""}; dropped past ${bytesText(SPOOL_MAX_BYTES)} or ${spoolDays(pairing)} days` : "Spool        empty");
  if (pending > 0) console.log(`Subagents    ${pending} waiting for their transcript: read again at their session's next Stop, dropped at its end if still missing`);
  const reasons = Object.entries(drops);
  if (reasons.length === 0) console.log("Dropped      none");
  for (const [i, [reason, d]] of reasons.entries()) {
    const where = [d.last.session && `session ${d.last.session}`, d.last.agent && `subagent ${d.last.agent}`, d.last.path].filter(Boolean).join(", ");
    console.log(`${i === 0 ? "Dropped     " : "            "} ${d.count}: ${reason}; last ${d.last.at}${where ? `, ${where}` : ""}`);
  }
  for (const [i, [reason, d]] of Object.entries(info).entries()) {
    console.log(`${i === 0 ? "Not sent    " : "            "} ${d.count}: ${reason}; last ${d.last.at}${d.last.session ? `, session ${d.last.session}` : ""}`);
  }
  for (const [i, [reason, d]] of Object.entries(misses).entries()) {
    console.log(`${i === 0 ? "Not answered" : "            "} ${d.count}: ${reason}; last ${d.last.at}`);
  }
  console.log(`Last error   ${err ?? "none"}`);
  return 0;
}
function printCost(r, codex, local, localCalls) {
  const c = r.catalog.catalog;
  if (!c) {
    console.log(`
Cost         not shown: no catalog (${r.catalog.note})`);
    return;
  }
  const from = r.catalog.source === "edge" ? "from your edge" : `bundled with plevsy-dev${r.catalog.note ? ` (${r.catalog.note})` : ""}`;
  console.log(`
Cost         at list price, catalog ${c.version} ${from}, published ${c.publishedAt.slice(0, 10)}`);
  if (local) console.log("             what this machine read, kept here only: local mode");
  else {
    console.log("             the hub's joined figure is the one of record; this is what this machine read and sent");
    if (localCalls) console.log(`             ${localCalls} of the last 7 days' calls were recorded in local mode, and were never sent`);
  }
  const m = (l) => l ? lineMoney(l, c.currency) : "-";
  const calls2 = (n2) => `${n2} call${n2 === 1 ? "" : "s"}`;
  console.log(`             today ${m(r.today.total)} (${lineCalls(r.today.total)}), last 7 days ${m(r.week.total)} (${lineCalls(r.week.total)})`);
  for (const [title, week, today] of [
    ["by ticket", r.week.byTicket, r.today.byTicket],
    ["by repository", r.week.byRepo, r.today.byRepo],
    ["by tool", r.week.byTool, r.today.byTool]
  ]) {
    if (week.size === 0) continue;
    const rows = [...week].sort(([, a], [, b]) => b.cost.compare(a.cost) || b.calls - a.calls);
    const shown = rows.slice(0, MAX_ROWS);
    const col = Math.max(title.length, ...shown.map(([k]) => k.length + 2));
    const todayWidth = Math.max("today".length, ...shown.map(([k]) => m(today.get(k)).length));
    console.log(`  ${title.padEnd(col)}  ${"today".padEnd(todayWidth)}  last 7 days`);
    for (const [k, l] of shown) console.log(`    ${k.padEnd(col - 2)}  ${m(today.get(k)).padEnd(todayWidth)}  ${m(l)}`);
    if (rows.length > shown.length) console.log(`    and ${rows.length - shown.length} more (plevsy-dev status --json lists them all)`);
  }
  const elsewhere = local ? "in local mode it is never sent, so nothing prices it" : "the hub prices it from its own catalog";
  for (const [model, n2] of r.unpriced) {
    console.log(`  unpriced     ${model}: ${calls2(n2)} ${unpricedWhy(c, r.unpricedKnown.has(model))}, left out of this figure; ${elsewhere}`);
  }
  if (r.flagged > 0) {
    console.log(`  understated  ${calls2(r.flagged)} over a threshold the catalog flags as unverified: priced at the model's base rate, so the cost may be understated`);
  }
  if (codex) console.log(local ? "  Codex        not captured in local mode: its usage exists only in its export to an edge" : "  Codex        Codex usage goes straight to the edge; its cost is on the hub");
}
function codexLine(pairing, root) {
  if (!existsSync(codexHome()) && !(root && existsSync(`${root}/.codex`))) return void 0;
  const st = codexExportState(readText(codexConfigPath()));
  const warnings = [];
  if (st.foreign) warnings.push(`warning: ~/.codex/config.toml configures telemetry outside plevsy-dev's block (line ${st.foreign.line})`);
  if (pairing?.local) {
    if (st.configured) warnings.push(`warning: its export still goes to ${st.endpoint ?? "an edge"}: plevsy-dev init --user removes it`);
    return { line: "not captured in local mode: Codex reports only through its export to an edge", warnings };
  }
  if (root && !codexTrusts(root)) warnings.push("Codex runs this repository's hooks once you trust the folder and its hooks, in Codex");
  if (!st.configured) return { line: `export not configured${pairing?.edge ? ": plevsy-dev init --user points it at your edge" : ""}`, warnings };
  if (pairing?.edge && st.endpoint !== codexEndpoint(pairing.endpoint)) {
    warnings.push(`warning: the export goes to ${st.endpoint}, and you are paired with ${pairing.endpoint}: run plevsy-dev init --user again`);
    return { line: `export configured, to ${st.endpoint}: not your edge`, warnings };
  }
  return { line: `export configured, to ${st.endpoint}; covers every repository on this machine`, warnings };
}
function exportLine(pairing) {
  const st = exportState(safeSettings(userSettingsPath()));
  const warnings = [];
  if (st.content.length) warnings.push(`${st.content.join(", ")} set in ~/.claude/settings.json: Claude Code exports content, which the edge drops`);
  const shellContent = Object.keys(process.env).filter((k) => /^OTEL_LOG_/.test(k) && !["", "0", "false"].includes(String(process.env[k]).toLowerCase()));
  if (shellContent.length) warnings.push(`${shellContent.sort().join(", ")} set in this shell: a Claude Code started from it exports content`);
  const shellEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (shellEndpoint && st.endpoint && shellEndpoint !== st.endpoint) warnings.push(`OTEL_EXPORTER_OTLP_ENDPOINT in this shell is ${shellEndpoint}, not ${st.endpoint}`);
  if (pairing?.local) {
    if (!st.configured) return { line: "not configured: local mode sends nothing", warnings };
    warnings.push(`it still sends from this machine: ${st.ours ? "plevsy-dev init --user removes it" : "plevsy-dev did not write it: remove it from ~/.claude/settings.json"}`);
    return { line: `configured, to ${st.endpoint}`, warnings };
  }
  if (!st.configured) return { line: `not configured${pairing?.edge ? ": plevsy-dev init --user points it at your edge" : ""}`, warnings };
  if (pairing?.edge && st.endpoint !== pairing.endpoint) {
    warnings.push(`the export goes to ${st.endpoint}, and you are paired with ${pairing.endpoint}: run plevsy-dev init --user again`);
    return { line: `configured, to ${st.endpoint}: not your edge`, warnings };
  }
  if (!pairing?.edge) warnings.push(`the export goes to ${st.endpoint}, and you are not paired with an edge`);
  return { line: `configured, to ${st.endpoint}${st.ours ? "" : " (not written by plevsy-dev)"}; covers every repository on this machine`, warnings };
}
function bytesText(n2) {
  if (n2 < 1024) return `${n2} B`;
  const units = ["KB", "MB", "GB"];
  let v = n2 / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(v >= 10 ? 1 : 2)} ${units[u]}`;
}
var n, MAX_ROWS;
var init_status = __esm({
  "src/cmd/status.ts"() {
    init_agents();
    init_contract();
    init_fingerprint();
    init_attribution();
    init_args();
    init_cursor();
    init_drops();
    init_errors();
    init_fsutil();
    init_codex();
    init_otel();
    init_fsutil();
    init_pairing();
    init_agents();
    init_send();
    init_sent();
    init_spool();
    init_version();
    init_source();
    init_cost();
    init_ledger();
    init_local();
    n = (x) => x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `${Math.round(x / 1e3)}k` : String(x);
    MAX_ROWS = 10;
  }
});

// src/diff.ts
function unifiedDiff(name, before, after) {
  if (before === after) return "";
  const a = lines(before);
  const b = lines(after);
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  const start = Math.max(0, p - CONTEXT);
  const endA = Math.min(a.length, a.length - q + CONTEXT);
  const endB = b.length - (a.length - endA);
  const range = (from, to) => `${to - from === 0 ? from : from + 1},${to - from}`;
  const out = [`--- a/${name}`, `+++ b/${name}`, `@@ -${range(start, endA)} +${range(start, endB)} @@`];
  for (let i = start; i < p; i++) out.push(` ${a[i]}`);
  for (let i = p; i < a.length - q; i++) out.push(`-${a[i]}`);
  for (let i = p; i < b.length - q; i++) out.push(`+${b[i]}`);
  for (let i = a.length - q; i < endA; i++) out.push(` ${a[i]}`);
  return out.join("\n") + "\n";
}
function lines(text) {
  if (text === "") return [];
  return (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
}
var CONTEXT;
var init_diff = __esm({
  "src/diff.ts"() {
    CONTEXT = 3;
  }
});

// src/cmd/advise.ts
var advise_exports = {};
__export(advise_exports, {
  EXIT_BEHIND: () => EXIT_BEHIND,
  EXIT_CANNOT_TELL: () => EXIT_CANNOT_TELL,
  adviseMain: () => adviseMain
});
async function adviseMain(argv, cwd = process.cwd(), opts = {}) {
  const p = parseArgs(argv, { booleans: ["write", "check"] });
  if (p.flags.help) {
    console.log(HELP4);
    return 0;
  }
  if (p.flags.write && p.flags.check) throw new UsageError("--write and --check: one or the other");
  const root = findRoot(cwd);
  if (!root) throw new UsageError("not in a git repository: run advise at the root of a repository init wired");
  const targets = ["CLAUDE.md", "AGENTS.md"].filter((f) => hasBlock(join(root, f)));
  if (targets.length === 0) {
    console.log("advise: no CLAUDE.md or AGENTS.md here carries the plevsy block: run plevsy-dev init first");
    return EXIT_CANNOT_TELL;
  }
  const team = readProjectConfig(root).team;
  const answers = await fetchAll(readPairing(), team, opts);
  const missing = TASK_KINDS.filter((k) => answers[k].status === "unavailable");
  if (missing.length > 0) {
    console.log(`advise: cannot tell, nothing written: the policy is unavailable for ${missing.join(", ")}`);
    for (const k of missing) console.log(`  ${advice(k, answers[k])}`);
    return EXIT_CANNOT_TELL;
  }
  const body = renderPolicy(team, answers);
  let behind = 0;
  for (const f of targets) {
    const path = join(root, f);
    const text = readText(path) ?? "";
    if (sameTable(readPolicyBlock(text), body)) continue;
    behind++;
    const next = withPolicyBlock(text, body);
    if (p.flags.write) {
      writeAtomic(path, next);
      console.log(`${f}: Model policy table updated`);
    } else {
      console.log(unifiedDiff(f, text, next).trimEnd());
    }
  }
  if (behind === 0) {
    console.log("no change");
    return 0;
  }
  if (p.flags.check) {
    console.log(`advise --check: ${behind} Model policy table${behind === 1 ? " is" : "s are"} behind the policy: plevsy-dev advise --write updates ${behind === 1 ? "it" : "them"}`);
    return EXIT_BEHIND;
  }
  return 0;
}
var HELP4, EXIT_BEHIND, EXIT_CANNOT_TELL;
var init_advise = __esm({
  "src/cmd/advise.ts"() {
    init_args();
    init_diff();
    init_fsutil();
    init_markers();
    init_pairing();
    init_policy();
    init_policyblock();
    init_project();
    HELP4 = `plevsy-dev advise [--write | --check]    (in a repository init wired)

The Model policy table in CLAUDE.md / AGENTS.md, from your team's policy as your edge answers it:
per task kind, the model the hub's recommendations pass found cheaper at no worse outcome, the one the team
adopted, the one it uses where nothing cheaper was tried, or why none.
Per task kind, not per role: the evidence records no roles.

  (default)  print a unified diff of the change, or "no change"; writes nothing
  --write    apply it, between the table's markers only
  --check    exit 1 when a table is behind the policy, 0 when it is not

Exits 2, writing nothing, when the edge does not answer for every kind.`;
    EXIT_BEHIND = 1;
    EXIT_CANNOT_TELL = 2;
  }
});

// src/mcp.ts
function isRequest(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return false;
  const r = m;
  if (r.jsonrpc !== "2.0" || typeof r.method !== "string") return false;
  if ("id" in r && r.id !== null && typeof r.id !== "string" && typeof r.id !== "number") return false;
  return r.params === void 0 || typeof r.params === "object" && r.params !== null && !Array.isArray(r.params);
}
var PROTOCOL_VERSIONS, PARSE_ERROR, INVALID_REQUEST, METHOD_NOT_FOUND, INVALID_PARAMS, McpServer, result, error;
var init_mcp = __esm({
  "src/mcp.ts"() {
    init_version();
    PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
    PARSE_ERROR = -32700;
    INVALID_REQUEST = -32600;
    METHOD_NOT_FOUND = -32601;
    INVALID_PARAMS = -32602;
    McpServer = class {
      constructor(tools, info = { name: "plevsy", version: VERSION }) {
        this.tools = tools;
        this.info = info;
      }
      tools;
      info;
      version = PROTOCOL_VERSIONS[0];
      /** The answer to one parsed message, or undefined for a notification. */
      async handle(msg) {
        if (!isRequest(msg)) {
          const id2 = msg && typeof msg === "object" ? msg.id : void 0;
          return error(typeof id2 === "string" || typeof id2 === "number" ? id2 : null, INVALID_REQUEST, "not a JSON-RPC 2.0 request");
        }
        if (msg.id === void 0) return void 0;
        const id = msg.id;
        switch (msg.method) {
          case "initialize": {
            const asked = msg.params?.protocolVersion;
            this.version = PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0];
            return result(id, {
              protocolVersion: this.version,
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: this.info.name, version: this.info.version },
              ...this.info.instructions ? { instructions: this.info.instructions } : {}
            });
          }
          case "ping":
            return result(id, {});
          case "tools/list":
            return result(id, { tools: this.tools.map(({ name, title, description, inputSchema }) => ({ name, ...title ? { title } : {}, description, inputSchema })) });
          case "tools/call": {
            const name = msg.params?.name;
            const tool = this.tools.find((t) => t.name === name);
            if (!tool) return error(id, INVALID_PARAMS, `no tool ${JSON.stringify(name)}`);
            const args = msg.params?.arguments ?? {};
            if (typeof args !== "object" || args === null || Array.isArray(args)) return error(id, INVALID_PARAMS, "arguments must be an object");
            const r = await tool.call(args);
            if (r.isError) return result(id, { content: [{ type: "text", text: r.error }], isError: true });
            const structured = this.version >= "2025-06-18" && r.value && typeof r.value === "object" && !Array.isArray(r.value) ? { structuredContent: r.value } : {};
            return result(id, { content: [{ type: "text", text: JSON.stringify(r.value) }], ...structured, isError: false });
          }
          default:
            return error(id, METHOD_NOT_FOUND, `no method ${msg.method}`);
        }
      }
      /** The answer to one line of input, as a line, or undefined when there is none to give. */
      async line(text) {
        if (text.trim() === "") return void 0;
        let msg;
        try {
          msg = JSON.parse(text);
        } catch {
          return JSON.stringify(error(null, PARSE_ERROR, "not JSON"));
        }
        if (Array.isArray(msg)) {
          if (msg.length === 0) return JSON.stringify(error(null, INVALID_REQUEST, "an empty batch"));
          const answers = (await Promise.all(msg.map((m) => this.handle(m)))).filter((a2) => a2 !== void 0);
          return answers.length ? JSON.stringify(answers) : void 0;
        }
        const a = await this.handle(msg);
        return a === void 0 ? void 0 : JSON.stringify(a);
      }
      /** Serves until the input ends and every answer is written. */
      serve(input, output) {
        return new Promise((resolve3, reject) => {
          let buffered = "";
          const pending = /* @__PURE__ */ new Set();
          const take = (text) => {
            const p = this.line(text).then((a) => {
              if (a !== void 0) output.write(a + "\n");
            });
            pending.add(p);
            void p.finally(() => pending.delete(p));
          };
          input.setEncoding("utf8");
          input.on("data", (chunk) => {
            buffered += chunk;
            let nl;
            while ((nl = buffered.indexOf("\n")) !== -1) {
              take(buffered.slice(0, nl));
              buffered = buffered.slice(nl + 1);
            }
          });
          input.on("error", reject);
          input.on("end", () => {
            if (buffered) take(buffered);
            Promise.all(pending).then(() => resolve3(), reject);
          });
        });
      }
    };
    result = (id, value) => ({ jsonrpc: "2.0", id, result: value });
    error = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
  }
});

// src/cmd/mcp.ts
var mcp_exports = {};
__export(mcp_exports, {
  TOOL_DESCRIPTION: () => TOOL_DESCRIPTION,
  answerFor: () => answerFor,
  mcpMain: () => mcpMain,
  modelPolicyTool: () => modelPolicyTool,
  projectDir: () => projectDir,
  teamAt: () => teamAt
});
function teamAt(cwd) {
  const root = findRoot(cwd);
  if (!root) return void 0;
  try {
    return overrideFor(void 0, root)?.team ?? readProjectConfig(root).team;
  } catch {
    return void 0;
  }
}
function answerFor(kind, r) {
  const out = { task_kind: kind, ...r, advice: advice(kind, r) };
  if (r.status !== "unavailable" && "current" in r) {
    const keep = modelOf(r);
    if (!keep || keep.model !== r.current?.model) delete out.current;
  }
  return out;
}
function modelPolicyTool(cwd, opts = {}) {
  return {
    name: "model_policy",
    title: "Plevsy model policy",
    description: TOOL_DESCRIPTION,
    inputSchema: {
      type: "object",
      properties: { task_kind: { type: "string", enum: [...TASK_KINDS], description: "The ticket's task kind, from its issue type." } },
      additionalProperties: false
    },
    async call(args) {
      const extra = Object.keys(args).filter((k) => k !== "task_kind");
      if (extra.length) return { isError: true, error: `model_policy takes task_kind only, not ${extra.join(", ")}` };
      const kind = args.task_kind;
      if (kind !== void 0 && !TASK_KINDS.includes(kind)) {
        return { isError: true, error: `task_kind must be one of ${TASK_KINDS.join(", ")}` };
      }
      const pairing = readPairing();
      const team = teamAt(cwd);
      if (kind !== void 0) return { value: answer(kind, await fetchPolicy(pairing, team, kind, opts)) };
      const all = await fetchAll(pairing, team, opts);
      return { value: { answers: TASK_KINDS.map((k) => answer(k, all[k])) } };
    }
  };
}
function projectDir(p, cwd) {
  const flagged = p.flags.project;
  if (typeof flagged === "string" && flagged && !flagged.includes("${")) return flagged;
  return process.env.CLAUDE_PROJECT_DIR || cwd;
}
async function mcpMain(argv, cwd = process.cwd(), io = {}) {
  const p = parseArgs(argv, { values: ["project"] });
  if (p.flags.help) {
    console.log(HELP5);
    return 0;
  }
  const server = new McpServer([modelPolicyTool(projectDir(p, cwd), { fetch: io.fetch })], { name: "plevsy", version: VERSION });
  await server.serve(io.input ?? process.stdin, io.output ?? process.stdout);
  return 0;
}
var HELP5, TOOL_DESCRIPTION, answer;
var init_mcp2 = __esm({
  "src/cmd/mcp.ts"() {
    init_args();
    init_context();
    init_mcp();
    init_pairing();
    init_policy();
    init_project();
    init_version();
    HELP5 = `plevsy-dev mcp [--project <dir>]    (started by a coding tool, not by hand)

An MCP server on stdio with one tool, model_policy({task_kind?}): the model the
team's Plevsy policy recommends for a kind of ticket, asked of your edge.
plevsy-dev init --mcp registers it for Claude Code (.mcp.json) and Cursor (.cursor/mcp.json).`;
    TOOL_DESCRIPTION = `Which model this team's Plevsy policy recommends for a kind of ticket, from the hub's tracked outcomes. Call it before spawning a subagent for a ticket, with the ticket's task kind, and pass the model it names. It names a model to use when status is "recommended" (model) or "adopted" (current.model: the team took up an earlier recommendation). On "no_recommendation" with reason "no_alternative", current.model is what the team uses and nothing cheaper was tried: it may be your default. Any other "no_recommendation" leaves the choice to you; "unavailable" means use the Model policy table in AGENTS.md or CLAUDE.md. Without task_kind it answers all five kinds.`;
    answer = answerFor;
  }
});

// src/cmd/context.ts
var context_exports = {};
__export(context_exports, {
  contextMain: () => contextMain
});
async function contextMain(argv, cwd = process.cwd()) {
  const p = parseArgs(argv, { values: ["ticket", "team", "session"], booleans: ["clear"] });
  if (p.flags.help) {
    console.log(HELP6);
    return 0;
  }
  const session = flag(p, "session");
  if (session !== void 0 && !SAFE_ID.test(session)) throw new UsageError("--session is not a session id");
  const root = findRoot(cwd);
  const ticket = flag(p, "ticket");
  const team = flag(p, "team");
  for (const [k, v] of [["ticket", ticket], ["team", team]]) if (v !== void 0 && (v.trim() === "" || v.length > 256)) throw new UsageError(`--${k} must be 1 to 256 characters`);
  if (!session && !root && (ticket || team || p.flags.clear)) throw new UsageError("not in a git repository: pass --session <id> to set it for one session");
  const scope = session ? { session } : { root };
  if (p.flags.clear) {
    clearOverride(scope);
    console.log(`override cleared for ${session ? `session ${session}` : "this repository"}`);
  } else if (ticket || team) {
    const prev = overrideFor(session, session ? void 0 : root);
    setOverride(scope, { ...prev?.ticket ? { ticket: prev.ticket } : {}, ...prev?.team ? { team: prev.team } : {}, ...ticket ? { ticket } : {}, ...team ? { team } : {} });
    console.log(`override set for ${session ? `session ${session}` : "this repository"}: ${[ticket && `ticket ${ticket}`, team && `team ${team}`].filter(Boolean).join(", ")}`);
  }
  const a = attribute(cwd, session, readPairing());
  const cfg = root ? readProjectConfig(root) : {};
  const branch = root ? readBranch(root) : void 0;
  console.log(`ticket   ${a.dev.ticketId ?? "(none)"}${a.ticketSource ? `  from ${a.ticketSource}` : ""}`);
  console.log(`         derived from the branch: ${ticketFor(branch, cfg.ticket_pattern) ?? "(none)"} (branch ${branch ?? "detached"}, pattern ${cfg.ticket_pattern ?? "default Jira key"})`);
  console.log(`team     ${a.team ?? "(none)"}${cfg.team && a.team !== cfg.team ? `  (override; .plevsy.toml says ${cfg.team})` : ""}`);
  console.log(`module   ${a.module ?? "(none)"}`);
  console.log(`repo     ${a.dev.repo ?? "(none)"}`);
  return 0;
}
var HELP6;
var init_context2 = __esm({
  "src/cmd/context.ts"() {
    init_attribution();
    init_args();
    init_context();
    init_cursor();
    init_pairing();
    init_project();
    HELP6 = `plevsy-dev context [--ticket <id>] [--team <name>] [--session <id>] [--clear]

  (no options)     show what calls are attributed to now, and where each value comes from
  --ticket, --team set an override: for --session <id> only, or for this repository
  --clear          remove the override (of --session <id>, or of this repository)`;
  }
});

// src/cli.ts
init_args();
init_version();
var HELP7 = `plevsy-dev ${VERSION}: report your AI coding tools' usage to Plevsy. Never the prompt.

  plevsy-dev pair --edge <url>     once per machine: where to send (--local: nowhere, priced here)
  plevsy-dev init [--user] [--mcp] in a repository: wire the hooks, write .plevsy.toml
  plevsy-dev status                what is wired, what was sent today, what went wrong
  plevsy-dev context [--ticket T] [--team T] [--session ID] [--clear]
  plevsy-dev uninstall [--user]    remove everything init wrote
  plevsy-dev advise [--write|--check]  the Model policy table in CLAUDE.md / AGENTS.md, from your edge

  plevsy-dev hook [--tool codex]   internal: what the Claude Code and Codex hooks run
  plevsy-dev send                  internal: send what the hook queued
  plevsy-dev mcp                   internal: the MCP server init --mcp registers (model_policy)

Run a command with --help for its options.`;
async function main(argv) {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case "hook": {
      const { hookMain: hookMain2 } = await Promise.resolve().then(() => (init_hook2(), hook_exports));
      return hookMain2(rest);
    }
    case "send": {
      const { sendMain: sendMain2 } = await Promise.resolve().then(() => (init_send2(), send_exports));
      return sendMain2(rest);
    }
    case "pair":
      return (await Promise.resolve().then(() => (init_pair(), pair_exports))).pairMain(rest);
    case "init":
      return (await Promise.resolve().then(() => (init_init(), init_exports))).initMain(rest);
    case "uninstall":
      return (await Promise.resolve().then(() => (init_uninstall(), uninstall_exports))).uninstallMain(rest);
    case "status":
      return (await Promise.resolve().then(() => (init_status(), status_exports))).statusMain(rest);
    case "advise":
      return (await Promise.resolve().then(() => (init_advise(), advise_exports))).adviseMain(rest);
    case "mcp":
      return (await Promise.resolve().then(() => (init_mcp2(), mcp_exports))).mcpMain(rest);
    case "context":
      return (await Promise.resolve().then(() => (init_context2(), context_exports))).contextMain(rest);
    case "--version":
    case "version":
      console.log(VERSION);
      return 0;
    case void 0:
    case "--help":
    case "help":
      console.log(HELP7);
      return 0;
    default:
      console.error(`plevsy-dev: unknown command "${cmd}"

${HELP7}`);
      return 2;
  }
}
main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    if (err instanceof UsageError) {
      console.error(`plevsy-dev: ${err.message}`);
      process.exitCode = 2;
    } else {
      console.error(`plevsy-dev: ${err?.message ?? String(err)}`);
      process.exitCode = 1;
    }
  }
);
