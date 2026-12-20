# Roundtable

> ## ⚠️ 仅供个人使用，严禁商用
>
> 只允许个人为自己学习、研究和兴趣使用。**严禁任何商业用途**：公司或机构使用（包括内部使用）、用于工作或接单、出售、收费部署、放进商业产品，都不允许。完整条款见 [LICENSE](LICENSE)。
>
> **Personal use only. Commercial use is strictly prohibited.** See [LICENSE](LICENSE).

一个对话框，同时用你电脑上的多个 AI 命令行（先支持 Claude Code 和 Codex，以后可加 Gemini、Grok 等）。（原名 Dual AI Council）

- **流水线**：在画布上把任务连起来，每个任务交给一家 AI，做完自动接力。比如 GPT 出图 → 你确认 → Claude 出设计稿。
- **会议室**：主持人先帮你梳理问题，点「开始思考」后几家 AI 各开一个聊天框，边想边显示，讨论几轮，最后给出「最终建议 / 分歧 / 共识 / 补充」，分歧由你拍板。之后可以点开任何一家接着单独问。也可以只问一家。

Roundtable 只是一层壳：它在后台启动你本机已登录的官方命令行，用的是你自己的账号和额度，不读取、不保存任何登录令牌。

## 安装：让 AI 帮你装（推荐）

不懂代码也没关系。你需要一台 Mac，以及：

- **Claude** 付费账号（Pro、Max 等，免费版不能用 Claude Code）
- **ChatGPT** 账号，套餐要能用 Codex（[查看套餐](https://learn.chatgpt.com/codex/pricing)）

打开一个能在你电脑上运行命令的 AI，比如 Claude 桌面版里的 Code，或者 ChatGPT 桌面版里的 Codex。把下面这段话整段复制给它：

```text
请帮我在这台 Mac 上安装并启动 Roundtable。我不懂代码，请用简单的中文，一步一步带我做。

项目地址：https://github.com/Sparta-FrontEnder/roundtable
请先读项目 README 里的「给 AI 的安装步骤」，严格照着做。

能自己做的你直接做；需要我登录、输入密码或点同意时，停下来告诉我具体点哪里。
不要问我要密码、验证码或 API Key。
全部检查通过、网页打开以后，再告诉我装好了。
```

网页版的 Claude 或 ChatGPT 聊天窗口碰不到你的电脑，只能教你怎么做，不能替你装。

**以后每次使用：** 双击「文稿」里 `roundtable` 文件夹中的 `start.command`，网页会自动打开。关掉弹出的终端窗口就停止了。

## 给 AI 的安装步骤

> 这一节写给帮用户安装的 AI。用户可能完全不懂代码。

**规则**

- 先检查，已经装好的就跳过，不要重装或升级。
- 不要用 `sudo`，不要修改 `~/.claude`、`~/.codex` 里的配置，不要读取或索要任何密码、令牌、API Key。
- 登录由用户本人在浏览器里完成。
- 不要把服务改成外网能访问。
- 用户如果要用于公司或赚钱，告诉对方许可证不允许，见 [LICENSE](LICENSE)。

**1. 检查电脑**

运行 `uname -s`，应为 `Darwin`。其他系统没有测试过，先告诉用户，再问要不要继续。

**2. Node.js 20 以上**

运行 `node -v`。没有或低于 20 时：有 Homebrew 就运行 `brew install node`；没有就请用户从 https://nodejs.org 下载 macOS 安装包，双击安装，完成后再检查一次。

**3. Claude Code**

```bash
export PATH="$HOME/.local/bin:$PATH"
claude --version || curl -fsSL https://claude.ai/install.sh | bash
claude auth status
```

最后一条退出码不是 0 就是没登录：请用户打开「终端」运行 `claude auth login`，在浏览器里登录。命令找不到时用完整路径 `~/.local/bin/claude`。

**4. Codex**

装了 ChatGPT 桌面版就自带，Roundtable 会自己找到，不在 PATH 里也没关系。先找一下：

```bash
CODEX="$(ls -d /Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex \
  /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex 2>/dev/null | head -1)"
CODEX="${CODEX:-$(command -v codex)}"
echo "$CODEX"; "$CODEX" login status
```

- 找不到：运行 `curl -fsSL https://chatgpt.com/codex/install.sh | sh`，再找一次。
- 要看到 `Logged in using ChatGPT` 才算好。否则把上面找到的完整路径告诉用户，请对方在「终端」运行 `"那个路径" login`，选择用 ChatGPT 登录。用 API Key 登录不行。

**5. 下载项目**

放到 `~/Documents/roundtable`。这个文件夹已经存在时不要覆盖，先看里面是什么。

```bash
cd ~/Documents && test ! -e roundtable \
  && curl -fL https://github.com/Sparta-FrontEnder/roundtable/archive/refs/heads/main.zip -o roundtable.zip \
  && unzip -q roundtable.zip && mv roundtable-main roundtable && rm roundtable.zip
```

不需要 `npm install`，没有其他依赖。

**6. 启动**

```bash
open ~/Documents/roundtable/start.command
```

它会打开一个终端窗口和网页。如果提示端口被占用，先看是谁在用，不要直接关掉用户的程序，可以换端口：`cd ~/Documents/roundtable && PORT=4318 npm start`。

**7. 检查**

```bash
curl -s http://localhost:4317/api/setup
```

`providers` 里 `claude` 和 `codex` 的 `found` 都应为 `true`，并且没有登录提示（`hint`）。有提示就照着处理，然后刷新网页。

**8. 交给用户**

告诉用户：网页地址是 http://localhost:4317 ；以后双击 `start.command` 启动；先用「单问」发一句“你好”试试；用的是自己账号的额度，开会会调用很多次 AI，更费额度。

**以后更新：** 重新下载一份，保留旧文件夹里的 `data/`（聊天记录和图片都在里面），其他文件换成新的，再重新启动。动手前先备份 `data/`。

## 自己动手装

目前只在 macOS 上测试过，Windows 和 Linux 没有测试。

1. 安装 [Node.js](https://nodejs.org) 20 以上。
2. 安装 [Claude Code](https://code.claude.com/docs/en/setup)，运行 `claude auth login` 登录。
3. 安装 ChatGPT 桌面版（自带 Codex）或 [Codex 命令行](https://developers.openai.com/codex/cli)，用 ChatGPT 登录。
4. 点本页上方绿色的 Code → Download ZIP，解压后在终端进入文件夹，运行 `npm start`。
5. 打开 http://localhost:4317 。

不用安装其他依赖。网页只能在本机打开。请不要把它开放到公网或给别人共用：它会用你的账号干活，还能读你的文件。

## 使用

选择 GPT 时，顶部显示「GPT · Codex 订阅」表示已确认本机 Codex 使用 ChatGPT 登录。单问、会议和流水线中的 GPT 任务都复用这个账号。登录检查失败时会停止请求。可运行 `codex login` 选择 ChatGPT 后刷新。对话百分比表示上下文占用，无法用它判断剩余订阅额度。

每家 AI 名字旁边可以直接选模型和思考强度，浏览器会记住。Claude 可选 Opus、Sonnet、Haiku、Fable，默认 Opus、Medium；GPT 固定使用 **GPT-6.3-Astra**（`gpt-6.3-astra`），默认强度 **Medium**。流程画布里每个任务和监工可以单独选，没选就跟着会议室里的。新消息和会议单独追问用当前选择，已发起的会议、流水线和重试保留原来的。强度越高越慢，也越费额度；Ultra 可能自动分派任务，消耗更多。

优先使用 ChatGPT 桌面版内置 CLI，可用 `ROUNDTABLE_CODEX_BIN` 指定 CLI。未选 MCP 时忽略用户配置，选择 MCP 时加载本机配置。

- 新建对话时可以填一个项目文件夹，几家 AI 都能读里面的文件。
- 单问和流水线任务可以打开「可以改项目文件」，也可以勾选要用的外接工具（MCP），默认都关。没填项目文件夹时，文件写在 `data/workspace/`。Claude 只能改文件，不能运行命令；GPT 在沙箱里改文件和运行命令。
- **Gmail、日历、云端硬盘等服务**：在 [Claude 的连接器页面](https://claude.ai/customize/connectors) 或 [ChatGPT 的应用页面](https://chatgpt.com/apps) 里登录连接，回来点「外接工具 → 添加 Gmail 等服务 → 重新检查」。Roundtable 不经手登录信息。Claude 查看内容可以直接做，发送、修改、删除要你点同意；GPT 只能查看。没勾选的服务两家都用不了。
- 「可以用 Chrome」只有 Claude 有，默认关，需要装好 Claude 的 Chrome 扩展。它每次操作网页前都会列出要做什么，你点「同意这一次」才会执行。同一时间只有一个任务能用 Chrome。
- 开会时把 AI 拖到「主持人」位置，设最少和最多讨论几轮。只会讨论，不会改文件。
- **附件**：点「附件」、拖进来、粘贴截图，或者在文字里直接写路径（文件和文件夹都行，文件夹只能写路径）。支持图片（含 iPhone 照片）、PDF（扫描件会转成图片，最多前 10 页）、Word、Excel、PPT、文字和代码文件，每个最多 50 MB。文件会复制一份到 `data/uploads/`，内容会发给你选的 AI。PDF、旧版 Word、iPhone 照片靠 macOS 自带的工具转换，其他系统上读不了。旧版 Excel（.xls）、音频和视频读不了。
- 一家 AI 的对话用到 85% 时会自动压缩，然后接着做；实在放不下就换到新对话，带上之前的内容。聊天框上能看到「对话已用百分之几」。
- 「思考过程」以各家命令行肯给的为准：Claude 给思考摘要（简单问题可能没有，有时是英文），GPT 给进度说明。
- 点「流程画布」画流水线：把 AI 拖到画布上，写任务简介，再从任务右边的圆点拉线到下一个任务。后面的任务等前面的做完，并拿到它的结果。
- 画布旁边的对话框可以放左边或右边，拖边线调宽度，也可以收起。
- 把 AI 拖到「监工」位置，它会先和你梳理需求，再检查每个任务，不合格就打回，最多自动打回两次。
- 自带的「出图 → 设计稿」需要 Claude Code 里配置好 Figma MCP。自己画的流程存在 `data/flows/`。
- 对话和图片存在本机的 `data/`。左边列表里鼠标移到会话上，点 × 删除，图片和附件副本会一起删，不能恢复。
- 程序更新后运行 `npm run restart` 重启。

## 加一家新的 AI

在 `src/adapters/` 里放一个新文件，照着 `claude.js` 写，接口说明在 `index.js` 开头。会议室和流水线不用改。

## 账号、额度和条款

- Roundtable 只启动你本机安装的官方命令行，每个人用自己的账号。它不提供登录，不读取、不保存登录令牌，也不转卖或共用额度。
- 会用掉你自己的额度。开一次会要调用很多次 AI，两家讨论 2 到 5 轮是 8 到 16 次。
- **用订阅账号前请自己看一遍官方条款。** 2026 年 12 月查看时，Anthropic 和 OpenAI 的公开文档都没有明确说，第三方本机界面能不能这样调用用户自己登录的命令行。Anthropic 建议第三方工具用 API Key，并保留限制第三方工具使用订阅的权利。规则可能随时变，风险由使用者自己承担。参考：[Claude Code 法律与合规](https://code.claude.com/docs/en/legal-and-compliance)、[OpenAI 使用条款](https://openai.com/policies/terms-of-use/)。
- 本项目是独立开发的，与 Anthropic、OpenAI 没有隶属、合作或背书关系。Claude、Claude Code、ChatGPT、GPT、Codex 等名称归各自的公司所有，这里只用来说明能接哪些工具。

## 状态

早期版本（0.1.0），可能有问题，也可能随时改动。

- [开发计划](docs/PLAN.md)
- [第 1 步：出图验证](docs/STEP1-image-test.md)

## 许可证

[Roundtable 个人使用许可证](LICENSE)：**仅供个人使用，严禁商用**。源码公开，可以自己修改，也可以免费分享给别人个人使用，但必须附上同一份许可证。因为禁止商用，它不属于通常所说的“开源许可证”，准确的说法是“源码公开”（source-available）。

## 网页里用到的素材

都放在 `public/`，不从外网加载：动画 [GSAP](https://gsap.com)（GSAP 标准免费许可）、图标 [Phosphor Icons](https://phosphoricons.com)（MIT）、英文字体 [Geist](https://vercel.com/font)（OFL）。首页的圆桌图由 AI 生成。第三方素材各按自己的许可，见 [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md)。
