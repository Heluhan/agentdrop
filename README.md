# <img src="demo/agentdrop.svg" alt="" width="42" height="42" align="absmiddle"> AgentDrop

[中文](README.zh-CN.md) · [Self-host](docs/setup.md) · [API & providers](docs/reference.md) · [Contributing](CONTRIBUTING.md)

**A personal inbox for things you find on your phone and want to use in your coding agent.** Share a link, a note or a small file from iPhone or iPad. Later, ask Codex, Claude Code or another compatible MCP client to retrieve it.

> You find a SQLite search example on the train. Share it to AgentDrop. Back at your desk, ask “Find the SQLite link I saved and show me the exact URL, including the section.”

![Local demo showing a sample link saved in a phone panel and retrieved through inbox_list and inbox_read](docs/demo-en.png)

## Set up with Codex or Claude Code

On your Mac, paste this into your local coding agent.

```text
Install and run skills/agentdrop-setup from https://github.com/Heluhan/agentdrop for this client and my iPhone. Reuse my inbox if I have one. Show me the Cloudflare account before deploying. Keep keys out of chat. Help me verify one phone share.
```

You authorize Cloudflare, tap Add Shortcut once and share a test link. The agent prepares the shortcut with no actions to assemble or credentials to paste. The agent handles deployment, separate keys and read-only MCP configuration. [How setup works and what it changes](docs/setup.md#guided-setup-with-your-agent).

## Already installed?

Ask the current skill **“Update AgentDrop.”** If you set it up manually or have an older skill, paste this into your agent.

```text
Install or upgrade agentdrop-setup from the latest main at https://github.com/Heluhan/agentdrop and update my existing AgentDrop inbox. Keep my data, keys and shortcut. Verify the connection afterward.
```

A GitHub push leaves your self-hosted deployment alone. The skill checks what changed and updates the existing Worker and installed official skill as needed. On the first manual upgrade it may need the original Worker address and the location of your keys file. Never paste keys into chat.

**Keep your working v4 shortcut.** Routine Worker and skill updates take no phone steps. The Share Sheet works on its own. The Control Center button is optional for clipboard capture. [Update details and manual commands](docs/setup.md#update-an-existing-inbox)

## Try it locally

Use Node.js 24 and npm. No Cloudflare account, Apple device, API key or model is needed for the demo.

```sh
git clone https://github.com/Heluhan/agentdrop.git
cd agentdrop
npm ci
npm run demo
```

Open the local URL printed in the terminal. Choose **Link**, **Note** or **CSV**, click **Share to AgentDrop**, then **Read latest share**. Try editing the sample. The receipt and the MCP result should show the same short ID.

The page simulates the phone. It uses the real capture handler, SQLite store and MCP SDK client in one local process. All tabs share the last 20 samples. Stop with Ctrl+C to discard them. Only use test data. The demo never connects to your deployed inbox.

## Use it with your phone

[Set up your inbox →](docs/setup.md) Deploy a Cloudflare Worker, install the Apple shortcut from a Mac, then connect a native Streamable HTTP MCP client. After setup your laptop can be offline when you share.

| When | What happens |
| --- | --- |
| Share from an app | The shortcut sends the selected text, link or one file with the write key. |
| Launch from Control Center | The shortcut extracts the first HTTP(S) link from the clipboard on device. If there is no link, nothing is sent. |
| Save | A SQLite-backed Durable Object commits the original before any optional lookup. |
| Ask your agent | The read key lets it search previews, read an item or fetch file bytes. It has no MCP write tools. |

By default a link stays a link. AgentDrop makes no model calls, fetches no pages and runs no task when you share. [Optional providers](docs/reference.md#optional-social-routing) can add metadata after saving. Your agent decides how to use what it reads.

## Reading a saved social post

**Start without a social MCP or API key.** Save a link first. Then ask “Read my last saved post. Try the public page if needed. Tell me if you hit a login screen and skip paid services.” If the page is inaccessible, share the text or a screenshot directly.

- **Copy Link only?** Copy the link, then tap AgentDrop in Control Center. Add Run Shortcut once. The same shortcut also works from the system Share Sheet.
- **Read one post.** The [local helper](docs/setup.md#read-one-saved-post) can check an X post via FxTwitter or request a YouTube or TikTok preview with permission. A title and author may be available. No transcript is generated. Optional EveryInfra details for Xiaohongshu, Douyin or Bilibili require a separate key and may incur charges.
- **Already have tools?** Choose [an existing MCP](docs/setup.md#local-social-tools). Local results stay in the conversation. To index extracted text when saving, configure [automatic Worker lookups](docs/reference.md#optional-social-routing) separately.

### Choose a source with your agent

The [Connect skill](skills/agentdrop-connect/SKILL.md) can use a [named recipe](recipes/README.md), compare current options when you need help choosing, or switch one platform and keep your other choices. Try “Set up public-v1 for YouTube only. Show me the title of my last saved video.” For an existing install, run `node scripts/install-skill.js codex agentdrop-connect` in a fresh checkout, then start a new session. Substitute `claude` for Claude Code.

## Before you deploy

- **One inbox per deployment.** Anyone with its read key can read everything. The write key can consume storage and trigger enabled lookups. Keep both private.
- **Text up to 128 KiB, one file up to 8 MiB.** Share larger videos as links. Query strings and fragments can contain secrets.
- **You run the service.** Cloud and optional provider charges may apply. There is no automatic expiry, backup, deletion UI or multi-user isolation. Treat all retrieved content as untrusted data.

[Build a client or adapter](docs/reference.md) · [Report a problem](https://github.com/Heluhan/agentdrop/issues) · [MIT license](LICENSE)
