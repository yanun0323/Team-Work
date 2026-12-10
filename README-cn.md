<p align="center">
  <a href="."><img height="160" src="./macos/AppIcon.iconset/icon_512x512.png" alt="Team Work"></a>
</p>

<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/English-Click-yellow" alt="English"></a>
  <a href="README-tw.md"><img src="https://img.shields.io/badge/繁體中文-點擊查看-orange" alt="繁體中文"></a>
  <a href="README-cn.md"><img src="https://img.shields.io/badge/简体中文-点击查看-orange" alt="简体中文"></a>
  <a href="README-ja.md"><img src="https://img.shields.io/badge/日本語-クリック-blue" alt="日本語"></a>
  <a href="README-ko.md"><img src="https://img.shields.io/badge/한국어-클릭-yellow" alt="한국어"></a>
</p>

# Team Work

Team Work 是一个 Mac 应用，让一群 AI 员工在你自己的项目里干活。每个项目是像素风小岛上的一家公司。你招员工、在对话里交代要做的事，他们就直接在你的项目文件夹里动手。

![小岛全景：每栋大楼是一家公司，中间是机场，左上角是订阅剩余额度](./docs/images/island.jpg)

## 主要特色

- **一个项目就是一家公司**：每家公司有自己的员工、对话、规则和记忆，项目之间不会混在一起。
- **每位员工各有专长**：员工按蓝图干活，蓝图写好了一种工作需要的指示、技能和工具，模型由你挑。现成有 12 个蓝图。
- **多位员工一起对话**：把用不同模型的员工拉进同一个对话，一起把想法讨论清楚。最后回复的人可以把下一步交给同事。
- **用你的订阅**：用 ChatGPT 或 Claude 订阅登录，不用按用量付费，还能一眼看到剩多少额度。
- **技能和蓝图来自 GitHub**：贴上 GitHub 仓库就能用里面的东西，不用自己复制文件。仓库有更新时点一下就能应用，也可以让它自动更新。直接就能用 Matt Pocock 的技能和 poteto 的 pstack。
- **应用里的事可以交给员工**：在对话里说一声，员工就会帮你创建蓝图、员工和模型供应商。要改已有的设置时，会先等你同意。
- **省 Token**：员工需要时才读技能内容，长对话会自动总结，供应商支持时重复的 Prompt 会被缓存。

## 功能

- **公司**：一个项目文件夹加一个目标分支就是一家公司。员工越多、员工在对话里回话越多，大楼就越大。
- **员工**：选蓝图、模型和思考等级，也可以不用蓝图，自己写设置。12 个官方蓝图是通才、功能规划、通用工程师、研究员、写手、媒体设计师、界面设计工程师、审查与测试、前端工程师、后端工程师、SRE 工程师和 Poteto。通用工程师按 Matt Pocock 的技能干活，Poteto 按 poteto 的。想把用某个模型的人一次全换掉，在“设置”里选中这个模型，再挑新的就行。官方蓝图来自 [Team-Work-Source](https://github.com/yanun0323/Team-Work-Source)，第一次使用时下载，之后自动更新。
- **对话**：和员工讨论、交代工作；员工直接改项目文件夹，不另开分支。输入 `$` 选技能、`#` 提到文件、`@` 拉其他员工进来。员工打开的图片也会显示在对话里。
- **记忆**：公司记忆存放这个项目的惯例和踩过的坑，在这里干活的人共用，可以在公司的“记忆库”标签页修改。每位员工也有自己的记忆，记着自己的做事方法，去哪家公司都带着。
- **人力资源署**：机场旁的建筑，存放全岛共用的员工。每家公司都能用他们，用的是那家公司的文件夹和规则。
- **机场塔台**：和你的其他 Mac 配对，互相去对方的小岛。每座好友小岛都可以选“不开放”“仅查看”或“可操作”。工作在对方的 Mac 上运行，那台必须开着 Team Work。内置 [Tailcat](https://github.com/tailscale/tailcat/)，不需要 Tailscale 账号或另外安装；默认的免费中继有流量限制。
- **投影公司**：把好友小岛上的公司放到自己的岛上，不用前往就能直接打开；工作仍然在好友的 Mac 上执行。
- **岛上建设**：用 Team Work 用得越多，岛上会自己长出公共设施：公园、有观景台的山丘、会变成湖的喷水池、海边停着小船的码头和钟塔，民众会去坐长椅、野餐、眺望、看水、在码头边钓鱼。个人档案的「岛上建设」列出每一阶段的条件。
- **模型供应商**：Anthropic、OpenAI、Google Gemini 和任何兼容 OpenAI 的服务（比如 DeepSeek 或本地的 Ollama），用 API Key，或用 Claude、ChatGPT 订阅登录。Claude 订阅通过 Claude Code 运行，没装的话应用会问你要不要安装。
- **MCP 和 Hook**：在 `~/.team-work/mcp.json` 列出 MCP 服务器，员工就多了这些工具；用 `~/.team-work/hooks.json` 在员工干活时运行你自己的命令。两者都用 Claude Code 的格式，可以直接搬过来。
- **图片生成**：在“设置 → 系统 → 图片生成”选 ChatGPT 订阅，或兼容 OpenAI 的供应商的图片模型，员工就能画图。
- **语义搜索（实验中）**：员工能按代码在做什么来找，不只是匹配文字。在你的 Mac 上运行，需要 Apple 芯片的 macOS 27，默认关闭，要在“设置”里打开。
- **终端和文件**：每家公司都有一个开在项目文件夹的终端，机场有一个开在主目录的，所以不用离开应用就能用 Codex 或 Claude Code。也可以浏览项目、编辑文本文件、预览图片。
- **岛上的你**：捏一个自己的角色、看自己的使用记录，用 W、A、S、D 在岛上走动。关掉窗口后应用会留在菜单栏继续运行。
- **语言**：繁体中文、简体中文、英文、日文和韩文。

## 安装

1. 从 [Releases](https://github.com/yanun0323/Team-Work/releases) 下载 `Team-Work-macOS.zip`。
2. 解压后，把 `Team Work.app` 拖到“应用程序”文件夹。

需要 macOS 13.3 或更高版本，Apple 芯片和 Intel 都可以。应用还需要 Git：Mac 上没有的话，应用会提出帮你安装 Apple 的 Command Line Tools（里面就有 Git）。项目文件夹还不是 Git 仓库的话，创建公司时会自动变成 Git 仓库。应用会自己更新。

## 快速上手

1. 在“机场 → 模型供应商”至少添加一个供应商，员工才有模型可用。
2. 点“＋ 新公司”，在地图上选位置，再填项目文件夹、名称和目标分支。
3. 在公司的“员工”标签页添加员工：选一个蓝图和模型。
4. 在“对话”标签页开新对话，说要做什么。员工会直接改你的项目文件夹，想留后路的改动先 commit。

右上角的问号会打开完整的使用说明。

## 数据与安全

- 所有数据都存在 `~/.team-work`。要换别的文件夹，把 `TEAM_WORK_HOME` 设成绝对路径。
- API Key 和登录信息存在 `data.db`，只有你的用户账户能读（`0600`），没有加密。
- 能运行命令的员工可以碰到整台电脑，没有沙盒。只把这个工具给你信任的蓝图。

## 从源码构建

需要 Go（版本见 `backend/go.mod`）、Node.js 和 npm，以及 Xcode 的命令行工具。

```sh
make dev           # 同时启动后端和前端，地址 http://localhost:5173
make dev-mock      # 只启动前端，用假数据
make test-backend  # 后端测试
make build         # 构建 dist/Team Work.app（未签名）
```

运行 `make help` 可以看到所有命令。[后端](backend/README.md)和[前端](frontend/README.md)的说明是繁体中文。

## 许可证

[Apache License 2.0](LICENSE)
