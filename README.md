# Git 图谱 · DSH Git Graph

一个装进 DeepSeek Harness（DSH）Web 界面的 Git 可视化插件：右侧栏打开当前会话工作区的**提交图谱、分支与工作区改动**，聊天框工具行里还能直接看到当前分支并一键切换。

A DeepSeek Harness Web plugin that adds a right-sidebar **Git graph** tab for the current workspace — a drawn commit graph with refs, the working tree grouped by stage area, per-commit details — plus a **branch switcher** in the composer toolbar showing the current branch and letting you switch local branches in place.

## 功能

- **右侧栏入口**：右侧栏引导页里多一张「Git 图谱」卡片，点开即在该栏打开图谱页签。
- **聊天框分支切换**：聊天框工具行（权限右侧、模型左侧）显示当前分支；工作区存在多条本地分支时出现，点开列出全部本地分支（当前分支打勾），选中即切换，失败原因（如未提交改动会被覆盖）直接显示在菜单里。
- **仓库状态**：当前分支（或游离 `HEAD`）、上游 `↑待推送 / ↓待拉取`、`HEAD` 短哈希、最近刷新时间。
- **工作区改动**：按「冲突 / 已暂存 / 未暂存 / 未跟踪」分组，每行带 porcelain 状态字母（`M` `A` `D` `R` `?` `U` …）；点击文件在右侧栏打开文件预览。
- **提交图谱**：按拓扑顺序绘制泳道曲线，分支/合并/交叉一目了然；合并提交画空心点，`HEAD` 加品牌色圆环；引用胶囊区分 `HEAD`、本地分支、远程分支、标签；右侧显示相对时间。
- **提交详情**：点任意提交在上方展开作者、邮箱、完整时间、父提交、引用，并可复制完整哈希。
- **自动刷新**：图谱页签可见时每 8 秒读取一次；分支开关控件每 30 秒（及窗口重新聚焦、切换分支后）同步一次；页签隐藏时暂停。
- **非仓库工作区**：显示明确提示（当前目录、如何初始化），不会报错，也不显示分支开关。
- **跟随主题**：颜色全部使用 DSH 主题 token，自动适配明暗主题与中英文界面；泳道配色为插件自有作图色，在两种主题下都保持可读。

## 界面位置

右侧栏入口：会话右上角展开按钮 → 引导页的「Git 图谱」卡片，打开后是新页签。

聊天框入口：输入框下方的工具行，位于权限控件与模型选择器之间；仅当仓库存在 ≥2 条本地分支时出现。

```
                        ┌ 聊天输入框 ─────────────────────────────┐
                        │ …                                      │
                        │ [+] [权限] [⏸]  ⎇ main ▾   …  [模型 ▾] │
                        └────────────────────────────────────────┘
                                      │
                              ┌───────┴──────────────┐
                              │ 切换分支      3 个分支 │
                              │ ✓ main         abc1234 │
                              │   dev          def5678 │
                              │   feature/x    aaa1111 │
                              │ 在 Git 图谱中查看      │
                              └───────────────────────┘
```

图谱页签：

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

安装后刷新一次页面；之后在任意 git 工作区的会话里即可看到右侧栏入口和分支开关。本地目录是 link 安装，`git pull` 后客户端改动会热更新，Host 改动需要重启 Harness。

卸载：设置 → 插件里禁用或移除 `dsh-git-graph`（等价于 `plugin_manager remove_bundle`）。

切换分支会真实改变工作区；git 会在未提交改动会被覆盖时拒绝切换，插件把拒绝原因原样显示在菜单里。切走前请先提交或暂存。

## 工作原理

| 半边 | 文件 | 职责 |
| --- | --- | --- |
| Host（只读） | `index.js` | 在 Harness Web 服务器上注册同源只读路由 `GET /dsh-git-graph/state?session=<id>&cwd=<path>`：解析会话工作目录（回退的 `cwd` 必须位于已注册工作区/默认目录内），执行 `rev-parse` / `log` / `status` / `for-each-ref`，返回 JSON。 |
| Host（切换） | `actions.js` | 注册唯一写路由 `POST /dsh-git-graph/switch`（`{ session, cwd, branch }`）：目录解析规则与只读路由相同；要求 `application/json`；分支名必须等于一个已存在的本地 head；执行 `git switch <branch>`，把 git 的失败原因回传（409）。 |
| Client | `client.js` | 注册右侧栏页签类型 `git-graph` 与聊天框分支控件；页签可见时轮询只读路由并绘制 SVG 泳道；分支控件轮询轻量引用数据（`limit=1`），经 `POST /switch` 切换后立即刷新。 |

右侧栏页签通过 DSH slot 机制注册：类型定义走 `ctx.sidebarRightTabs.register()`，页面渲染走 `slots.inject('sidebar.right.pane.tab', …)` 的 `key = 包名`；分支控件注册进 `conversation.input.left`（列表 slot），因此与 Files / Terminal / Browser 以及权限、模型控件共用同一套导航与布局行为。

## 安全说明

- **只读为主**：查询类操作只运行 `rev-parse` / `log` / `status` / `for-each-ref`；唯一的写操作是显式点击分支菜单后的 `git switch`，不提交、不暂存、不拉取、不推送、不 `--force`。
- **目录受限**：两个路由都先按会话解析工作目录；查询参数里的路径只在已注册工作区内被接受，工作区外的一律拒绝。
- **参数受限**：切换目标必须是当前仓库真实存在的本地分支，选项样式的参数无从注入；请求必须是 `application/json`，跨站页面无法用简单表单触发。
- **不出本机**：返回内容只有分支名、提交元数据与改动文件路径，不含文件内容、不含凭据；数据只在本机 Harness 与浏览器之间流转。
- **无第三方依赖**：Host 只用 Node 内置模块，Client 只用浏览器模块表里的 React / ReactDOM。

## 目录结构

```
dsh-git-graph/
├── package.json          # bundle 声明：dsh.bundle patch + dsh.client
├── cordis.patch.yml      # 插入两个 Host 行（状态路由 / 切换路由）
├── index.js              # Host：只读 git 状态路由
├── actions.js            # Host：分支切换路由
├── client.js             # Client：右侧栏页签 + 图谱渲染 + 聊天框分支控件
├── locale/
│   ├── en.json           # 插件管理器标题/描述
│   └── zh.json
├── icon.svg              # 原创图标
├── LICENSE
└── README.md
```

## 验证状态

- Host 只读路由：正常仓库、非 git 目录、工作区外路径、缺少参数、错误方法（405）均已实测。
- Host 切换路由：切换成功 / 已在目标分支（`switched:false`）/ 未知分支（404）/ 工作区外（403）/ 非仓库（409）/ 非 JSON（415）/ 错误方法（405）/ 坏 JSON（400）/ 脏工作区冲突（409，回传 git 原文）均已实测，并已确认切回后工作区状态复原。
- 图谱泳道：用含分支与两次合并的临时仓库校验（3 条泳道、11 条边、无倒序/NaN），并在真实仓库上核对数据。
- 客户端：以假模块加载器 + 迷你 hook 运行时渲染真实路由数据，覆盖图谱页签的提交/改动行、详情展开收起、非仓库空态、错误态；分支控件覆盖注册、多分支显示、菜单开关、当前分支标记、切换请求体、切换成功、切换失败提示、单分支/非仓库隐藏。
- 外观使用 DSH 主题 token 与宿主字号；不同主题/窄栏下的像素级观感请以你本机 Harness 为准。

## License

[MIT](LICENSE) © 2026 Joe Pan
