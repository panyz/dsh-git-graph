/**
 * Client half of the Git graph bundle.
 *
 * One tab type in the right Sidebar, reached from the guide page:
 *
 * - `git-graph` — the current workspace's git state: branch and sync state,
 *   the working tree grouped by stage area, and the commit graph with lane
 *   curves, ref chips, and a details strip for the selected commit. It reads
 *   the Host half's read-only `/dsh-git-graph/state` route and refreshes while
 *   its tab is on screen.
 *
 * Everything container-side uses host theme tokens; the lane palette is
 * artwork and stays legible in both themes.
 */
window.__ModuleLoader__.load({
  id: 'dsh-git-graph',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    /** Portal host for the composer menu; the plain menu is the fallback. */
    let ReactDOM = null;
    try {
      ReactDOM = require('react-dom');
    } catch {
      ReactDOM = null;
    }

    const NS = 'git-graph';
    const TAB_ID = 'dsh-git-graph';
    const TAB_KIND = 'git-graph';
    const STATE_URL = '/dsh-git-graph/state';
    const SWITCH_URL = '/dsh-git-graph/switch';
    const BRANCH_POLL_MS = 30000;
    const POLL_MS = 8000;
    const REQUEST_TIMEOUT_MS = 7000;
    const COMMIT_LIMIT = 120;
    const MAX_CHANGE_ROWS = 80;
    const ROW_HEIGHT = 26;
    const LANE_STEP = 12;
    const LANE_FIRST_X = 12;
    const LANE_VISIBLE_MAX = 9;
    /** Lane artwork colours; mid-tones chosen to read on light and dark grounds. */
    const LANE_COLORS = ['#6a8cff', '#22a06b', '#d9822b', '#b06ad6', '#d9527b', '#2aa2b8', '#8a8fa8', '#c2a02c'];

    // ─── Copy ────────────────────────────────────────────────────────────────

    const ZH = {
      'type.title': 'Git 图谱',
      'guide.title': 'Git 图谱',
      'guide.description': '当前工作区的提交图谱、分支与工作区改动',
      'state.loading': '正在读取仓库…',
      'state.noSession': '当前会话没有工作区目录。',
      'state.notRepo.title': '这个工作区不是 git 仓库',
      'state.notRepo.hint': '在 {path} 初始化仓库后，这里会显示提交图谱与改动。',
      'state.error': '读取仓库失败：{message}',
      'state.retry': '重试',
      'head.detached': '游离 HEAD',
      'head.ahead': '待推送 {count}',
      'head.behind': '待拉取 {count}',
      'head.updated': '{time} 更新',
      'head.auto': '每 {seconds} 秒刷新',
      'head.refresh': '刷新',
      'changes.title': '工作区改动',
      'changes.clean': '工作区干净，没有未提交的改动',
      'changes.staged': '已暂存',
      'changes.unstaged': '未暂存',
      'changes.untracked': '未跟踪',
      'changes.conflicts': '冲突',
      'changes.more': '另有 {count} 个改动未显示',
      'changes.open': '打开 {path}',
      'history.title': '提交历史',
      'history.count': '{count} 个提交',
      'history.branches': '{count} 个分支',
      'history.empty': '还没有提交',
      'history.truncated': '只显示最近的 {count} 个提交',
      'commit.detail.author': '作者',
      'commit.detail.date': '时间',
      'commit.detail.parents': '父提交',
      'commit.detail.refs': '引用',
      'commit.detail.close': '关闭提交详情',
      'commit.detail.copy': '复制提交哈希',
      'commit.detail.copied': '已复制',
      'commit.detail.none': '根提交',
      'kind.modified': '修改',
      'kind.added': '新增',
      'kind.deleted': '删除',
      'kind.renamed': '重命名',
      'kind.copied': '复制',
      'kind.untracked': '未跟踪',
      'kind.conflicted': '冲突',
      'kind.typechange': '类型变化',
      'kind.ignored': '已忽略',
      'time.now': '刚刚',
      'time.minute': '{count} 分钟前',
      'time.hour': '{count} 小时前',
      'time.day': '{count} 天前',
      'time.week': '{count} 周前',
      'time.month': '{count} 个月前',
      'time.year': '{count} 年前',
      'branch.control': '当前分支 {branch}，点击切换分支',
      'branch.menu': '切换分支',
      'branch.count': '{count} 个分支',
      'branch.switching': '正在切换分支…',
      'branch.failed': '切换失败：{message}',
      'branch.openGraph': '在 Git 图谱中查看',
      'branch.detached': '游离 HEAD',
    };

    const EN = {
      'type.title': 'Git graph',
      'guide.title': 'Git graph',
      'guide.description': 'Commit graph, branches, and working-tree changes of this workspace',
      'state.loading': 'Reading the repository…',
      'state.noSession': 'This session has no workspace directory.',
      'state.notRepo.title': 'This workspace is not a git repository',
      'state.notRepo.hint': 'Initialize a repository in {path} and its graph and changes show up here.',
      'state.error': 'Could not read the repository: {message}',
      'state.retry': 'Try again',
      'head.detached': 'Detached HEAD',
      'head.ahead': '{count} to push',
      'head.behind': '{count} to pull',
      'head.updated': 'Updated {time}',
      'head.auto': 'Refreshes every {seconds}s',
      'head.refresh': 'Refresh',
      'changes.title': 'Changes',
      'changes.clean': 'Working tree is clean',
      'changes.staged': 'Staged',
      'changes.unstaged': 'Unstaged',
      'changes.untracked': 'Untracked',
      'changes.conflicts': 'Conflicts',
      'changes.more': '{count} more changes not shown',
      'changes.open': 'Open {path}',
      'history.title': 'History',
      'history.count': '{count} commits',
      'history.branches': '{count} branches',
      'history.empty': 'No commits yet',
      'history.truncated': 'Showing the latest {count} commits',
      'commit.detail.author': 'Author',
      'commit.detail.date': 'Time',
      'commit.detail.parents': 'Parents',
      'commit.detail.refs': 'Refs',
      'commit.detail.close': 'Close commit details',
      'commit.detail.copy': 'Copy commit hash',
      'commit.detail.copied': 'Copied',
      'commit.detail.none': 'Root commit',
      'kind.modified': 'Modified',
      'kind.added': 'Added',
      'kind.deleted': 'Deleted',
      'kind.renamed': 'Renamed',
      'kind.copied': 'Copied',
      'kind.untracked': 'Untracked',
      'kind.conflicted': 'Conflicted',
      'kind.typechange': 'Type changed',
      'kind.ignored': 'Ignored',
      'time.now': 'just now',
      'time.minute': '{count}m ago',
      'time.hour': '{count}h ago',
      'time.day': '{count}d ago',
      'time.week': '{count}w ago',
      'time.month': '{count}mo ago',
      'time.year': '{count}y ago',
      'branch.control': 'Current branch {branch}. Click to switch branches.',
      'branch.menu': 'Switch branch',
      'branch.count': '{count} branches',
      'branch.switching': 'Switching branch…',
      'branch.failed': 'Switch failed: {message}',
      'branch.openGraph': 'Open in Git graph',
      'branch.detached': 'Detached HEAD',
    };

    /** @type {((key: string) => string) | null} */
    let translate = null;
    /** @type {any} */
    let localeService = null;
    /** @type {any} */
    let sidebarRightService = null;

    function tr(key, params) {
      let template;
      try {
        template = translate ? translate(key) : key;
      } catch {
        template = key;
      }
      if (typeof template !== 'string' || !template) template = key;
      if (!params) return template;
      return template.replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
      );
    }

    // ─── Formatting ─────────────────────────────────────────────────────────

    function clockTime(ms) {
      if (!Number.isFinite(ms) || ms <= 0) return '';
      try {
        return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      } catch {
        return '';
      }
    }

    function fullTime(seconds) {
      if (!Number.isFinite(seconds) || seconds <= 0) return '';
      const ms = seconds * 1000;
      try {
        return new Date(ms).toLocaleString(undefined, {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        });
      } catch {
        return '';
      }
    }

    function relativeTime(seconds) {
      if (!Number.isFinite(seconds) || seconds <= 0) return '';
      const minutes = Math.max(0, Math.floor((Date.now() - seconds * 1000) / 60000));
      if (minutes < 1) return tr('time.now');
      if (minutes < 60) return tr('time.minute', { count: minutes });
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return tr('time.hour', { count: hours });
      const days = Math.floor(hours / 24);
      if (days < 7) return tr('time.day', { count: days });
      if (days < 30) return tr('time.week', { count: Math.floor(days / 7) });
      if (days < 365) return tr('time.month', { count: Math.floor(days / 30) });
      return tr('time.year', { count: Math.floor(days / 365) });
    }

    function messageOf(error) {
      if (!error) return 'unknown error';
      if (typeof error === 'string') return error;
      return error.message ? String(error.message) : String(error);
    }

    /** Split a repo-relative path into its directory prefix and file name. */
    function splitPath(value) {
      const text = String(value || '');
      const slash = text.lastIndexOf('/');
      if (slash === -1) return { directory: '', name: text };
      return { directory: text.slice(0, slash + 1), name: text.slice(slash + 1) };
    }

    /** Address of one workspace file for the right Sidebar's file viewer. */
    function fileAddress(sessionId, absolutePath) {
      const encoded = String(absolutePath)
        .replace(/\\/g, '/')
        .replace(/^(?:\.\/)+/, '')
        .split('/')
        .map((segment) => encodeURIComponent(segment).replace(/%3A/gi, ':'))
        .join('/');
      return `dsh-resource://file/session/${encodeURIComponent(sessionId)}/${encoded}`;
    }

    function toneOfKind(kind) {
      switch (kind) {
        case 'added':
        case 'copied':
          return 'success';
        case 'deleted':
        case 'conflicted':
          return 'danger';
        case 'renamed':
        case 'typechange':
          return 'brand';
        case 'untracked':
        case 'ignored':
          return 'muted';
        default:
          return 'warn';
      }
    }

    function codeOfChange(change) {
      if (change.kind === 'untracked') return '?';
      const code = typeof change.code === 'string' && change.code ? change.code : 'M';
      return code.length > 2 ? code.slice(0, 2) : code;
    }

    // ─── Data ────────────────────────────────────────────────────────────────

    async function readRepository(sessionId, cwd, signal) {
      const params = new URLSearchParams();
      if (sessionId) params.set('session', sessionId);
      if (cwd) params.set('cwd', cwd);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const onAbort = () => controller.abort();
      if (signal) {
        if (signal.aborted) controller.abort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
      try {
        const response = await fetch(`${STATE_URL}?${params.toString()}`, {
          headers: { accept: 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
        });
        let body = null;
        try {
          body = await response.json();
        } catch {
          body = null;
        }
        if (!body || typeof body !== 'object') throw new Error(`HTTP ${response.status}`);
        if (body.ok !== true) throw new Error(body.error && body.error.message ? body.error.message : `HTTP ${response.status}`);
        return body;
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      }
    }

    // ─── Graph layout ────────────────────────────────────────────────────────

    function laneX(lane) {
      return LANE_FIRST_X + Math.min(lane, LANE_VISIBLE_MAX - 1) * LANE_STEP;
    }

    /** Assign every commit a lane and every parent edge a curve, in topo order. */
    function buildGraph(commits) {
      const lanes = /** @type {Array<string|null>} */ ([]);
      const pendingLane = new Map();
      const rows = [];
      const rowOf = new Map();

      for (let index = 0; index < commits.length; index += 1) {
        const commit = commits[index];
        let lane = lanes.indexOf(commit.hash);
        if (lane === -1) {
          lane = lanes.indexOf(null);
          if (lane === -1) lane = lanes.length;
          lanes[lane] = commit.hash;
        }
        pendingLane.set(commit.hash, lane);
        rows.push({ commit, lane });
        rowOf.set(commit.hash, index);

        const parents = commit.parents || [];
        if (parents.length === 0) {
          lanes[lane] = null;
          continue;
        }
        const firstParent = parents[0];
        const elsewhere = lanes.indexOf(firstParent);
        lanes[lane] = elsewhere !== -1 && elsewhere !== lane ? null : firstParent;
        if (lanes[lane] === firstParent) pendingLane.set(firstParent, lane);
        for (let p = 1; p < parents.length; p += 1) {
          const parent = parents[p];
          if (lanes.includes(parent)) continue;
          let slot = lanes.indexOf(null);
          if (slot === -1) {
            slot = lanes.length;
            lanes.push(parent);
          } else {
            lanes[slot] = parent;
          }
          pendingLane.set(parent, slot);
        }
      }

      let laneCount = 1;
      for (const row of rows) laneCount = Math.max(laneCount, row.lane + 1);
      const visibleLanes = Math.min(laneCount, LANE_VISIBLE_MAX);
      const width = LANE_FIRST_X + visibleLanes * LANE_STEP;
      const height = rows.length * ROW_HEIGHT;

      const edges = [];
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        const parents = row.commit.parents || [];
        for (const parentHash of parents) {
          const target = rowOf.get(parentHash);
          const toLane = target !== undefined ? rows[target].lane : pendingLane.get(parentHash) ?? row.lane;
          edges.push({
            fromLane: row.lane,
            toLane,
            fromRow: index,
            toRow: target !== undefined ? target : rows.length - 0.35,
            dangling: target === undefined,
            color: target !== undefined ? rows[target].lane : row.lane,
          });
        }
      }

      return { rows, edges, width, height, rowOf, laneCount };
    }

    function edgePath(edge, height) {
      const x1 = laneX(edge.fromLane);
      const y1 = edge.fromRow * ROW_HEIGHT + ROW_HEIGHT / 2;
      const x2 = laneX(edge.toLane);
      const y2 = edge.dangling ? height - 7 : edge.toRow * ROW_HEIGHT + ROW_HEIGHT / 2;
      if (!(y2 > y1 + 0.5)) return `M${x1} ${y1}L${x1} ${y1 + ROW_HEIGHT * 0.5}`;
      if (Math.abs(x1 - x2) < 0.4) return `M${x1} ${y1}L${x1} ${y2}`;
      const turn = Math.min(ROW_HEIGHT * 0.85, (y2 - y1) * 0.5);
      return `M${x1} ${y1}C${x1} ${y1 + turn} ${x2} ${y1 + turn} ${x2} ${y1 + turn}L${x2} ${y2}`;
    }

    // ─── Small pieces ────────────────────────────────────────────────────────

    function gitMark(size, className) {
      return h(
        'svg',
        { viewBox: '0 0 16 16', width: size, height: size, fill: 'none', 'aria-hidden': true, focusable: false, className: className || undefined },
        h('path', {
          d: 'M5 2.6v10.8M11 4.2v3.6c0 2.1-2.6 2.6-5.4 3.4',
          stroke: 'currentColor',
          'stroke-width': 1.4,
          'stroke-linecap': 'round',
        }),
        h('circle', { cx: 5, cy: 2.6, r: 1.7, fill: 'currentColor' }),
        h('circle', { cx: 5, cy: 13.4, r: 1.7, fill: 'currentColor' }),
        h('circle', { cx: 11, cy: 4.2, r: 1.7, fill: 'currentColor' }),
      );
    }

    function refreshMark(size) {
      return h(
        'svg',
        { viewBox: '0 0 16 16', width: size, height: size, fill: 'none', 'aria-hidden': true, focusable: false },
        h('path', {
          d: 'M13.2 8a5.2 5.2 0 1 1-1.8-3.9M13.4 2.9v3.4H10',
          stroke: 'currentColor',
          'stroke-width': 1.5,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
    }

    function copyMark(size) {
      return h(
        'svg',
        { viewBox: '0 0 16 16', width: size, height: size, fill: 'none', 'aria-hidden': true, focusable: false },
        h('rect', { x: 5.4, y: 5.4, width: 7.2, height: 7.2, rx: 1.6, stroke: 'currentColor', 'stroke-width': 1.3 }),
        h('path', {
          d: 'M10.6 5.2V4.1c0-.8-.6-1.4-1.4-1.4H4.1c-.8 0-1.4.6-1.4 1.4v5.1c0 .8.6 1.4 1.4 1.4h1',
          stroke: 'currentColor',
          'stroke-width': 1.3,
          'stroke-linecap': 'round',
        }),
      );
    }

    function RefChip({ name, kind }) {
      const tone = kind === 'tag' ? 'tag' : kind === 'head' ? 'head' : kind === 'remote' ? 'remote' : 'branch';
      return h('span', { className: `gg-ref gg-ref--${tone}`, title: name }, name);
    }

    function EmptyState({ title, hint, path, error, onRetry, retryLabel }) {
      return h(
        'div',
        { className: 'gg-empty' },
        h('div', { className: 'gg-empty-title' }, title),
        hint ? h('div', { className: 'gg-empty-hint' }, hint) : null,
        path ? h('div', { className: 'gg-empty-path' }, path) : null,
        error
          ? h(
              'button',
              { type: 'button', className: 'gg-retry', onClick: onRetry },
              retryLabel || tr('state.retry'),
            )
          : null,
      );
    }

    function ChangeRow({ change, sessionId, actions }) {
      const { directory, name } = splitPath(change.path);
      const tone = toneOfKind(change.kind);
      const clickable = Boolean(actions && typeof actions.openResource === 'function' && sessionId && change.absolutePath);
      const label = tr('changes.open', { path: change.path });
      const open = () => {
        if (!clickable) return;
        try {
          actions.openResource(fileAddress(sessionId, change.absolutePath));
        } catch {
          /* no viewer claims this address: the row stays informational */
        }
      };
      const title = `${tr(`kind.${change.kind}`)} · ${change.path}${change.original ? ` ← ${change.original}` : ''}`;
      const rowProps = clickable
        ? { type: 'button', onClick: open, 'aria-label': label }
        : {};
      return h(
        clickable ? 'button' : 'div',
        { className: `gg-change${clickable ? ' is-clickable' : ''}`, title, ...rowProps },
        h('span', { className: `gg-change-code gg-change-code--${tone}` }, codeOfChange(change)),
        h(
          'span',
          { className: 'gg-path' },
          directory ? h('span', { className: 'gg-path-dir' }, directory) : null,
          h('span', { className: 'gg-path-name' }, name),
        ),
      );
    }

    function CommitRow({ row, selected, onSelect, headHash }) {
      const commit = row.commit;
      const isHead = headHash && commit.hash === headHash;
      return h(
        'button',
        {
          type: 'button',
          className: `gg-commit${selected ? ' is-selected' : ''}${isHead ? ' is-head' : ''}`,
          style: { height: ROW_HEIGHT },
          onClick: () => onSelect(selected ? null : commit.hash),
          'aria-expanded': selected ? 'true' : 'false',
          title: `${commit.short} · ${commit.author}\n${commit.subject}`,
        },
        h('span', { className: 'gg-commit-subject' }, commit.subject),
        commit.refs && commit.refs.length
          ? h(
              'span',
              { className: 'gg-commit-refs' },
              commit.refs.slice(0, 3).map((ref, index) =>
                h(RefChip, { key: `${ref.kind}:${ref.name}:${index}`, name: ref.name, kind: ref.kind }),
              ),
            )
          : null,
        h('span', { className: 'gg-commit-time' }, relativeTime(commit.time)),
      );
    }

    function CommitDetail({ commit, onClose }) {
      const [copied, setCopied] = React.useState(false);
      React.useEffect(() => {
        if (!copied) return undefined;
        const timer = setTimeout(() => setCopied(false), 1600);
        return () => clearTimeout(timer);
      }, [copied]);
      const copy = () => {
        try {
          const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
          if (clipboard && typeof clipboard.writeText === 'function') {
            clipboard.writeText(commit.hash).then(() => setCopied(true)).catch(() => {});
          }
        } catch {
          /* clipboard unavailable: the hash stays selectable text */
        }
      };
      const parents = commit.parents || [];
      return h(
        'div',
        { className: 'gg-detail' },
        h(
          'div',
          { className: 'gg-detail-head' },
          h('span', { className: 'gg-detail-subject', title: commit.subject }, commit.subject),
          h(
            'button',
            { type: 'button', className: 'gg-icon-btn', onClick: onClose, 'aria-label': tr('commit.detail.close'), title: tr('commit.detail.close') },
            h('span', { 'aria-hidden': true }, '×'),
          ),
        ),
        h(
          'dl',
          { className: 'gg-detail-facts' },
          h('dt', null, tr('commit.detail.author')),
          h('dd', null, commit.author ? `${commit.author}${commit.email ? ` <${commit.email}>` : ''}` : '—'),
          h('dt', null, tr('commit.detail.date')),
          h('dd', null, fullTime(commit.time) || '—'),
          h('dt', null, tr('commit.detail.parents')),
          h(
            'dd',
            null,
            parents.length === 0
              ? tr('commit.detail.none')
              : h(
                  'span',
                  { className: 'gg-detail-parents' },
                  parents.map((parent) => h('code', { key: parent, className: 'gg-detail-hash' }, parent.slice(0, 7))),
                ),
          ),
          commit.refs && commit.refs.length
            ? [
                h('dt', { key: 'refs-label' }, tr('commit.detail.refs')),
                h(
                  'dd',
                  { key: 'refs-value' },
                  h(
                    'span',
                    { className: 'gg-detail-refs' },
                    commit.refs.map((ref, index) => h(RefChip, { key: `${ref.kind}:${ref.name}:${index}`, name: ref.name, kind: ref.kind })),
                  ),
                ),
              ]
            : null,
        ),
        h(
          'div',
          { className: 'gg-detail-foot' },
          h('code', { className: 'gg-detail-hash gg-detail-hash--full' }, commit.hash),
          h(
            'button',
            { type: 'button', className: 'gg-copy', onClick: copy, title: tr('commit.detail.copy') },
            copyMark(12),
            h('span', null, copied ? tr('commit.detail.copied') : tr('commit.detail.copy')),
          ),
        ),
      );
    }

    // ─── Composer branch switcher ───────────────────────────────────────────

    function BranchControl(props) {
      const sessionId = props && props.sessionId;
      const useSessions = props && props.useSessions;
      const cwd = typeof useSessions === 'function'
        ? useSessions((sessions) => (sessions && sessions.byId ? sessions.byId[sessionId] && sessions.byId[sessionId].cwd : undefined))
        : undefined;

      const [refs, setRefs] = React.useState(null);
      const [open, setOpen] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);
      const [rect, setRect] = React.useState(null);
      const [activeIndex, setActiveIndex] = React.useState(0);
      const buttonRef = React.useRef(null);
      const menuRef = React.useRef(null);
      const itemRefs = React.useRef([]);
      const mounted = React.useRef(true);

      React.useEffect(() => {
        mounted.current = true;
        return () => {
          mounted.current = false;
        };
      }, []);

      const loadRefs = React.useCallback(async (signal) => {
        if (!sessionId && !cwd) {
          if (mounted.current) setRefs(null);
          return;
        }
        const params = new URLSearchParams();
        if (sessionId) params.set('session', sessionId);
        if (cwd) params.set('cwd', cwd);
        params.set('limit', '1');
        try {
          const response = await fetch(`${STATE_URL}?${params.toString()}`, {
            headers: { accept: 'application/json' },
            cache: 'no-store',
            signal,
          });
          const body = await response.json().catch(() => null);
          if (!mounted.current) return;
          if (!body || body.ok !== true) {
            setRefs(null);
            return;
          }
          setRefs({
            repo: body.repo || null,
            branches: Array.isArray(body.branches) ? body.branches : [],
          });
        } catch {
          /* transient read failure: keep the last known branches */
        }
      }, [sessionId, cwd]);

      React.useEffect(() => {
        let disposed = false;
        let timer = null;
        let controller = null;
        const schedule = () => {
          timer = setTimeout(tick, BRANCH_POLL_MS);
        };
        const tick = async () => {
          if (disposed) return;
          const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
          if (!hidden) {
            controller = new AbortController();
            await loadRefs(controller.signal);
          }
          if (!disposed) schedule();
        };
        tick();
        const onFocus = () => {
          if (!disposed) loadRefs(null).catch(() => {});
        };
        if (typeof window !== 'undefined') window.addEventListener('focus', onFocus);
        return () => {
          disposed = true;
          if (timer) clearTimeout(timer);
          if (controller) controller.abort();
          if (typeof window !== 'undefined') window.removeEventListener('focus', onFocus);
        };
      }, [loadRefs]);

      const repo = refs ? refs.repo : null;
      const branches = refs && Array.isArray(refs.branches) ? refs.branches : [];
      const currentBranch = repo && !repo.detached && typeof repo.branch === 'string' ? repo.branch : null;
      const headShort = repo && typeof repo.headShort === 'string' ? repo.headShort : '';
      const label = currentBranch || (headShort ? `${tr('branch.detached')} ${headShort}` : '');
      const visible = Boolean(repo && branches.length > 1 && label);

      const placeMenu = React.useCallback(() => {
        const el = buttonRef.current;
        if (!el || typeof window === 'undefined') return;
        const box = el.getBoundingClientRect();
        const width = Math.max(220, Math.min(300, Math.round(box.width + 130)));
        const left = Math.min(Math.max(8, Math.round(box.left)), Math.max(8, window.innerWidth - width - 8));
        const maxHeight = Math.max(140, Math.min(320, Math.round(box.top - 16)));
        setRect({ left, width, maxHeight, bottom: Math.max(8, Math.round(window.innerHeight - box.top + 6)) });
      }, []);

      React.useEffect(() => {
        if (!open) return undefined;
        placeMenu();
        const onScroll = () => placeMenu();
        const onResize = () => placeMenu();
        if (typeof window !== 'undefined') {
          window.addEventListener('scroll', onScroll, true);
          window.addEventListener('resize', onResize);
        }
        const onPointerDown = (event) => {
          const target = event.target;
          if (menuRef.current && menuRef.current.contains(target)) return;
          if (buttonRef.current && buttonRef.current.contains(target)) return;
          setOpen(false);
        };
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false);
        };
        if (typeof document !== 'undefined') {
          document.addEventListener('mousedown', onPointerDown, true);
          document.addEventListener('keydown', onKeyDown, true);
        }
        return () => {
          if (typeof window !== 'undefined') {
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onResize);
          }
          if (typeof document !== 'undefined') {
            document.removeEventListener('mousedown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown, true);
          }
        };
      }, [open, placeMenu]);

      React.useEffect(() => {
        if (!open) return undefined;
        const index = Math.max(0, branches.findIndex((item) => item && item.current === true));
        setActiveIndex(index);
        const timer = setTimeout(() => {
          const el = itemRefs.current[index];
          if (el && typeof el.focus === 'function') el.focus();
        }, 0);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [open]);

      const switchTo = React.useCallback(
        (branchName) => {
          if (!branchName || busy) return;
          if (branchName === currentBranch) {
            setOpen(false);
            return;
          }
          setBusy(true);
          setError(null);
          fetch(SWITCH_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ session: sessionId, cwd, branch: branchName }),
          })
            .then(async (response) => {
              const body = await response.json().catch(() => null);
              if (!body || body.ok !== true) {
                const message = body && body.error && body.error.message ? body.error.message : `HTTP ${response.status}`;
                throw new Error(message);
              }
              if (!mounted.current) return;
              setBusy(false);
              setOpen(false);
              setError(null);
              return loadRefs(null);
            })
            .catch((failure) => {
              if (!mounted.current) return;
              setBusy(false);
              setError(messageOf(failure));
            });
        },
        [busy, currentBranch, sessionId, cwd, loadRefs],
      );

      const toggleMenu = () => {
        if (busy) return;
        setOpen((value) => !value);
        setError(null);
        if (!open) loadRefs(null).catch(() => {});
      };

      const openGraph = () => {
        setOpen(false);
        try {
          if (sidebarRightService) sidebarRightService.openTab(TAB_KIND);
        } catch {
          /* no on-screen session surface: nothing to open */
        }
      };

      const onMenuKeyDown = (event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const delta = event.key === 'ArrowDown' ? 1 : -1;
          const next = Math.min(branches.length - 1, Math.max(0, activeIndex + delta));
          setActiveIndex(next);
          const el = itemRefs.current[next];
          if (el && typeof el.focus === 'function') el.focus();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const item = branches[activeIndex];
          if (item) switchTo(item.name);
        }
      };

      if (!visible) return null;

      const chevron = h(
        'svg',
        { viewBox: '0 0 12 12', width: 10, height: 10, 'aria-hidden': true, focusable: false, className: 'ggb-caret' },
        h('path', {
          d: 'M3 4.5 6 7.5 9 4.5',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': 1.5,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );

      const control = h(
        'button',
        {
          ref: buttonRef,
          type: 'button',
          className: `ggb-btn${busy ? ' is-busy' : ''}`,
          'aria-haspopup': 'listbox',
          'aria-expanded': open ? 'true' : 'false',
          'aria-label': tr('branch.control', { branch: label }),
          title: tr('branch.control', { branch: label }),
          onClick: toggleMenu,
        },
        gitMark(14),
        h('span', { className: 'ggb-name' }, label),
        chevron,
      );

      const menuContent = open
        ? h(
            'div',
            {
              ref: menuRef,
              className: 'ggb-menu',
              role: 'listbox',
              'aria-label': tr('branch.menu'),
              style: rect
                ? { position: 'fixed', left: rect.left, bottom: rect.bottom, width: rect.width, maxHeight: rect.maxHeight }
                : { position: 'fixed', left: 8, bottom: 8, width: 260 },
              onKeyDown: onMenuKeyDown,
            },
            h(
              'div',
              { className: 'ggb-menu-head' },
              h('span', null, tr('branch.menu')),
              h('span', { className: 'ggb-menu-count' }, tr('branch.count', { count: branches.length })),
            ),
            error ? h('div', { className: 'ggb-error', role: 'alert' }, tr('branch.failed', { message: error })) : null,
            h(
              'div',
              { className: 'ggb-list' },
              branches.map((item, index) =>
                h(
                  'button',
                  {
                    key: item.name,
                    ref: (el) => {
                      itemRefs.current[index] = el;
                    },
                    type: 'button',
                    role: 'option',
                    'aria-selected': item.name === currentBranch ? 'true' : 'false',
                    className: `ggb-item${item.name === currentBranch ? ' is-current' : ''}`,
                    tabIndex: -1,
                    disabled: busy,
                    title: item.name,
                    onClick: () => switchTo(item.name),
                  },
                  h('span', { className: 'ggb-check', 'aria-hidden': true }, item.name === currentBranch ? '✓' : ''),
                  h('span', { className: 'ggb-item-name' }, item.name),
                  item.short ? h('span', { className: 'ggb-item-sha' }, item.short) : null,
                ),
              ),
            ),
            busy ? h('div', { className: 'ggb-busy' }, tr('branch.switching')) : null,
            h(
              'div',
              { className: 'ggb-menu-foot' },
              h('button', { type: 'button', className: 'ggb-link', onClick: openGraph }, tr('branch.openGraph')),
            ),
          )
        : null;

      const canPortal = typeof document !== 'undefined' && document.body && ReactDOM && typeof ReactDOM.createPortal === 'function';
      return h(
        React.Fragment,
        null,
        h('style', { key: 'ggb-style' }, COMPOSER_CSS),
        control,
        menuContent ? (canPortal ? ReactDOM.createPortal(menuContent, document.body) : menuContent) : null,
      );
    }

    // ─── Body ────────────────────────────────────────────────────────────────

    function GitGraphBody(props) {
      const sessionId = props && props.sessionId;
      const useSessions = props && props.useSessions;
      const useTabInfo = props && props.useTabInfo;
      const info = typeof useTabInfo === 'function' ? useTabInfo() : null;
      const visible = info && info.tab ? info.tab.visible !== false : true;
      const actions = info && info.tab ? info.tab.actions : null;
      const cwd = typeof useSessions === 'function'
        ? useSessions((sessions) => (sessions && sessions.byId ? sessions.byId[sessionId] && sessions.byId[sessionId].cwd : undefined))
        : undefined;

      const [, forceRender] = React.useState(0);
      React.useEffect(() => {
        if (!localeService || typeof localeService.subscribe !== 'function') return undefined;
        return localeService.subscribe(() => forceRender((value) => value + 1));
      }, []);

      const [state, setState] = React.useState({ phase: 'idle', data: null, error: null, at: 0, refreshing: false });
      const [selected, setSelected] = React.useState(null);
      const mounted = React.useRef(true);
      React.useEffect(() => {
        mounted.current = true;
        return () => {
          mounted.current = false;
        };
      }, []);

      const load = React.useCallback(
        async (signal) => {
          if (!sessionId && !cwd) {
            setState((current) => ({ ...current, phase: 'no_session', refreshing: false, error: null }));
            return;
          }
          setState((current) => ({ ...current, refreshing: true }));
          try {
            const data = await readRepository(sessionId, cwd, signal);
            if (!mounted.current) return;
            setState({ phase: 'ready', data, error: null, at: Date.now(), refreshing: false });
          } catch (error) {
            if (!mounted.current) return;
            if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
              setState((current) => ({ ...current, refreshing: false }));
              return;
            }
            setState((current) => ({ ...current, phase: current.data ? current.phase : 'error', error: messageOf(error), refreshing: false }));
          }
        },
        [sessionId, cwd],
      );

      React.useEffect(() => {
        let disposed = false;
        let timer = null;
        let controller = null;
        setSelected(null);
        const schedule = () => {
          timer = setTimeout(tick, POLL_MS);
        };
        const tick = async () => {
          if (disposed) return;
          const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
          if (!hidden && visible) {
            controller = new AbortController();
            await load(controller.signal);
          }
          if (!disposed) schedule();
        };
        tick();
        return () => {
          disposed = true;
          if (timer) clearTimeout(timer);
          if (controller) controller.abort();
        };
      }, [load, visible]);

      const data = state.data;
      const repo = data ? data.repo : null;
      const changes = data && data.changes ? data.changes : { items: [], counts: {} };
      const commits = data && Array.isArray(data.commits) ? data.commits : [];
      const branches = data && Array.isArray(data.branches) ? data.branches : [];
      const graph = React.useMemo(() => buildGraph(commits), [commits]);
      const headHash = repo ? repo.head : null;
      const selectedCommit = selected ? commits.find((commit) => commit.hash === selected) || null : null;

      const head = data && data.at ? new Date(data.at).getTime() : state.at;

      // Header pieces -------------------------------------------------------
      const header = (() => {
        if (!repo) return null;
        const sync = [];
        if (repo.ahead > 0) sync.push(h('span', { key: 'ahead', className: 'gg-sync gg-sync--ahead', title: tr('head.ahead', { count: repo.ahead }) }, `↑${repo.ahead}`));
        if (repo.behind > 0) sync.push(h('span', { key: 'behind', className: 'gg-sync gg-sync--behind', title: tr('head.behind', { count: repo.behind }) }, `↓${repo.behind}`));
        return h(
          'header',
          { className: 'gg-head' },
          h(
            'div',
            { className: 'gg-head-main' },
            h('span', { className: 'gg-head-mark', 'aria-hidden': true }, gitMark(14)),
            h(
              'span',
              { className: 'gg-branch', title: repo.detached ? tr('head.detached') : repo.branch || '' },
              repo.detached ? tr('head.detached') : repo.branch || '—',
            ),
            h('span', { className: 'gg-repo', title: repo.root }, repo.name),
            sync.length ? h('span', { className: 'gg-sync-group' }, sync) : null,
            h(
              'button',
              {
                type: 'button',
                className: `gg-icon-btn${state.refreshing ? ' is-busy' : ''}`,
                onClick: () => {
                  load(null).catch(() => {});
                },
                'aria-label': tr('head.refresh'),
                title: `${tr('head.refresh')} · ${tr('head.auto', { seconds: POLL_MS / 1000 })}`,
              },
              refreshMark(14),
            ),
          ),
          h(
            'div',
            { className: 'gg-head-meta' },
            repo.headShort ? h('code', { className: 'gg-sha', title: repo.head }, repo.headShort) : null,
            h('span', { className: 'gg-updated', title: tr('head.auto', { seconds: POLL_MS / 1000 }) }, tr('head.updated', { time: clockTime(head) })),
          ),
        );
      })();

      // Changes -------------------------------------------------------------
      const changeGroups = (() => {
        const groups = { conflicts: [], staged: [], unstaged: [], untracked: [] };
        for (const change of changes.items || []) {
          if (change.kind === 'conflicted') groups.conflicts.push(change);
          else if (change.kind === 'untracked') groups.untracked.push(change);
          else if (change.staged) groups.staged.push(change);
          else if (change.unstaged) groups.unstaged.push(change);
        }
        return groups;
      })();
      const groupOrder = [
        ['conflicts', 'changes.conflicts'],
        ['staged', 'changes.staged'],
        ['unstaged', 'changes.unstaged'],
        ['untracked', 'changes.untracked'],
      ];
      const totalChanges = (changes.items || []).length;
      let renderedChanges = 0;
      const changeList = [];
      if (totalChanges === 0) {
        changeList.push(h('div', { key: 'clean', className: 'gg-changes-clean' }, tr('changes.clean')));
      } else {
        for (const [key, labelKey] of groupOrder) {
          const entries = changeGroups[key];
          if (!entries.length) continue;
          const remaining = MAX_CHANGE_ROWS - renderedChanges;
          if (remaining <= 0) break;
          const shown = entries.slice(0, remaining);
          renderedChanges += shown.length;
          changeList.push(
            h(
              'div',
              { className: 'gg-group', key },
              h(
                'div',
                { className: 'gg-group-head' },
                h('span', { className: 'gg-group-label' }, tr(labelKey)),
                h('span', { className: 'gg-group-count' }, String(entries.length)),
              ),
              shown.map((change, index) =>
                h(ChangeRow, { key: `${change.path}:${change.code}:${index}`, change, sessionId, actions }),
              ),
            ),
          );
        }
        const hidden = totalChanges - renderedChanges;
        if (hidden > 0) changeList.push(h('div', { key: 'more', className: 'gg-changes-more' }, tr('changes.more', { count: hidden })));
      }

      // History -------------------------------------------------------------
      const historyHead = repo
        ? h(
            'div',
            { className: 'gg-section-head' },
            h('span', { className: 'gg-section-title' }, tr('history.title')),
            h(
              'span',
              { className: 'gg-section-meta' },
              commits.length ? tr('history.count', { count: commits.length }) : tr('history.empty'),
              branches.length ? ` · ${tr('history.branches', { count: branches.length })}` : '',
            ),
          )
        : null;

      const graphBody = commits.length
        ? h(
            'div',
            { className: 'gg-history-body' },
            h(
              'div',
              { className: 'gg-graph', style: { width: graph.width } },
              h(
                'svg',
                { width: graph.width, height: graph.height, 'aria-hidden': true, focusable: false, className: 'gg-graph-svg' },
                graph.edges.map((edge, index) =>
                  h('path', {
                    key: `e${index}`,
                    d: edgePath(edge, graph.height),
                    fill: 'none',
                    stroke: LANE_COLORS[((edge.color % LANE_COLORS.length) + LANE_COLORS.length) % LANE_COLORS.length],
                    'stroke-width': 1.6,
                    'stroke-linecap': 'round',
                    'opacity': edge.dangling ? 0.4 : 1,
                  }),
                ),
                graph.rows.map((row, rowIndex) => {
                  const color = LANE_COLORS[((row.lane % LANE_COLORS.length) + LANE_COLORS.length) % LANE_COLORS.length];
                  const x = laneX(row.lane);
                  const y = rowIndex * ROW_HEIGHT + ROW_HEIGHT / 2;
                  const merge = (row.commit.parents || []).length > 1;
                  const isHead = Boolean(headHash && row.commit.hash === headHash);
                  return h(
                    'g',
                    { key: row.commit.hash },
                    isHead
                      ? h('circle', { cx: x, cy: y, r: 6.2, fill: 'none', stroke: 'var(--dsw-alias-brand-primary)', 'stroke-width': 1.3 })
                      : null,
                    merge
                      ? h('circle', { cx: x, cy: y, r: 3.1, fill: 'var(--dsw-alias-bg-base)', stroke: color, 'stroke-width': 1.8 })
                      : h('circle', { cx: x, cy: y, r: 3.1, fill: color }),
                  );
                }),
              ),
            ),
            h(
              'div',
              { className: 'gg-commits' },
              graph.rows.map((row) =>
                h(CommitRow, {
                  key: row.commit.hash,
                  row,
                  selected: selected === row.commit.hash,
                  onSelect: setSelected,
                  headHash,
                }),
              ),
            ),
          )
        : h('div', { className: 'gg-history-empty' }, repo && repo.unborn ? tr('state.unborn') : tr('history.empty'));

      // Root ----------------------------------------------------------------
      if (!repo) {
        let screen = null;
        if (state.phase === 'no_session') screen = h(EmptyState, { title: tr('state.noSession') });
        else if (state.phase === 'error') {
          screen = h(EmptyState, {
            title: tr('state.error', { message: state.error || '' }),
            error: true,
            onRetry: () => load(null).catch(() => {}),
          });
        } else if (state.data && state.data.reason === 'not_a_repository') {
          screen = h(EmptyState, {
            title: tr('state.notRepo.title'),
            hint: tr('state.notRepo.hint', { path: state.data.directory || cwd || '' }),
            path: state.data.directory || cwd || '',
          });
        } else {
          screen = h('div', { className: 'gg-empty' }, h('div', { className: 'gg-empty-title' }, tr('state.loading')));
        }
        return h('div', { className: 'gg-root', 'data-plugin': 'git-graph' }, h('style', null, CSS), screen);
      }

      return h(
        'div',
        { className: 'gg-root', 'data-plugin': 'git-graph' },
        h('style', null, CSS),
        header,
        h(
          'div',
          { className: 'gg-scroll' },
          state.error
            ? h('div', { className: 'gg-banner' }, tr('state.error', { message: state.error }))
            : null,
          h(
            'section',
            { className: 'gg-section gg-section--changes', 'aria-label': tr('changes.title') },
            h(
              'div',
              { className: 'gg-section-head' },
              h('span', { className: 'gg-section-title' }, tr('changes.title')),
              h('span', { className: 'gg-section-meta' }, totalChanges ? String(totalChanges) : ''),
            ),
            changeList,
          ),
          h(
            'section',
            { className: 'gg-section gg-section--history', 'aria-label': tr('history.title') },
            historyHead,
            selectedCommit ? h(CommitDetail, { commit: selectedCommit, onClose: () => setSelected(null) }) : null,
            graphBody,
            data && data.truncated ? h('div', { className: 'gg-history-more' }, tr('history.truncated', { count: commits.length })) : null,
          ),
        ),
      );
    }

    // ─── Styles ──────────────────────────────────────────────────────────────

    const MONO = "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

    const CSS = `
.gg-root {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  flex: auto;
  height: 100%;
  min-width: 0;
  min-height: 0;
  color: var(--dsw-alias-label-primary);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.45;
}
.gg-root *, .gg-root *::before, .gg-root *::after { box-sizing: border-box; }
.gg-head {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 12px 7px;
  border-bottom: .5px solid var(--dsw-alias-border-l3);
}
.gg-head-main { display: flex; align-items: center; gap: 6px; min-width: 0; }
.gg-head-mark { display: inline-flex; color: var(--dsw-alias-label-tertiary); flex: none; }
.gg-branch {
  flex: none;
  max-width: 46%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ${MONO};
  font-size: 11.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 5px;
  color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-fill-tertiary);
}
.gg-repo {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11.5px;
}
.gg-sync-group { display: inline-flex; gap: 4px; flex: none; }
.gg-sync {
  font-family: ${MONO};
  font-size: 10.5px;
  padding: 0 4px;
  border-radius: 4px;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-fill-tertiary);
}
.gg-sync--behind { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); }
.gg-head-meta { display: flex; align-items: center; gap: 8px; min-width: 0; }
.gg-sha {
  font-family: ${MONO};
  font-size: 10.5px;
  color: var(--dsw-alias-label-quaternary);
  letter-spacing: 0.02em;
}
.gg-updated {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-quaternary);
  font-size: 10.5px;
  text-align: right;
}
.gg-icon-btn {
  flex: none;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: none;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.gg-icon-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.gg-icon-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.gg-icon-btn.is-busy svg { animation: gg-spin 900ms linear infinite; }
@keyframes gg-spin { to { transform: rotate(360deg); } }
.gg-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}
.gg-banner {
  margin: 8px 12px 0;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-state-error-primary);
  color: var(--dsw-alias-label-primary);
  font-size: 11.5px;
  word-break: break-word;
}
.gg-section { padding-bottom: 8px; }
.gg-section--history { border-top: .5px solid var(--dsw-alias-border-l3); }
.gg-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px 4px;
}
.gg-section-title { font-weight: 600; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.gg-section-meta {
  font-size: 10.5px;
  color: var(--dsw-alias-label-quaternary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.gg-group { padding-top: 2px; }
.gg-group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px 1px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 10.5px;
}
.gg-group-count { font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-quaternary); }
.gg-change {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  align-items: center;
  gap: 4px;
  width: 100%;
  padding: 2px 12px;
  border: 0;
  border-radius: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
}
.gg-change.is-clickable { cursor: pointer; }
.gg-change.is-clickable:hover { background: var(--dsw-alias-interactive-bg-hover); }
.gg-change:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.gg-change-code {
  font-family: ${MONO};
  font-size: 10px;
  font-weight: 700;
  text-align: center;
  letter-spacing: 0.01em;
}
.gg-change-code--success { color: var(--dsw-alias-state-success-primary); }
.gg-change-code--warn { color: var(--dsw-alias-state-warn-primary); }
.gg-change-code--danger { color: var(--dsw-alias-state-error-primary); }
.gg-change-code--brand { color: var(--dsw-alias-brand-primary); }
.gg-change-code--muted { color: var(--dsw-alias-label-tertiary); }
.gg-path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gg-path-dir { color: var(--dsw-alias-label-quaternary); }
.gg-path-name { color: var(--dsw-alias-label-primary); }
.gg-changes-clean, .gg-changes-more, .gg-history-more, .gg-history-empty {
  padding: 4px 12px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11.5px;
}
.gg-history-more, .gg-history-empty { padding: 8px 12px 12px; }
.gg-detail {
  margin: 6px 12px 8px;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
}
.gg-detail-head { display: flex; align-items: flex-start; gap: 8px; }
.gg-detail-subject {
  flex: 1 1 auto;
  min-width: 0;
  font-weight: 600;
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.gg-detail-facts {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 2px 10px;
  margin: 8px 0 0;
  font-size: 11.5px;
}
.gg-detail-facts dt { color: var(--dsw-alias-label-tertiary); }
.gg-detail-facts dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.gg-detail-parents, .gg-detail-refs { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.gg-detail-hash {
  font-family: ${MONO};
  font-size: 10.5px;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--dsw-alias-fill-tertiary);
  color: var(--dsw-alias-label-secondary);
}
.gg-detail-hash--full { padding: 0; background: none; overflow-wrap: anywhere; }
.gg-detail-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  font-size: 10.5px;
  color: var(--dsw-alias-label-quaternary);
}
.gg-copy {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  padding: 2px 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 5px;
  background: none;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 10.5px;
  cursor: pointer;
}
.gg-copy:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.gg-copy:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.gg-history-body { display: flex; align-items: flex-start; }
.gg-graph { flex: none; position: relative; }
.gg-graph-svg { display: block; }
.gg-commits { flex: 1 1 auto; min-width: 0; }
.gg-commit {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 0 10px 0 4px;
  border: 0;
  border-radius: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.gg-commit:hover { background: var(--dsw-alias-interactive-bg-hover); }
.gg-commit:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.gg-commit.is-selected { background: var(--dsw-alias-interactive-bg-active); }
.gg-commit-subject {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}
.gg-commit.is-head .gg-commit-subject { font-weight: 600; }
.gg-commit-refs { display: inline-flex; gap: 3px; flex: 0 1 auto; min-width: 0; overflow: hidden; }
.gg-ref {
  flex: none;
  max-width: 88px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ${MONO};
  font-size: 9.5px;
  line-height: 1;
  padding: 2px 4px;
  border-radius: 4px;
  background: var(--dsw-alias-fill-tertiary);
  color: var(--dsw-alias-label-secondary);
}
.gg-ref--head { color: var(--dsw-alias-brand-primary); font-weight: 600; }
.gg-ref--remote { color: var(--dsw-alias-label-tertiary); }
.gg-ref--tag { color: var(--dsw-alias-state-warn-primary); }
.gg-commit-time {
  flex: none;
  font-size: 10px;
  color: var(--dsw-alias-label-quaternary);
  font-variant-numeric: tabular-nums;
}
.gg-empty { display: flex; flex-direction: column; gap: 6px; padding: 20px 16px; color: var(--dsw-alias-label-secondary); }
.gg-empty-title { color: var(--dsw-alias-label-primary); font-weight: 600; font-size: 12.5px; }
.gg-empty-hint { font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.gg-empty-path {
  font-family: ${MONO};
  font-size: 10.5px;
  color: var(--dsw-alias-label-quaternary);
  overflow-wrap: anywhere;
}
.gg-retry {
  align-self: flex-start;
  margin-top: 4px;
  padding: 3px 9px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  background: none;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.gg-retry:hover { background: var(--dsw-alias-interactive-bg-hover); }
.gg-retry:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
@container (max-width: 300px) {
  .gg-commit-time { display: none; }
  .gg-commit-refs { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .gg-icon-btn.is-busy svg { animation: none; }
}
`;

    const COMPOSER_CSS = `
.ggb-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
  max-width: 190px;
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 6px);
  background: none;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.ggb-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.ggb-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.ggb-btn > svg { flex: none; }
.ggb-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ${MONO};
}
.ggb-btn.is-busy .ggb-caret { animation: ggb-spin 900ms linear infinite; }
.ggb-menu {
  z-index: 10000;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 10px;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  box-shadow: 0 12px 32px -12px color-mix(in srgb, var(--dsw-alias-label-inverted, #000) 45%, transparent);
}
.ggb-menu-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex: none;
  padding: 8px 10px 6px;
  border-bottom: .5px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
}
.ggb-menu-count { font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-quaternary); }
.ggb-list { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 4px; }
.ggb-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 8px;
  border: 0;
  border-radius: 6px;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.ggb-item:hover { background: var(--dsw-alias-interactive-bg-hover); }
.ggb-item:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.ggb-item.is-current { color: var(--dsw-alias-brand-primary); }
.ggb-item:disabled { cursor: progress; opacity: .6; }
.ggb-check { flex: none; width: 11px; text-align: center; font-size: 11px; color: var(--dsw-alias-brand-primary); }
.ggb-item-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ${MONO};
  font-size: 11.5px;
}
.ggb-item-sha { flex: none; font-family: ${MONO}; font-size: 10px; color: var(--dsw-alias-label-quaternary); }
.ggb-error {
  flex: none;
  margin: 6px 8px 0;
  padding: 5px 7px;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 6px;
  color: var(--dsw-alias-label-primary);
  font-size: 11.5px;
  overflow-wrap: anywhere;
}
.ggb-busy { flex: none; padding: 5px 10px; color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.ggb-menu-foot { flex: none; border-top: .5px solid var(--dsw-alias-border-l1); padding: 4px; }
.ggb-link {
  width: 100%;
  padding: 5px 8px;
  border: 0;
  border-radius: 6px;
  background: none;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.ggb-link:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.ggb-link:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
@keyframes ggb-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .ggb-btn.is-busy .ggb-caret { animation: none; }
}
`;

    // ─── Registration ────────────────────────────────────────────────────────

    function GitMarkIcon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 16;
      return gitMark(size, props && props.className);
    }

    function definition() {
      return {
        id: TAB_ID,
        kind: TAB_KIND,
        priority: 'extension',
        title: () => tr('type.title'),
        guide: [
          {
            id: 'graph',
            order: 35,
            title: () => tr('guide.title'),
            description: () => tr('guide.description'),
            icon: GitMarkIcon,
          },
        ],
      };
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        localeService = ctx.get('locale');
        if (localeService) {
          try {
            translate = localeService.bind(NS);
          } catch {
            translate = (key) => key;
          }
          try {
            ctx.effect(() => localeService.register(NS, { zh: ZH, en: EN }), 'git-graph: dictionaries');
          } catch {
            /* an older locale service without dictionary registration */
          }
        }

        ctx.inject(['sidebarRightTabs'], (inner) => {
          inner.effect(() => inner.sidebarRightTabs.register(definition()), 'git-graph: tab type');
        });

        ctx.inject(['sidebarRight'], (inner) => {
          sidebarRightService = inner.sidebarRight;
          inner.effect(
            () => () => {
              sidebarRightService = null;
            },
            'git-graph: sidebar service',
          );
        });

        ctx.inject(['slots'], (inner) => {
          inner.effect(
            () =>
              inner.slots.inject('sidebar.right.pane.tab', () =>
                inner.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID, locale: NS }, GitGraphBody),
              ),
            'git-graph: tab body',
          );
          inner.effect(
            () =>
              inner.slots.inject('conversation.input.left', () =>
                inner.slots.register(
                  { name: 'conversation.input.left', id: 'git-branch', order: 20, locale: NS },
                  BranchControl,
                ),
              ),
            'git-graph: composer branch control',
          );
        });
      },
    };
  },
});
