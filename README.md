# Personal Board

每个标签页有独立的 MCP 会话。绘制和图标搜索在本机完成，服务只监听本机回环地址。

## 服务器项目

在局域网页面左侧输入服务器访问密钥，点击「连接」。浏览器会记住密钥和最近一次选择的项目。点击「服务器项目」旁的加号创建项目，或在下拉列表中切换项目。每个项目对应服务器根目录下的一个文件夹，每张画板对应一个 `.board.json` 文件。在服务器上直接创建目录后，可点击「刷新项目」重新扫描。

点击「画板」右侧的 ＋ 新建画板，点击文件名打开画板。点击文件行末的垃圾桶并确认后，会永久删除对应的画板文件。编辑会自动保存，切换设备前等到保存完成，再从另一台设备打开画板。单个画板含附件最多 64 MB，适合单人轮流编辑。

部署时设置 `BOARD_WORKSPACE_ROOT` 为项目根目录，`BOARD_WORKSPACE_KEY_FILE` 为根目录外的随机访问密钥文件路径（至少 20 个字符）。两项配置齐全后启用服务器项目。mini 使用 `~/whimsical/` 和 `~/.config/whimsical-board/access-key`。

## Bug 看板

选择服务器项目后，在侧栏「画板」下方的「Bug 看板」分组中切换看板。点击 ＋ 新增看板，点击行尾的垃圾桶并确认可永久删除看板及其中的记录。原有问题会自动归入「默认看板」。新建 Bug 时提供标题、描述或附件中的任意一项即可，也可粘贴 cURL。留空的标题由描述或首个附件名生成。截图可直接粘贴到描述框，也可拖入或选择截图、日志等附件。每个项目的记录与附件保存在项目目录的 `.bugs.sqlite`，关闭网页后仍可领取。

「看板」按状态分为四列，每列默认显示 5 条，点击「展示更多」可再看 5 条。「列表」按状态分组，点击组名可折叠。点击卡片或列表行在右侧查看详情，窄屏下详情占满内容区。↑ 和 ↓ 切换问题，Esc 关闭详情。切换视图保留搜索、筛选和当前问题。

点击看板右上角的 MCP 状态，复制当前看板的监听指令，发给对应代码仓库中已连接本服务 MCP 的 Codex 会话。可用 `list_bug_boards` 查询看板编号，在工具调用中传入 `board` 指定看板，省略时按整个项目处理。主会话持续监听，领取后立即分派给标题为「#编号 问题标题」的独立 Codex 会话，并继续等待下一条。每个工作会话沿用该问题的领取标识，从最新的 `origin/master` 或 `origin/main` 新建独立 worktree，优先跟随远端默认分支。此流程需要 Codex 支持创建独立会话和 worktree。使用 mini 服务时，客户端须连接 mini 上的 MCP，可通过 SSH 本地端口转发访问。

会话用 `wait_for_bug` 按优先级和提交顺序等待，用 `claim_bug` 领取，再用 `update_bug` 回写。每次写入都带上最新的 `version`。可用 `list_bugs` 和 `get_bug` 查询记录。回归通过后，会话提交 `status=done`、`passed=true` 和 `tests`，看板自动归档到「已完成」。缺少信息时提交 `blocked`，测试人员补充后重新排队。会话中断时，可在详情中取消领取，原会话的旧版本写入会被拒绝。

## 本地文件夹工作区

1. 在桌面版 Chrome 或 Edge 中通过 localhost 打开本地画布，点击左上角「项目工作区」里的「打开本地文件夹」，选择文件夹并允许读写。
2. 侧栏列出该目录第一层的 `.board.json` 文件。点击「画板」右侧的 ＋ 新建画板，点击文件行末的垃圾桶并确认后永久删除该文件。
3. 编辑提交后自动写入文件，也可按 Ctrl+S 或 ⌘S 保存。看到「已保存」后即可关闭页面。下次打开时重新选择文件夹和画板。

画板文件包含元素、本地附件、编辑模式和演示顺序。侧栏显示文件名，双击顶部标题可以单独修改画板标题。外部修改引发保存冲突时，按 Ctrl+Shift+S 或 ⌘⇧S 将当前内容存为新文件。侧栏刷新按钮可重新扫描文件列表。

首次绘制后点击顶部「保存画板」将未命名画布保存为文件。切换画板会重置撤销记录。

## 启动

已构建的项目在根目录运行 `npm start`，然后打开 [本地画布](http://127.0.0.1:4173/)。右上角的星光按钮显示 MCP 连接状态、地址和当前会话 ID。

首次安装需要 Node.js 22.18 或更高版本及 npm。安装后可以离线使用。

```sh
npm ci
npm run build
npm start
```

开发时运行 `npm run dev`，回归测试运行 `npm test`。需要更换端口时可用 `BOARD_PORT=5180 npm start`，客户端也要使用相同端口。

## 在 Codex 中使用

在 Mac 上安装依赖后，从仓库根目录构建并安装本地插件。

```sh
npm run build:plugin
codex plugin marketplace add "$PWD"
codex plugin add personal-board@personal-board-local
```

在 Codex 新对话中选择 **Personal Board**，例如：

> 用 Personal Board 新建画布，画一个提交、审核、通过或退回的流程图，给两条分支标上结果，再检查 PNG 预览。

插件首次调用时会复用或启动本机服务。插件专用的 `open_board` 在默认浏览器中新建标签页并返回会话 ID。继续编辑时可指定“当前画布”或提供右上角星光菜单中的会话 ID。插件启动的服务会在所有画布关闭且空闲 5 分钟后退出。

## AE 接入

支持 Streamable HTTP 的 MCP 客户端可以直接添加 `http://127.0.0.1:4173/mcp`。下方是使用 `mcpServers` 格式的配置示例。

```json
{
  "mcpServers": {
    "board": {
      "url": "http://127.0.0.1:4173/mcp"
    }
  }
}
```

使用 stdio 的客户端采用以下配置，把示例目录换成项目的绝对路径。保留上面的本地服务和画布标签页，stdio 进程将操作转给同一个本地服务。

```json
{
  "mcpServers": {
    "board": {
      "command": "node",
      "args": ["/path/to/whimsical_fan/server.mjs", "--stdio"]
    }
  }
}
```

给 AE 的指令示例

> 先用 list_boards 找到当前画布，再用 get_board 读取已有对象。在现有内容下方用 draw_diagram 画一个“提交 → 审核 → 通过或退回”的流程图，给两条分支标上结果。用 snapshot 检查文字和连线有无重叠，必要时调整。

调用 `draw_diagram` 的参数示例

```json
{
  "layout": "LR",
  "nodes": [
    { "id": "submit", "type": "pill", "text": "提交" },
    { "id": "review", "type": "diamond", "text": "审核通过？" },
    { "id": "accept", "type": "rectangle", "text": "发布", "stroke": "#49c5b6" },
    { "id": "revise", "type": "rectangle", "text": "修改", "stroke": "#ff995d" }
  ],
  "edges": [
    { "from": "submit", "to": "review" },
    { "from": "review", "to": "accept", "text": "是" },
    { "from": "review", "to": "revise", "text": "否" }
  ]
}
```

| 操作 | MCP 工具 |
| --- | --- |
| 查看会话、选择区、视口和对象 | `list_boards`、`get_board` |
| 创建图及对象、添加连线 | `draw_diagram`、`create_items`、`connect` |
| 编辑、删除和批量事务 | `update_items`、`delete_items`、`batch_edit` |
| 布局、分组、图层、选中、缩放 | `arrange`、`set_view` |
| 撤销或重做 | `history` |
| 生成 PNG、查本地图标 | `snapshot`、`search_icons` |
| Mermaid 转换 | `import_mermaid`、`export_mermaid` |

- 默认目标是最近聚焦的画布。打开多块画布时，把 `list_boards` 返回的 `session` 传给后续调用。重新打开画布或重启服务后重新查询会话。
- `get_board` 支持 `ids`、`query` 和 `compact`。写操作可传当前 `revision`，版本冲突时先重读。拖动中或文本尚在编辑时，结束当前操作再重试写入。
- 对象坐标 `x`、`y` 指画布中的左上角，尺寸为 `w`、`h`。节点 ID 在同一画布中唯一。连线可绑定 ID、坐标或 `{"id":"table1","cell":[0,1],"side":"right"}`，表格行列从 0 开始。
- `batch_edit` 按 `items`、`edges`、`updates`、`remove` 的顺序执行，一组修改可一次撤销。网页和 MCP 共用最近 150 步编辑历史。
- Mermaid 导入生成可编辑图元。复杂嵌套、特殊样式和布局可能有差异。导出以流程图或时序图表达对象关系。PNG 预览的长边上限为 4096 像素。

## 常用操作

| 场景 | 操作 |
| --- | --- |
| 搜索命令、查找对象 | `⌘ K` 或 `/`、`⌘ F` |
| 平移和缩放 | 空格拖动，触控板双指移动或捏合，`⌘` 加滚轮 |
| 适配内容、适配选区、原始大小 | 图表模式下按 `1`、`2`、`0` |
| 矩形、菱形、连线、便签、文本、表格 | `R`、`D`、`C`、`N`、`T`、`E` |
| 快速添加 | 点击对象边缘蓝点，或 `⌥` 加方向键。拖动蓝点可连接其他对象 |
| 脑图 | `M` 创建，`Tab` 加子节点，`Enter` 加同级，拖到其他节点上换父级 |
| 线框、卡片 | `W` 切换线框，`⇧ C` 进入卡片模式，左上角切回图表 |
| 画笔 | `H` 画笔，`⇧ H` 荧光笔，绘图工具内 `E` 橡皮擦、`S` 套索 |
| 组件 | `⌘ ⌥ K` 创建，`⌘ D` 生成实例，点击紫色名称改名或返回主组件 |
| 表格 | 双击单元格编辑，`Tab` 换格，按住 `⇧` 扩选。拖动边缘加号增减多行或多列 |
| 演示 | 选中对象后从更多菜单选择 Wrap in section，右上角 Present 调整顺序、跳过或播放 |
| 导入 | 粘贴 Markdown、网页表格、CSV、TSV、Mermaid 或带语言名的代码围栏。拖放本地媒体到画布 |
