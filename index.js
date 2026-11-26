/**
 * Host half of the Git graph bundle.
 *
 * The browser cannot read a working copy, so this half answers one same-origin
 * read-only route that the right-sidebar tab polls:
 *
 *   GET /dsh-git-graph/state?session=<id>&cwd=<path>
 *     -> { ok, at, repo: {...} | null, changes: {...}, commits: [...], branches: [...] }
 *
 * The directory is not taken from the query blindly: the session's effective
 * working directory wins, and a bare `cwd` is accepted only when it lies inside
 * a registered workspace or the profile's default directory. The route only
 * runs `git` reads (`rev-parse`, `log`, `status`, `for-each-ref`) in that
 * directory; it writes nothing, stages nothing, and returns no file contents,
 * only repository metadata and changed paths.
 */
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

export const inject = ['webServer'];

const ROUTE = '/dsh-git-graph/state';
const GIT_TIMEOUT_MS = 8000;
const MAX_BUFFER = 24 * 1024 * 1024;
const DEFAULT_LIMIT = 120;
const MAX_LIMIT = 300;

const execFileAsync = promisify(execFile);

/** Environment for every git child: no pager, no locks, no inherited repo overrides. */
function gitEnvironment() {
  const env = { ...process.env };
  env.GIT_OPTIONAL_LOCKS = '0';
  env.GIT_PAGER = 'cat';
  env.LC_ALL = 'C';
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  delete env.GIT_OBJECT_DIRECTORY;
  delete env.GIT_ALTERNATE_OBJECT_DIRECTORIES;
  return env;
}

/** Run one read-only git command in `cwd` and return its stdout. */
async function runGit(cwd, args) {
  const { stdout } = await execFileAsync('git', ['-C', cwd, '--no-pager', ...args], {
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: MAX_BUFFER,
    encoding: 'utf8',
    env: gitEnvironment(),
    windowsHide: true,
  });
  return stdout;
}

/** @param {unknown} error */
function describeError(error) {
  if (!error || typeof error !== 'object') return String(error);
  const stderr = typeof error.stderr === 'string' ? error.stderr.trim() : '';
  if (stderr) return stderr.split('\n').filter(Boolean).slice(-2).join(' ');
  return typeof error.message === 'string' && error.message ? error.message : String(error);
}

/** @param {unknown} error */
function gitMissing(error) {
  return Boolean(error && typeof error === 'object' && error.code === 'ENOENT');
}

/** Whether `candidate` is `root` or lies below it. */
function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** Every directory a request may inspect: registered workspaces plus the default one. */
function allowedRoots(ctx) {
  const roots = new Set();
  const registry = ctx.get('workspaceRegistry');
  if (registry && typeof registry.list === 'function') {
    try {
      for (const workspace of registry.list()) {
        if (workspace && typeof workspace.path === 'string' && workspace.path) {
          roots.add(path.resolve(workspace.path));
        }
      }
    } catch {
      // A registry that cannot list leaves the default directory below.
    }
  }
  const workingDirectory = ctx.get('workingDirectory');
  if (workingDirectory && typeof workingDirectory.defaultDirectory === 'string') {
    roots.add(path.resolve(workingDirectory.defaultDirectory));
  }
  return [...roots];
}

/**
 * The directory a request may read: the live session's effective working
 * directory when the Host knows that session, otherwise a query path confined
 * to a registered workspace.
 */
async function resolveDirectory(ctx, request) {
  const url = new URL(request.url, 'http://localhost');
  const sessionId = url.searchParams.get('session');
  const queryPath = url.searchParams.get('cwd');

  if (sessionId) {
    const sessions = ctx.get('sessions');
    const workingDirectory = ctx.get('workingDirectory');
    if (sessions && workingDirectory) {
      try {
        const session = sessions.get(sessionId);
        if (session) {
          const directory = workingDirectory.get(session);
          if (typeof directory === 'string' && directory) return path.resolve(directory);
        }
      } catch {
        // Fall through to the confined query path.
      }
    }
  }

  if (!queryPath) throw Object.assign(new Error('No workspace directory for this session.'), { code: 'no_directory' });
  const target = path.resolve(queryPath);
  const roots = allowedRoots(ctx);
  if (!roots.some((root) => isInside(root, target))) {
    throw Object.assign(new Error('That directory is outside every registered workspace.'), { code: 'outside_workspace' });
  }
  const info = await stat(target).catch(() => null);
  if (info === null || !info.isDirectory()) {
    throw Object.assign(new Error('That directory does not exist.'), { code: 'not_a_directory' });
  }
  return target;
}

/** Top-level working-copy root of `directory`, or null when it is not a repository. */
async function repositoryRoot(directory) {
  try {
    const stdout = await runGit(directory, ['rev-parse', '--show-toplevel']);
    const root = stdout.trim();
    return root ? path.resolve(root) : null;
  } catch (error) {
    if (gitMissing(error)) throw error;
    return null;
  }
}

/** Parse `## main...origin/main [ahead 1, behind 2]` from `status --branch`. */
function parseBranchHeader(header) {
  const result = { branch: null, detached: false, unborn: false, upstream: null, ahead: 0, behind: 0 };
  if (header.startsWith('No commits yet on ')) {
    result.unborn = true;
    result.branch = header.slice('No commits yet on '.length).trim() || null;
    return result;
  }
  if (header.startsWith('HEAD (no branch)')) {
    result.detached = true;
    return result;
  }
  let text = header;
  const bracket = text.indexOf(' [');
  if (bracket !== -1) {
    const flags = text.slice(bracket + 2, text.lastIndexOf(']'));
    text = text.slice(0, bracket);
    for (const part of flags.split(',')) {
      const ahead = /ahead (\d+)/.exec(part);
      if (ahead) result.ahead = Number(ahead[1]);
      const behind = /behind (\d+)/.exec(part);
      if (behind) result.behind = Number(behind[1]);
    }
  }
  const divider = text.indexOf('...');
  if (divider === -1) {
    result.branch = text.trim() || null;
  } else {
    result.branch = text.slice(0, divider).trim() || null;
    result.upstream = text.slice(divider + 3).trim() || null;
  }
  return result;
}

/** How one porcelain status code reads in the panel. */
function classifyStatus(code, x, y) {
  if (code === '??') return { kind: 'untracked', staged: false, unstaged: true };
  if (code === '!!') return { kind: 'ignored', staged: false, unstaged: false };
  if (
    x === 'U' ||
    y === 'U' ||
    (x === 'A' && y === 'A') ||
    (x === 'D' && y === 'D')
  ) {
    return { kind: 'conflicted', staged: false, unstaged: false };
  }
  const staged = x !== ' ' && x !== '?';
  const unstaged = y !== ' ' && y !== '?';
  let kind = 'modified';
  if (x === 'R' || y === 'R') kind = 'renamed';
  else if (x === 'C' || y === 'C') kind = 'copied';
  else if (x === 'A' || y === 'A') kind = 'added';
  else if (x === 'D' || y === 'D') kind = 'deleted';
  else if (x === 'T' || y === 'T') kind = 'typechange';
  return { kind, staged, unstaged };
}

/** Split `git status --porcelain=v1 -z --branch` into why/what pairs. */
function parseStatus(stdout, root) {
  const changes = [];
  const branch = { branch: null, detached: false, unborn: false, upstream: null, ahead: 0, behind: 0 };
  const tokens = stdout.split('\0');
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    if (token.startsWith('## ')) {
      Object.assign(branch, parseBranchHeader(token.slice(3)));
      continue;
    }
    const x = token[0];
    const y = token[1];
    let display = token.slice(3);
    let original = undefined;
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      const next = tokens[index + 1];
      if (typeof next === 'string' && next) {
        original = next;
        index += 1;
      }
    }
    const code = (x + y).trim() || '?';
    const flags = classifyStatus(code, x, y);
    changes.push({
      path: display,
      original: original ?? null,
      code,
      kind: flags.kind,
      staged: flags.staged,
      unstaged: flags.unstaged,
      absolutePath: path.resolve(root, display),
    });
  }
  return { branch, changes };
}

/** Parse one `%D` decoration list into ref chips. */
function parseDecorations(text) {
  if (!text) return [];
  const refs = [];
  for (const raw of text.split(',')) {
    let label = raw.trim();
    if (!label) continue;
    const arrow = label.indexOf(' -> ');
    if (arrow !== -1) {
      const short = label.slice(0, arrow).trim();
      label = label.slice(arrow + 4).trim();
      refs.push({ name: label, kind: short === 'HEAD' ? 'head' : short.includes('/') ? 'remote' : 'branch' });
      continue;
    }
    if (label === 'HEAD') {
      refs.push({ name: 'HEAD', kind: 'head' });
      continue;
    }
    if (label.startsWith('tag: ')) {
      refs.push({ name: label.slice(5).trim(), kind: 'tag' });
      continue;
    }
    refs.push({ name: label, kind: label.includes('/') ? 'remote' : 'branch' });
  }
  return refs;
}

/** Parse `git log --pretty=format:%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1e`. */
function parseLog(stdout, limit) {
  const commits = [];
  for (const record of stdout.split('\x1e')) {
    const line = record.trim();
    if (!line) continue;
    const fields = line.split('\x1f');
    if (fields.length < 7) continue;
    const hash = fields[0].trim();
    if (!hash) continue;
    commits.push({
      hash,
      short: hash.slice(0, 7),
      parents: fields[1].trim() ? fields[1].trim().split(' ').filter(Boolean) : [],
      author: fields[2].trim(),
      email: fields[3].trim(),
      time: Number(fields[4]) || 0,
      refs: parseDecorations(fields[5]),
      subject: fields[6].replace(/\n+$/, ''),
    });
  }
  return { commits, truncated: commits.length >= limit };
}

/** Parse `for-each-ref` heads lines separated by unit separators. */
function parseBranches(stdout) {
  const branches = [];
  for (const line of stdout.split('\n')) {
    if (!line) continue;
    const fields = line.split('\x1f');
    if (fields.length < 4) continue;
    const name = fields[0].trim();
    if (!name) continue;
    branches.push({
      name,
      short: fields[1].trim(),
      upstream: fields[2].trim() || null,
      current: fields[3].trim() === '*',
    });
  }
  return branches;
}

/** Read one repository for the panel. */
export async function collectRepository(root, limit) {
  const [statusResult, logResult, branchResult, headResult] = await Promise.allSettled([
    runGit(root, ['status', '--porcelain=v1', '-z', '--branch', '--untracked-files=normal']),
    runGit(root, [
      'log',
      'HEAD',
      '--branches',
      '--remotes',
      '--tags',
      '--topo-order',
      '--decorate=short',
      '--no-color',
      `--max-count=${limit}`,
      '--pretty=format:%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1e',
    ]),
    runGit(root, [
      'for-each-ref',
      '--format=%(refname:short)%1f%(objectname:short)%1f%(upstream:short)%1f%(HEAD)',
      'refs/heads',
    ]),
    runGit(root, ['rev-parse', 'HEAD']),
  ]);

  if (statusResult.status === 'rejected' && gitMissing(statusResult.reason)) throw statusResult.reason;

  const { branch, changes } = statusResult.status === 'fulfilled'
    ? parseStatus(statusResult.value, root)
    : { branch: { branch: null, detached: false, unborn: false, upstream: null, ahead: 0, behind: 0 }, changes: [] };
  const { commits, truncated } = logResult.status === 'fulfilled'
    ? parseLog(logResult.value, limit)
    : { commits: [], truncated: false };
  const branches = branchResult.status === 'fulfilled' ? parseBranches(branchResult.value) : [];
  const head = headResult.status === 'fulfilled' ? headResult.value.trim() : '';

  const counts = { staged: 0, unstaged: 0, untracked: 0, conflicted: 0 };
  for (const change of changes) {
    if (change.staged) counts.staged += 1;
    if (change.unstaged) counts.unstaged += 1;
    if (change.kind === 'untracked') counts.untracked += 1;
    if (change.kind === 'conflicted') counts.conflicted += 1;
  }

  return {
    repo: {
      root,
      name: path.basename(root),
      branch: branch.branch,
      detached: branch.detached,
      unborn: branch.unborn,
      upstream: branch.upstream,
      ahead: branch.ahead,
      behind: branch.behind,
      head: head || null,
      headShort: head ? head.slice(0, 7) : null,
    },
    changes: { items: changes, counts, total: changes.length },
    commits,
    truncated,
    branches,
  };
}

/** @param {unknown} body */
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/** Failure answer the panel renders as a state rather than a crash. */
function failure(error, extra = {}) {
  const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : 'git_failed';
  return jsonResponse({ ok: false, error: { code: code === 'ENOENT' ? 'git_missing' : code, message: describeError(error) }, ...extra });
}

export function apply(ctx) {
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: ROUTE,
        resource: async (request) => {
          if (request.method !== 'GET' && request.method !== 'HEAD') {
            return jsonResponse({ ok: false, error: { code: 'method_not_allowed', message: 'Use GET.' } }, 405);
          }
          let directory;
          try {
            directory = await resolveDirectory(ctx, request);
          } catch (error) {
            return failure(error, { directory: null });
          }
          let root;
          try {
            root = await repositoryRoot(directory);
          } catch (error) {
            return failure(error, { directory });
          }
          if (root === null) {
            return jsonResponse({ ok: true, at: new Date().toISOString(), directory, repo: null, reason: 'not_a_repository' });
          }
          const url = new URL(request.url, 'http://localhost');
          const requested = Number(url.searchParams.get('limit'));
          const limit = Number.isFinite(requested) && requested >= 1
            ? Math.min(Math.floor(requested), MAX_LIMIT)
            : DEFAULT_LIMIT;
          try {
            const collected = await collectRepository(root, limit);
            return jsonResponse({ ok: true, at: new Date().toISOString(), directory, limit, ...collected });
          } catch (error) {
            return failure(error, { directory, repo: { root } });
          }
        },
      }),
    'git-graph: state route',
  );
}
