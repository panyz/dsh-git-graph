/**
 * Host half of the branch switcher.
 *
 * One mutating route beside the read-only state route in `index.js`:
 *
 *   POST /dsh-git-graph/switch
 *     { "session": "<id>", "cwd": "<path>", "branch": "<local branch>" }
 *     -> { ok: true, branch, at } | { ok: false, error: { code, message } }
 *
 * The directory is resolved exactly like the read-only route: the session's
 * effective working directory wins, and a bare `cwd` is accepted only inside a
 * registered workspace or the profile's default directory. The requested branch
 * must equal an existing local head, so the value is never taken as an
 * option-shaped argument. JSON is required so a cross-origin page cannot post a
 * "simple" form request.
 */
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

export const inject = ['webServer'];

const SWITCH_ROUTE = '/dsh-git-graph/switch';
const GIT_TIMEOUT_MS = 30_000;
const MAX_BUFFER = 8 * 1024 * 1024;
const MAX_BODY_BYTES = 16 * 1024;

const execFileAsync = promisify(execFile);

/** Environment for the switch child: no pager, no inherited repo overrides. */
function gitEnvironment() {
  const env = { ...process.env };
  env.GIT_PAGER = 'cat';
  env.LC_ALL = 'C';
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  delete env.GIT_OBJECT_DIRECTORY;
  delete env.GIT_ALTERNATE_OBJECT_DIRECTORIES;
  return env;
}

/** Run one git command in `cwd` and return its stdout. */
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
function describeGitError(error) {
  if (!error || typeof error !== 'object') return String(error);
  const stderr = typeof error.stderr === 'string' ? error.stderr.trim() : '';
  if (stderr) {
    const lines = stderr.split('\n').map((line) => line.trim()).filter(Boolean);
    return lines.slice(0, 4).join(' ');
  }
  return typeof error.message === 'string' && error.message ? error.message : String(error);
}

/** Whether `candidate` is `root` or lies below it. */
function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** Every directory a request may touch: registered workspaces plus the default one. */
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

/** The directory a request may touch, mirroring the read-only route's rule. */
async function resolveDirectory(ctx, requestUrl, payload) {
  const url = new URL(requestUrl, 'http://localhost');
  const sessionId = url.searchParams.get('session')
    || (payload && typeof payload.session === 'string' ? payload.session : null);
  const queryPath = url.searchParams.get('cwd')
    || (payload && typeof payload.cwd === 'string' ? payload.cwd : null);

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
    const root = (await runGit(directory, ['rev-parse', '--show-toplevel'])).trim();
    return root ? path.resolve(root) : null;
  } catch {
    return null;
  }
}

/** Local branch names, in ref order. */
async function localBranches(root) {
  const stdout = await runGit(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']);
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Current branch name, or null for a detached HEAD. */
async function currentBranch(root) {
  try {
    const name = (await runGit(root, ['symbolic-ref', '--short', '-q', 'HEAD'])).trim();
    return name || null;
  } catch {
    return null;
  }
}

/** Read a bounded JSON body from the node request. */
function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body is too large.'), { code: 'body_too_large' }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error('Request body is not valid JSON.'), { code: 'invalid_json' }));
      }
    });
    request.on('error', (error) => reject(error));
  });
}

/** @param {unknown} body */
function sendJson(response, status, body) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

/** @param {unknown} error */
function failure(error, code) {
  return { ok: false, error: { code: error && typeof error === 'object' && typeof error.code === 'string' ? error.code : code, message: describeGitError(error) } };
}

export function apply(ctx) {
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: SWITCH_ROUTE,
        handler: async (request, response) => {
          if (request.method !== 'POST') {
            sendJson(response, 405, { ok: false, error: { code: 'method_not_allowed', message: 'Use POST.' } });
            return;
          }
          const contentType = String(request.headers['content-type'] || '').toLowerCase();
          if (!contentType.startsWith('application/json')) {
            sendJson(response, 415, { ok: false, error: { code: 'unsupported_media_type', message: 'Send application/json.' } });
            return;
          }
          let payload;
          try {
            payload = await readJsonBody(request);
          } catch (error) {
            sendJson(response, 400, failure(error, 'invalid_body'));
            return;
          }
          const branch = payload && typeof payload.branch === 'string' ? payload.branch.trim() : '';
          if (!branch || branch.length > 255) {
            sendJson(response, 400, { ok: false, error: { code: 'invalid_branch', message: 'That branch name is not usable.' } });
            return;
          }

          let directory;
          try {
            directory = await resolveDirectory(ctx, request.url, payload);
          } catch (error) {
            sendJson(response, 403, failure(error, 'no_directory'));
            return;
          }
          const root = await repositoryRoot(directory);
          if (root === null) {
            sendJson(response, 409, { ok: false, error: { code: 'not_a_repository', message: 'That workspace is not a git repository.' } });
            return;
          }

          let branches;
          try {
            branches = await localBranches(root);
          } catch (error) {
            sendJson(response, 500, failure(error, 'git_failed'));
            return;
          }
          if (!branches.includes(branch)) {
            sendJson(response, 404, { ok: false, error: { code: 'unknown_branch', message: `There is no local branch named "${branch}".` } });
            return;
          }
          const current = await currentBranch(root);
          if (current === branch) {
            sendJson(response, 200, { ok: true, branch, at: new Date().toISOString(), switched: false });
            return;
          }

          try {
            await runGit(root, ['switch', branch]);
          } catch (error) {
            sendJson(response, 409, failure(error, 'switch_failed'));
            return;
          }
          sendJson(response, 200, { ok: true, branch, at: new Date().toISOString(), switched: true });
        },
      }),
    'git-graph: branch switch route',
  );
}
