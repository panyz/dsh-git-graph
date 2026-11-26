# Git 图谱 · DSH Git Graph

一个装进 DeepSeek Harness（DSH）Web 界面右侧栏的 Git 可视化插件：打开当前会话工作区的仓库，一屏看清**提交图谱、分支与同步状态、工作区改动**。

A DeepSeek Harness Web plugin that adds a right-sidebar **Git graph** tab for the current workspace: a drawn commit graph with lane curves, branch/remote/tag refs, the working tree grouped by stage area, and one-click details for any commit.

## 功能

- **右侧栏入口**：右侧栏引导页里多一张「Git 图谱」卡片，点开即在该栏打开图谱页签。
- **仓库状态**：当前分支（或游离 `HEAD`）、上游 `↑待推送 / ↓待拉取`、`HEAD` 短哈希、最近刷新时间。
- **工作区改动**：按「冲突 / 已暂存 / 未暂存 / 未跟踪」分组，每行带 porcelain 状态字母（`M` `A` `D` `R` `?` `U` …）；点击文件在右侧栏打开文件预览。
- **提交图谱**：按拓扑顺序绘制泳道曲线，分支/合并/交叉一目了然；合并提交画空心点，`HEAD` 加品牌色圆环；引用胶囊区分 `HEAD`、本地分支、远程分支、标签；右侧显示相对时间。
- **提交详情**：点任意提交在上方展开作者、邮箱、完整时间、父提交、引用，并可复制完整哈希。
- **自动刷新**：页签可见时每 8 秒读取一次；也支持手动刷新；页签隐藏或窗口失焦时自动暂停。
- **非仓库工作区**：显示明确提示（当前目录、如何初始化），不会报错。
- **跟随主题**：颜色全部使用 DSH 主题 token，自动适配明暗主题与中英文界面；泳道配色为插件自有作图色，在两种主题下都保持可读。

## 界面位置

入口在右侧栏（会话右上角展开按钮）→ 引导页的「Git 图谱」卡片，打开后是新页签：

```
┌─ 右侧栏 · Git 图谱 ─────────────────────────────┐
│  main  rockets_workspace                 ↑1  [↻] │
│  d47ab7e · 14:20 更新                            │
├──────────────────────────────────────────────────┤
│  工作区改动                                   7  │
│    未暂存                                     5  │
│    M  .gitignore                                 │
│    M  AGENTS.md                                  │
│    未跟踪                                     2  │
│    ?  drafts/2026-11-26_suns-postgame/           │
│  提交历史               2 个提交 · 1 个分支      │
│    ●─╮ main  补充发布形态：原创文章 vs 贴图…      │
│    ●─╯ 初始人设 + 进化协议 + 经验库      2h ago  │
└──────────────────────────────────────────────────┘
```

## 安装

要求：DSH 的 Web profile（自带右侧栏 `@deepseek-ai/dsh-client-ui-sidebar-right`）。插件没有配置项，也不依赖额外服务。

```bash
# 1. 克隆到任意目录（示例：~/plugins）
git clone https://github.com/panyz/dsh-git-graph.git ~/plugins/dsh-git-graph
```

```text
# 2. 在 DSH 会话里让 Agent 执行插件管理器，把目录安装进当前 profile：
plugin_manager install_bundle target=/Users/you/plugins/dsh-git-graph
```

安装后刷新一次页面；之后在任意 git 工作区的会话里打开右侧栏即可看到「Git 图谱」。本地目录是 link 安装，`git pull` 后客户端改动会热更新，Host 改动需要重启 Harness。

卸载：设置 → 插件里禁用或移除 `dsh-git-graph`（等价于 `plugin_manager remove_bundle`）。

## 工作原理

| 半边 | 文件 | 职责 |
| --- | --- | --- |
| Host | `index.js` | 在 Harness Web 服务器上注册一个同源只读路由：`GET /dsh-git-graph/state?session=<id>&cwd=<path>`。目录优先由会话的 effective working directory 解析；回退的 `cwd` 必须位于已注册工作区或默认目录之内。只执行 `rev-parse` / `log` / `status` / `for-each-ref` 等读操作，返回 JSON。 |
| Client | `client.js` | 注册右侧栏页签类型 `git-graph`、引导页入口和页签主体；主体在可见时轮询上述路由，用提交的父列表在浏览器里计算泳道并绘制 SVG。 |

页签主体通过 DSH 的 slot 机制注册：类型定义走 `ctx.sidebarRightTabs.register()`，页面渲染走 `slots.inject('sidebar.right.pane.tab', …)` 的 `key = 包名`；因此它和 Files / Terminal / Browser 等内置页签共用同一套右侧栏导航、拆分、浮动与快捷键行为。

## 安全说明

- **只读**：不提交、不暂存、不拉取、不改工作区，只运行查询类 git 命令。
- **目录受限**：路由先按会话解析工作目录；查询参数里的路径只在已注册工作区内被接受，工作区外的一律拒绝。
- **不出本机**：返回内容只有分支名、提交元数据与改动文件路径，不含文件内容、不含凭据；数据只在本机 Harness 与浏览器之间流转。
- **无第三方依赖**：Host 只用 Node 内置模块，Client 只用浏览器模块表里的 React。

## 目录结构

```
dsh-git-graph/
├── package.json          # bundle 声明：dsh.bundle patch + dsh.client
├── cordis.patch.yml      # 插入 Host 行的 Loader patch
├── index.js              # Host：只读 git 状态路由
├── client.js             # Client：右侧栏页签 + 图谱渲染
├── locale/
│   ├── en.json           # 插件管理器标题/描述
│   └── zh.json
├── icon.svg              # 原创图标
├── LICENSE
└── README.md
```

## 验证状态

- Host 路由：正常仓库、非 git 目录、工作区外路径、缺少参数、错误方法（405）均已实测。
- 图谱泳道：用含分支与两次合并的临时仓库校验（3 条泳道、11 条边、无倒序/NaN），并在真实仓库上核对数据。
- 客户端：以假模块加载器 + 迷你 hook 运行时渲染真实路由数据，覆盖提交/改动行、详情展开收起、非仓库空态、错误态；线上 `/plugins` 分发的 bundle 与源码一致且可解析。
- 外观使用 DSH 主题 token 与宿主字号；不同主题/窄栏下的像素级观感请以你本机 Harness 为准。

## License

[MIT](LICENSE) © 2026 Joe Pan
