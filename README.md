# Roundtable

**English** · [简体中文](README.zh-CN.md)　|　[Quick start](#quick-start) · [Photo walk example](#plan-a-photo-walk) · [Workflows](#workflows) · [Installation guide for AI assistants](#installation-guide-for-ai-assistants)

Ask Claude or GPT a question, compare their answers side by side, or connect their work on a canvas. Roundtable runs on your Mac and uses your existing Claude Code and Codex sign-ins.

> **Personal use only. Commercial use is strictly prohibited.** This includes work, client projects and internal use by organizations. See the [license](LICENSE).

![Council setup with Claude as host, GPT as a participant and one round selected](docs/screenshots/council.png)

In this example, two assistants answer once and the host summarizes their advice. The estimate below the question shows **three calls** before you press **Send**.

## Quick start

Roundtable has been tested on macOS. You need Node.js 20 or later and a signed-in command-line tool for each assistant you want to use. **Direct** works with one assistant. **Council** needs at least two.

1. Install [Node.js](https://nodejs.org/). For Claude, install [Claude Code](https://code.claude.com/docs/en/setup) and run `claude auth login`. For GPT, sign in with ChatGPT using [Codex](https://developers.openai.com/codex/cli) or the CLI bundled with the ChatGPT desktop app.
2. [Download the ZIP](https://github.com/Sparta-FrontEnder/roundtable/archive/refs/heads/main.zip) and unzip it. Double-click `start.command` or run `npm start` in the project folder. No `npm install` step is needed.
3. Open [localhost:4317](http://localhost:4317). Check the assistant indicators in the sidebar. Use the menu in the upper right to switch between **English** and **简体中文**. The browser remembers your choice.

Close the Terminal window that started the server to stop it. Double-click `start.command` to launch it again.

### Prefer help with setup?

Paste this into a desktop assistant that can run commands on your Mac.

```text
Please install and start Roundtable on this Mac for my personal use.
Read the “Installation guide for AI assistants” in the README at
https://github.com/Sparta-FrontEnder/roundtable before you begin.
Check what is already installed. Guide me through sign-in and any approvals.
Never ask for passwords, verification codes, tokens or API keys.
Open the local page and verify which assistants are available.
```

## Plan a photo walk

### Get a quick answer

Choose **Direct**, select GPT or Claude, then choose the reasoning level next to its name. For a short question, start with **Medium**. Here, GPT suggests three phone shots for a rainy evening.

![Direct mode showing a three-shot guide, GPT reasoning level, file permissions and connected tools](docs/screenshots/direct.png)

### Compare two plans

Choose **Council**. Select a host and participants. For one round, set both round controls to **1**. Leave **Refine my question** off to send the prompt directly. Turn it on if you want the host to draft a brief for you to review before selecting **Start discussion**.

> Should our first neighborhood photo walk follow a fixed route or let people wander? We have 60 minutes, 12 beginners and one host. Suggest a simple plan in English, under 100 words.

Open each assistant’s response below the summary. Both suggest a fixed route. GPT leaves 45 minutes for the walk, while Claude reserves more time for introductions and sharing. Use **Ask GPT** or **Ask Claude** to follow up privately within that conversation.

![GPT and Claude propose different schedules for the same hour, with a follow-up box under each response](docs/screenshots/compare.png)

### Make the decision

The host’s recommendation appears in blue. The yellow panel shows where the answers differ. Choose a proposal, or enter your own timing and click **Save decision**.

To get a revised answer, click **Discuss again with my replies**. The host passes your choices and notes to the assistants. Notes can include uncertainty or your real goal. The assistants reconsider for one more round, and the host writes a new summary. The previous summary stays available for comparison.

![The host recommends three stops and presents the two timing options for a decision](docs/screenshots/decision.png)

## Workflows

Open **Workflows** and choose **New workflow** to start from scratch. Drag an assistant onto the canvas, describe the task, then connect its right-hand dot to the next task. Each task receives the results of the tasks feeding into it.

![Mockup to Figma workflow with two connected tasks, approval controls and a shared brief](docs/screenshots/workflow.png)

The bundled **Mockup to Figma** example asks GPT to make a mockup, pauses for approval, then hands it to Claude to build an editable file. The second step requires Figma MCP configured in Claude Code. The screenshot shows the setup before the workflow runs.

- Enable **Wait for my approval** to review or revise an output before the next step begins.
- Add a **Reviewer** to refine the brief and check each result. The reviewer can request up to two automatic revisions per task.
- Move, resize or collapse the side panel. Use **View result** to inspect an individual task. Custom workflows are saved under `data/flows/`.

## Settings and usage

| Setting | What it controls |
| --- | --- |
| Model and reasoning | Claude offers Opus, Sonnet, Haiku and Fable where available. GPT uses GPT-6.3-Astra. Both start at Medium. Higher levels may take longer and use more quota. Ultra can delegate work. |
| Saved preferences | The browser remembers your settings for new messages and follow-ups. A running discussion or workflow keeps its original settings on retry. Tasks and reviewers can override the defaults. |
| Context | The percentage shows how full the conversation is. At 85%, Roundtable requests compaction. If needed, it carries earlier context into a new session. Check your provider for account usage. |
| Activity | Claude may show a reasoning summary. GPT can show progress updates. Availability depends on the CLI. |
| Calls | Two assistants discussing a question for 2–5 rounds with refinement enabled can use 8–16 calls. Check the estimate before sending. |

### When an assistant needs more detail

A question card can appear during a direct chat, a discussion, a follow-up or a workflow task. Choose an option, type a reply or attach a file, then select **Continue**. Select **Skip and let the assistant decide** to proceed without more input. For image generation, request changes after the image appears.

### Files and tools

- **Project folder.** Choose the folder before starting a chat: **Choose folder** opens the macOS picker, where you can also create a new one. Once a chat has started, click the project path to open it in Finder. Assistants can read it. Direct chats and workflow tasks can optionally edit files. With no folder selected, the workspace is `data/workspace/`. Claude can edit files, while GPT can also run sandboxed commands. Council discussions do not edit project files.
- **Attachments.** Use **Attach**, drag a file, paste a screenshot or enter a path. For folders, enter the path. Images, PDFs, Word, modern Excel, PowerPoint, text and code are supported up to 50 MB per file. Scanned PDFs use up to 10 pages. Some conversions, including iPhone photos and legacy Word, require macOS. Legacy `.xls`, audio and video are unsupported.
- **Connected tools.** Connect a service in [Claude](https://claude.ai/customize/connectors) or [ChatGPT](https://chatgpt.com/apps), then open **Tools → Connect Gmail or other services → Check again**. Select only the tools needed. For connected account services, Claude asks before sending or changing anything. GPT has read-only access.
- **Chrome.** Only Claude supports browser control here. It requires the Claude Chrome extension. Review each request before selecting **Allow once**. Only one task can use Chrome at a time.

### Accounts, data and updates

Roundtable launches the official CLIs with your accounts and uses your quota. It does not collect your login tokens or share subscriptions. GPT requires ChatGPT sign-in. If needed, run `codex login`, select ChatGPT and refresh. Roundtable prefers the desktop CLI. Set `ROUNDTABLE_CODEX_BIN` to select a different executable. Without selected MCP tools, GPT runs with the user config disabled.

Keep the server on localhost. Conversations, images and uploaded copies are stored under `data/`. Selected assistants receive the prompt and relevant attachment contents. Hover over a conversation and click **×** to permanently delete the chat and its associated local copies. Back up `data/` before replacing the application files during an update. Stop the old instance and launch the new version with the same data folder.

Review [Claude Code legal and compliance information](https://code.claude.com/docs/en/legal-and-compliance) and [OpenAI’s terms](https://openai.com/policies/terms-of-use/) before using a subscription through a third-party interface. Check the terms for your account and intended use. Roundtable is independent of Anthropic and OpenAI. Product names belong to their respective owners.

## Installation guide for AI assistants

<details>
<summary>Expand the macOS checklist</summary>

Check existing installations first. Skip working components and avoid upgrades. Do not use `sudo`, change `~/.claude` or `~/.codex`, or read or request credentials. The user completes sign-in in their browser. Keep the server local and respect the [personal-use license](LICENSE).

1. Run `uname -s`. macOS returns `Darwin`. Explain the untested status of other platforms before proceeding.
2. Run `node -v`. For a missing or older installation, use `brew install node` if Homebrew is present, or guide the user through the [macOS installer](https://nodejs.org/). Verify Node.js 20 or later.
3. Check the requested assistants. For Claude Code, use the commands below. If the account is signed out, have the user run `claude auth login` in Terminal.

```bash
export PATH="$HOME/.local/bin:$PATH"
claude --version || curl -fsSL https://claude.ai/install.sh | bash
claude auth status
```

4. For Codex, look for the desktop CLI or a PATH installation.

```bash
CODEX="$(ls -d /Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex \
  /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex 2>/dev/null | head -1)"
CODEX="${CODEX:-$(command -v codex)}"
if [ -n "$CODEX" ]; then "$CODEX" login status; fi
```

If missing, follow the [CLI installation guide](https://developers.openai.com/codex/cli) and check again. Look for `Logged in using ChatGPT`. If needed, give the user the executable’s full path and ask them to run `"<path>" login` and choose ChatGPT.

5. Check `~/Documents/roundtable` before downloading. Preserve existing files. For a new installation, run the following commands.

```bash
cd ~/Documents && test ! -e roundtable && test ! -e roundtable-main \
  && test ! -e roundtable.zip \
  && curl -fL https://github.com/Sparta-FrontEnder/roundtable/archive/refs/heads/main.zip -o roundtable.zip \
  && unzip -q roundtable.zip && mv roundtable-main roundtable
```

6. Run `open ~/Documents/roundtable/start.command`. If port 4317 is occupied, identify the existing process. Leave unrelated services running and use `PORT=4318 npm start` in the project directory.
7. Check `curl -s http://localhost:4317/api/setup` on the chosen port. For each requested provider, check `found`, `loggedIn` and any `hint`. Resolve sign-in prompts with the user and refresh.
8. Show the user the local URL, how to reopen the app with `start.command`, and how to send a first **Direct** message. Explain the extra calls used by Council.

</details>

## Development and credits

Roundtable is an early release (0.1.0), previously called Dual AI Council. See the [development plan](docs/PLAN.md) and [image generation test](docs/STEP1-image-test.md) in Chinese. Run `npm test` to check the project. To add a provider, implement the interface in [src/adapters/index.js](src/adapters/index.js) alongside [claude.js](src/adapters/claude.js).

The [Roundtable Personal Use License](LICENSE) permits private modifications and free redistribution for personal use with the license and required notices included. The source is available under a noncommercial license.

The app serves [GSAP](https://gsap.com), [Phosphor Icons](https://phosphoricons.com) and [Geist](https://vercel.com/font) from `public/`. The roundtable artwork was AI-generated. See [third-party licenses](THIRD-PARTY-LICENSES.md).
