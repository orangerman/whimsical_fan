# 部署

用户说“部署”时，默认通过 SSH 别名 `home-mini` 更新 mini 主机上已有的画板服务。局域网访问地址为 http://192.168.31.35:4173/ 。本机启动的预览服务仅用于开发验证。

- 发布根目录为 mini 上的 `~/.local/share/whimsical-board`。用户级 systemd 服务 `whimsical-board.service` 从 `current` 软链接指向的版本目录启动。沿用现有端口和监听配置，MCP 仅限 mini 本机访问。
- 用户要求推送并部署时，先推送到 GitHub 的 `origin/main` 并核对远端提交。用 `git archive` 打包目标提交，通过 `scp` 上传到 mini，解压到 `releases/<完整提交 SHA>`。同一版本已运行时直接验证，避免覆盖运行中的目录。
- 在 mini 的新版本目录运行 `npm ci --prefer-offline --no-audit --no-fund`、`npm test` 和 `npm run build`。全部成功后记录原 `current` 目标，用临时软链接和 `mv -Tf` 原子切换 `current`，再执行 `systemctl --user restart whimsical-board.service`。
- 用 `systemctl --user is-active whimsical-board.service` 检查状态，核对服务主进程的工作目录，并从局域网访问首页，确认加载的主脚本与新版本构建产物一致。切换后如服务启动失败或资源异常，切回原版本并重启验证。
