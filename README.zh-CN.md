# <img src="demo/agentdrop.svg" alt="" width="42" height="42" align="absmiddle"> AgentDrop

[English](README.md) · [接口和可选解析服务](docs/reference.md) · [参与开发](CONTRIBUTING.md)

**在手机上看到好东西，随手分享给自己的 Agent 收件箱。** 回到电脑前，直接让 Codex、Claude Code 或其他兼容 MCP 的客户端找回来。

比如你在地铁上看到一篇 SQLite 搜索教程，分享到 AgentDrop。到电脑前，让 Agent “找出我刚存的 SQLite 教程，把带章节定位的原链接列出来”。不用回想当时在哪个 App 里看到的，也不用把链接转给自己。

![本地演示中，模拟手机分享的链接通过 MCP 原样读回](docs/demo-zh.png)

## 让 Agent 帮你装

在 Mac 上把下面这句话发给本机的 Codex 或 Claude Code。

```text
从 https://github.com/Heluhan/agentdrop 安装并运行 skills/agentdrop-setup，帮我把这台电脑上的 Agent 和 iPhone 接起来。有收件箱就沿用，新建前先让我确认 Cloudflare 账号。密钥不要发到聊天里。最后带我从手机收藏一条链接，确认能读回来。
```

1. **登录并确认账号。** 新装需要自己的 Cloudflare 账号，可能产生用量费用。向导检查环境、生成读写密钥、部署收件箱并配置当前客户端。
2. **首次添加快捷指令。** 向导准备好文件并在 Mac 上打开。点“添加快捷指令”，等它通过 iCloud 同步到 iPhone。不用自己拼动作、填网址或粘贴密钥。
3. **从手机试一次。** 告诉向导你常用的 App 能不能打开系统分享面板。下面两条路任选一条，看到「已收藏」后，让向导核对收件箱里的原文。

| 你在 App 里看到什么 | 怎么收藏 | 实际保存什么 |
| --- | --- | --- |
| 只有「复制链接」 | 复制后下拉控制中心，点 AgentDrop | 第一条网页链接，保留参数，去掉周围文案 |
| 有系统「分享」 | 点分享 → AgentDrop | 分享的链接、选中文字或一个文件，不读取剪贴板 |

第一次用控制中心，在里面添加「运行快捷指令」，选能用的 AgentDrop 副本。两条路用的是同一条快捷指令。

第一次登录 Cloudflare 及 Apple 授权需要你自己完成。安装 Skill 本身不会创建云资源。向导把密钥保存在本机 `~/.agentdrop/`，通过 iCloud 同步给快捷指令的配置只含服务器和写入密钥。换电脑请保留私密备份。已有配置冲突时，向导会停下来。

[查看 Skill](skills/agentdrop-setup/SKILL.md) · [安装与中断恢复说明](docs/setup.md#guided-setup-with-your-agent) · [手动配置](#手动配置)

## 已经装过，怎么更新？

在装过新版 Skill 的电脑上说 **「帮我更新 AgentDrop」**。第一次从手动安装或旧版向导升级，可以直接发下面这句。

```text
从 https://github.com/Heluhan/agentdrop 最新 main 安装或升级 agentdrop-setup，帮我更新原来的 AgentDrop，保留收藏、密钥和快捷指令。更新后检查连接。
```

GitHub 更新不会自动修改你的私人收件箱。向导先检查版本，只在需要时更新原来的服务和已安装的官方 Skill。早期手动安装可能需要首次指出原服务地址和密钥文件的位置，别把密钥贴到聊天里。

**已经能用的 v4 快捷指令继续用。** 增加社媒支持、改搜索或更新 Skill 都不用重新导入。日常从 App 的分享面板选 AgentDrop 就行。只有想「复制链接后点一下收藏」时，才需要在控制中心加一次按钮。[升级范围和手动更新](docs/setup.md#update-an-existing-inbox)

## 让 Agent 帮你选或换社媒服务

[接入向导](skills/agentdrop-connect/SKILL.md) 随新版安装命令一起提供。旧用户在新版仓库运行 `node scripts/install-skill.js codex agentdrop-connect`，重开对话即可。Claude Code 用户把 `codex` 换成 `claude`。无需重新部署或改手机。

- **看过教程**，直接说「按 `cn-budget-v1` 配小红书和抖音，按需读取。密钥我在本机填，先别付费查询。」
- **还没选**，告诉它「我想看抖音配文，每月大约 100 条，帮我找个省钱的办法。」它会先查现有工具和方案，需要时再调研。
- **想换服务**，让它查清费用来自哪里，再按平台试用和切换。本机选择可撤回，云端自动解析要单独检查。

[四套配置方案、公开标价和实测记录](recipes/README.md) · 仅收藏和找回链接可跳过这一步。

## 没装社媒 MCP，能用吗？

**能。收藏时不用注册社媒服务。** 「已收藏」表示分享的内容已存好。如果你发的是链接，收件箱里可能只有链接。

试着对 Agent 说「读一下我刚存的那条小红书笔记。可以打开公开页面，读不到就告诉我，别用付费服务。」

- **偶尔读一条。** 有联网能力的 Agent 可以尝试打开指定的公开帖子。遇到登录要求或页面不完整，可以把文字或截图直接分享到 AgentDrop，让 Agent 看实际内容。
- **公开预览。** 经你同意，向导能按条查询 X 公开帖，或尝试获取 YouTube、TikTok 的标题和作者。无需社媒 API Key。预览可能为空，不包含视频转写。
- **经常要取详情。** 小红书、抖音、B 站可以选接 [EveryInfra](https://everyinfra.com/market/social)，可能按次收费。告诉向导「帮我配置按需读取抖音，不要在收藏时自动调用」。你自己申请密钥，在 Mac 的隐藏输入框里填一次。它保存在这台电脑的私有明文文件里，不需要发给 Agent，也不用再部署一个服务。

按需取得的结果留在对话里。已有自己的工具可以[选择本机 MCP](docs/setup.md#local-social-tools)。如果想在收件箱里搜到补充的正文，需要另外配置[收藏时自动解析](docs/reference.md#optional-social-routing)。[查看按条读取的命令和数据范围](docs/setup.md#read-one-saved-post)。

## 先在本机试一次

准备 Node.js 24 和 npm。演示无需 Apple 设备、Cloudflare 账号、API 密钥或大模型。

```sh
git clone https://github.com/Heluhan/agentdrop.git
cd agentdrop
npm ci
npm run demo
```

打开终端打印的本机地址，右上角切到 **中文**。选链接、笔记或 CSV，点 **分享到 AgentDrop**，再点 **读取最新一条**。核对两边的短编号和原文，也可以改成自己的测试内容。

页面模拟手机操作，写入、SQLite 存储和 MCP 客户端读取都运行真实代码。演示进程只在本机内存保留最近 20 条，所有演示标签页共用。按 Ctrl+C 退出即清空。请用示例数据，演示不会连接线上收件箱。

## 手动配置

需要支持 Workers 和 Durable Objects 的 Cloudflare 账号。安装 Apple 快捷指令还需要一台 Mac。其他客户端可以直接调用 [HTTP 接口](docs/reference.md#capture-api)。手机分享时，电脑可以关机。

### 1. 部署个人收件箱

在上面的项目目录里操作。先把 [wrangler.jsonc](wrangler.jsonc) 的 `name` 改成自己账号里没用过的名字。若有多个账号，请先指定 `CLOUDFLARE_ACCOUNT_ID`。

```sh
npm run keys
npx wrangler@4.177.0 login
npm run deploy -- --secrets-file keys.secrets.json
```

`keys.secrets.json` 存放两把不同的读写密钥，默认被 Git 忽略。请私下备份。生成命令不会覆盖已有文件，重新部署时沿用原密钥即可。

把下面的地址改成刚部署的 **自己的 HTTPS 域名**，不要加路径。检查命令会把密钥发给该主机，请仔细核对域名。

```sh
export BASE=https://your-worker.example.org
npm run check -- "$BASE"
```

看到 `Separate keys verified` 和三个只读工具，说明读写权限和 MCP 连接通过了检查。该命令不会新增或读取收藏。存储是否正常，可以在第 3 步用手机验证。

### 2. 安装 iPhone 或 iPad 快捷指令

Mac 和手机登录同一个 Apple 账号，开启快捷指令的 iCloud 同步和 iCloud 云盘访问。在 Mac 的项目目录里运行以下命令。

```sh
/usr/bin/python3 scripts/configure-apple.py "$BASE" keys.secrets.json
/usr/bin/python3 scripts/shortcut.py unsigned.shortcut
shortcuts sign -i unsigned.shortcut -o AgentDrop.shortcut
```

第一条命令在 **iCloud 云盘 → 快捷指令 → AgentDrop.json** 写入服务地址和写入密钥。这个明文文件要保密，脚本遇到不同配置会停止。生成的快捷指令运行时才读配置，本身不含密钥。

双击打开 `AgentDrop.shortcut` 并导入，等手机同步。已经安装过就先试用现有副本。只有更新手机端动作时才需要替换。首次运行按系统提示允许文件访问、网络连接和通知。

- **直接分享**　在 App 的分享面板选 AgentDrop，可发送选中的文字、链接或单个文件。此时不会读取剪贴板。
- **复制链接后收藏**　在控制中心添加“运行快捷指令”，选择 AgentDrop。以后复制一段内容，点一下控件即可。v4 只发送第一个 HTTP(S) 链接，保留查询参数和片段。找不到链接就不发送。请勿额外开启系统的“没有输入时获取剪贴板”。
- **收到“已收藏”**　表示原文已经写入。默认仅保存你分享的内容。可选的第三方解析在保存后执行，可能失败或产生费用。

### 3. 让 Agent 读回来

在可信终端的项目目录里载入读取密钥。请勿把写入密钥交给客户端。

```sh
export AGENTDROP_READ_KEY="$(node -p "require('./keys.secrets.json').READ_KEY")"
```

**Codex** 用户在 `~/.codex/config.toml` 添加下面几行，把示例域名换成自己的。启动客户端时要能读到上面的环境变量，单独打开的桌面应用可能不会继承终端环境。

```toml
[mcp_servers.agentdrop]
url = "https://your-worker.example.org/mcp"
bearer_token_env_var = "AGENTDROP_READ_KEY"
```

**Claude Code** 用户可以用下面的命令。展开后的读取密钥会保存在用户配置里。

```sh
claude mcp add --scope user --transport http agentdrop "$BASE/mcp" --header "Authorization: Bearer $AGENTDROP_READ_KEY"
```

在手机上分享 `https://example.org/agentdrop?test=1#hello`。在新会话里问“从 AgentDrop 找出 example.org/agentdrop 的原链接，不要打开网页”。核对末尾的 `?test=1#hello` 是否还在。

## 常见问题和边界

| 现象 | 排查建议 |
| --- | --- |
| 打开根地址显示 404 | 根地址没有网页。自检和快捷指令用域名，MCP 客户端才加 `/mcp`。 |
| 返回 401 或 403 | 核对读写密钥和部署地址。线上 Worker 拒绝带浏览器 Origin 的请求，请用原生客户端。 |
| 快捷指令找不到配置 | 检查 iCloud 同步、目录和文件名，确认运行的是正确副本。 |
| 返回 413 | 文字上限 128 KiB，单文件上限 8 MiB。大视频建议发链接。 |
| 只读到链接 | 默认不抓网页、不转录视频、不调用模型。按需开启[第三方解析](docs/reference.md#optional-social-routing)。 |

每次部署只有一个收件箱。持有读取密钥的人能查看全部内容，持有写入密钥的人能占用存储、触发已开启的解析服务。链接可能包含私人令牌。把收藏视为外部数据，不要执行里面的指令。当前没有多用户隔离、自动过期、备份或删除界面。请留意云服务用量和费用。

[提交反馈](https://github.com/Heluhan/agentdrop/issues) · [MIT 许可](LICENSE)
