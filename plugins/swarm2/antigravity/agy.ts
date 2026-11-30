// The Antigravity side of the local-edit guard: reads Antigravity's hook stdin (camelCase toolCall/workspacePaths), finds the
// checkouts a call would write and answers {"decision":"allow"|"deny"}. Path and shell parsing are hooks/guard.ts, shared with
// the Claude Code hook; scripts/build-antigravity-plugin.ts bundles this file into dependency-free Node ESM under scripts/.
//
// Unknown policy stays unknown: the raw /me/control project entries are checked here, before projectMeta() normalizes them
// (which would turn a missing or malformed plan_only into false). An entry whose plan_only is not a literal boolean or whose
// role is not a known role leaves the project's policy unknown, and a marked checkout with unknown policy refuses the override.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { aliasCandidates, BLOCK_MESSAGE, bashWriteTargets, envAllowsLocal, isInside, normalizePath, normalizeRepos, parseRemotes, planOnlyRefuses, projectMeta } from "../hooks/guard";

export const WRITE_TOOLS = ["write_file", "edit_file", "write_to_file", "replace_file_content", "multi_replace_file_content"];
export const SHELL_TOOL = "run_command";
export const PRODUCTION_URL = "https://swarm2-mcp.netconnect.ro";
/** Roles the control feed names; anything else leaves a project's policy unknown. `member` is the older spelling. */
export const KNOWN_ROLES = ["owner", "maintainer", "developer", "viewer", "member"];
/** How long a fetched feed counts for one conversation; older, it is fetched again (and an unreachable feed fails closed). */
export const FEED_TTL_MS = 2 * 60_000;
const FETCH_TIMEOUT_MS = 3_000;
const GIT_TIMEOUT_MS = 3_000;

export type Decision = { decision: "allow" } | { decision: "deny"; reason: string };
export const ALLOW: Decision = { decision: "allow" };
export const DENY: Decision = { decision: "deny", reason: BLOCK_MESSAGE };

export type Policy = { role: string; plan_only: boolean };
/** A raw feed project's policy, or "unknown" unless plan_only is a literal boolean and role a known role. */
export function rawPolicy(entry: unknown): Policy | "unknown" {
  if (entry === null || typeof entry !== "object") return "unknown";
  const o = entry as Record<string, unknown>;
  if (typeof o.plan_only !== "boolean" || typeof o.role !== "string" || !KNOWN_ROLES.includes(o.role)) return "unknown";
  // validated: the canonical normalization can no longer turn an unknown into false
  const meta = Object.values(projectMeta([o]))[0];
  return meta ? { role: o.role, plan_only: meta.plan_only } : "unknown";
}

/** null: no token (nothing fetched); "error": fetch failed; else the raw `projects` array. */
export type Feed = null | "error" | unknown[];

/** What the guard decides for one checkout root: marked (.swarm2/project.yaml), its remotes, the feed and the override. */
export function verdict(args: { marked: boolean; remotes: string[] | null; feed: Feed; on: boolean }): Decision {
  const { marked, feed, on } = args;
  const remotes = (args.remotes ?? []).map(r => r.toLowerCase());
  const projects = Array.isArray(feed) ? feed : [];
  const matched = projects.filter(p => {
    const repo = p && typeof p === "object" ? normalizeRepos([(p as Record<string, unknown>).repo])[0] : undefined;
    return repo !== undefined && remotes.includes(repo);
  });
  if (!marked && !matched.length) return ALLOW;
  if (!on) return DENY;
  if (matched.length) {
    const policies = matched.map(rawPolicy);
    if (policies.some(p => p === "unknown")) return DENY;
    return (policies as Policy[]).some(p => planOnlyRefuses(p)) ? DENY : ALLOW;
  }
  // marked, no remote matches a feed project (a fork, a rename, git failed, no feed): plan_only must be ruled out by a
  // fresh feed whose every project has a known policy and none refuses this viewer
  if (!Array.isArray(feed)) return DENY;
  const all = projects.map(rawPolicy);
  if (args.remotes === null || all.some(p => p === "unknown" || planOnlyRefuses(p))) return DENY;
  return ALLOW;
}

// ---------------------------------------------------------------------------------------------------------------------
// Input

export type HookInput = { tool: string | null; args: Record<string, unknown>; workspaces: string[]; session: string | null };

export function parseInput(stdin: string): HookInput {
  const none: HookInput = { tool: null, args: {}, workspaces: [], session: null };
  let v: unknown;
  try { v = JSON.parse(stdin); } catch { return none; }
  if (v === null || typeof v !== "object" || Array.isArray(v)) return none;
  const o = v as Record<string, unknown>;
  const workspaces = Array.isArray(o.workspacePaths) ? o.workspacePaths.filter((p): p is string => typeof p === "string" && isAbsolute(p)) : [];
  const session = typeof o.conversationId === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(o.conversationId) ? o.conversationId : null;
  const call = o.toolCall && typeof o.toolCall === "object" ? (o.toolCall as Record<string, unknown>) : null;
  const tool = call && typeof call.name === "string" ? call.name : null;
  let args: unknown = call?.args;
  if (typeof args === "string") { try { args = JSON.parse(args); } catch { args = {}; } }
  return { tool, args: args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {}, workspaces, session };
}

const under = (base: string, p: string) => (isAbsolute(p) ? normalizePath(p) : normalizePath(`${base}/${p}`));

/** Every absolute path a call would write. A write without a path writes the workspace; a relative path or Cwd is placed in
 * every workspace; a command without Cwd runs in every workspace (or, with none, where only absolute targets can be placed). */
export function writeTargets(input: HookInput, home: string | null): string[] {
  const { tool, args, workspaces } = input;
  if (tool && WRITE_TOOLS.includes(tool)) {
    const path = typeof args.TargetFile === "string" && args.TargetFile ? args.TargetFile : typeof args.Path === "string" && args.Path ? args.Path : null;
    if (path === null) return workspaces.map(normalizePath);
    if (path === "~" || path.startsWith("~/")) return home ? [normalizePath(home + path.slice(1))] : [];
    return isAbsolute(path) ? [normalizePath(path)] : workspaces.map(w => under(w, path));
  }
  if (tool === SHELL_TOOL) {
    if (typeof args.CommandLine !== "string") return [];
    const cwd = typeof args.Cwd === "string" && args.Cwd ? args.Cwd : null;
    const cwds = cwd === null ? workspaces.map(normalizePath) : isAbsolute(cwd) ? [normalizePath(cwd)] : workspaces.map(w => under(w, cwd));
    // with no place to run in, "/" stands for an unknown directory: relative targets land outside every checkout
    return [...new Set((cwds.length ? cwds : ["/"]).flatMap(c => bashWriteTargets(args.CommandLine as string, { cwd: c, home })))];
  }
  return [];
}

// ---------------------------------------------------------------------------------------------------------------------
// File system and git

/** The real path of `p`: symlinks resolved, a new file through its nearest existing ancestor, a dangling link through its target. */
export function realTarget(p: string, depth = 0): string {
  try { return realpathSync(p); } catch { /* missing, or a dangling link */ }
  if (depth < 40) {
    try {
      if (lstatSync(p).isSymbolicLink()) return realTarget(resolve(dirname(p), readlinkSync(p)), depth + 1);
    } catch { /* not there at all */ }
  }
  const parent = dirname(p);
  if (parent === p) return p;
  const base = p.slice(parent.length).replace(/^\//, "");
  return normalizePath(`${realTarget(parent, depth + 1)}/${base}`);
}

/** The innermost checkout (a directory with .git) holding `p`, or null. */
export function checkoutRoot(p: string): string | null {
  for (let d = p; ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return d;
    if (dirname(d) === d) return null;
  }
}

/** Lower-cased owner/repo of every remote; an ssh alias counts by its path alone (fail closed). null when git fails. */
export function remotesOf(root: string): string[] | null {
  const r = spawnSync("git", ["-C", root, "remote", "-v"], { encoding: "utf8", timeout: GIT_TIMEOUT_MS });
  if (r.status !== 0 || typeof r.stdout !== "string") return null;
  return [...new Set([...parseRemotes(r.stdout), ...aliasCandidates(r.stdout).map(c => c.path)].map(x => x.toLowerCase()))];
}

// ---------------------------------------------------------------------------------------------------------------------
// Settings, token and feed

export type Env = Record<string, string | undefined>;

/** The plugin data dir: $PLUGIN_DATA, else ~/.gemini/antigravity/plugin_data/swarm2. Outside every repository. */
export function dataDir(env: Env): string {
  return env.PLUGIN_DATA || join(env.HOME || homedir(), ".gemini/antigravity/plugin_data/swarm2");
}

/** SWARM2_STATUS_TOKEN, else the first line of <data>/status-token; null when neither is set. */
export function statusToken(env: Env): string | null {
  const fromEnv = (env.SWARM2_STATUS_TOKEN ?? "").trim();
  if (fromEnv) return fromEnv;
  try { return readFileSync(join(dataDir(env), "status-token"), "utf8").split("\n")[0]!.trim() || null; } catch { return null; }
}

/** Swarm2's URL. Tests may point at a loopback server through SWARM2_AGY_TEST_BASE_URL; any other host is ignored. */
export function baseUrl(env: Env): string {
  const t = env.SWARM2_AGY_TEST_BASE_URL;
  if (t) {
    try {
      const u = new URL(t);
      if (u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) return u.origin;
    } catch { /* not a URL */ }
  }
  return PRODUCTION_URL;
}

export async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(timer); }
}

function cachePath(env: Env, session: string | null, url: string): string {
  // the token never names or enters the cache; the URL and session isolate it
  return join(dataDir(env), "cache", `feed-${createHash("sha256").update(`${url}\n${session ?? "-"}`).digest("hex").slice(0, 32)}.json`);
}

/** The control feed's raw projects for this session: a fresh cache, else one short-timeout fetch (cached on success). */
export async function loadFeed(env: Env, session: string | null, now = Date.now()): Promise<Feed> {
  const token = statusToken(env);
  if (!token) return null;
  const url = baseUrl(env);
  const file = cachePath(env, session, url);
  try {
    const c = JSON.parse(readFileSync(file, "utf8"));
    if (typeof c.at === "number" && now - c.at >= 0 && now - c.at < FEED_TTL_MS && Array.isArray(c.projects)) return c.projects;
  } catch { /* no usable cache */ }
  let projects: unknown;
  try {
    const res = await fetchWithTimeout(`${url}/me/control`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } }, FETCH_TIMEOUT_MS);
    if (!res.ok) return "error";
    projects = ((await res.json()) as { projects?: unknown })?.projects;
  } catch { return "error"; }
  if (!Array.isArray(projects)) return "error";
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ at: now, projects }), { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
  } catch { /* uncached: fetched again next time */ }
  return projects;
}

// ---------------------------------------------------------------------------------------------------------------------
// Hooks

/** Called once a target in a marked checkout was seen, so a watchdog answer can fail closed. */
export type Seen = { marked: boolean };

export async function decide(input: HookInput, env: Env, seen: Seen = { marked: false }): Promise<Decision> {
  if (!input.tool || (!WRITE_TOOLS.includes(input.tool) && input.tool !== SHELL_TOOL)) return ALLOW;
  const home = env.HOME || null;
  const on = envAllowsLocal(env.SWARM2_LOCAL_EDITS);
  const roots = new Map<string, Decision>();
  let feed: Feed | undefined;
  for (const t of writeTargets(input, home)) {
    if (t === "/dev" || t.startsWith("/dev/")) continue;
    const real = realTarget(t);
    const root = checkoutRoot(real);
    if (!root || !isInside(real, root)) continue;
    if (!roots.has(root)) {
      const marked = existsSync(join(root, ".swarm2/project.yaml"));
      if (marked) seen.marked = true;
      if (feed === undefined) feed = await loadFeed(env, input.session);
      roots.set(root, verdict({ marked, remotes: remotesOf(root), feed, on }));
    }
    if (roots.get(root)!.decision === "deny") return DENY;
  }
  return ALLOW;
}

/** "off" only when the override is on and lifts the guard in every workspace checkout. */
export async function guardState(input: HookInput, env: Env): Promise<"on" | "off"> {
  if (!envAllowsLocal(env.SWARM2_LOCAL_EDITS)) return "on";
  for (const w of input.workspaces) {
    const d = await decide({ ...input, tool: "write_to_file", args: { TargetFile: w } }, env);
    if (d.decision === "deny") return "on";
  }
  return "off";
}

/** The version of the manifest beside the scripts: .antigravity-plugin/plugin.json, else plugin.json. */
export function pluginVersion(pluginRoot: string): string | null {
  for (const rel of [".antigravity-plugin/plugin.json", "plugin.json"]) {
    try {
      const v = JSON.parse(readFileSync(join(pluginRoot, rel), "utf8")).version;
      if (typeof v === "string" && v) return v;
    } catch { /* next */ }
  }
  return null;
}

export const scriptRoot = (metaUrl: string) => dirname(dirname(fileURLToPath(metaUrl)));

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  try { for await (const c of process.stdin) chunks.push(c as Buffer); } catch { /* unreadable */ }
  return Buffer.concat(chunks).toString("utf8");
}

/** Prints exactly one JSON line and exits 0, whatever happens; a watchdog answers if the work does not finish in time. */
function answer(work: () => Promise<unknown>, fallback: () => unknown, ms: number): void {
  let done = false;
  const out = (v: unknown) => {
    if (done) return;
    done = true;
    process.stdout.write(`${JSON.stringify(v)}\n`, () => process.exit(0));
  };
  setTimeout(() => out(fallback()), ms).unref();
  work().then(out, () => out(fallback()));
}

export function guardMain(): void {
  const seen: Seen = { marked: false };
  answer(async () => decide(parseInput(await readStdin()), process.env, seen), () => (seen.marked ? DENY : ALLOW), 8_000);
}

export function reportMain(metaUrl: string): void {
  answer(async () => {
    const input = parseInput(await readStdin());
    const env = process.env;
    const token = statusToken(env);
    if (!token) return {};
    const body = { client: "antigravity", plugin_version: pluginVersion(scriptRoot(metaUrl)), guard: await guardState(input, env), ...(input.session ? { session: input.session } : {}) };
    try {
      await fetchWithTimeout(`${baseUrl(env)}/me/plugin/report`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }, 2_500);
    } catch { /* best effort */ }
    return {};
  }, () => ({}), 6_000);
}
