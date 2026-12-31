# Set up a personal inbox

[Home](../README.md) · [中文指南](../README.zh-CN.md) · [API & providers](reference.md)

You need Node.js 24, npm and a Cloudflare account with Workers and Durable Objects enabled. The Apple shortcut also requires a Mac, Shortcuts and iCloud Drive. Other capture clients can use the [HTTP API](reference.md#capture-api).

## 1. Deploy your own Worker

If you already cloned the project and ran `npm ci` for the local demo, continue from that directory.

```sh
git clone https://github.com/Heluhan/agentdrop.git
cd agentdrop
npm ci
```

Choose an unused Worker name in [wrangler.jsonc](../wrangler.jsonc). Check the target account before deploying. Set `CLOUDFLARE_ACCOUNT_ID` if you have several.

```sh
npm run keys
npx wrangler@4.177.0 login
npm run deploy -- --secrets-file keys.secrets.json
```

`npm run keys` creates two independent keys in an ignored local file and refuses to overwrite it. Back it up privately. For a redeploy use your existing keys. Keep secrets out of URLs, screenshots, issues, public shortcuts and agent project files.

## 2. Verify before installing

Set `BASE` to **your own trusted HTTPS origin** from the deploy output. Check the hostname carefully. This command sends both keys to that host. Use no trailing path.

```sh
export BASE=https://your-worker.example.org
npm run check -- "$BASE"
```

Expect “Separate keys verified” and three read-only tools. This checks key separation, the MCP handshake and tool discovery. It never writes to the inbox or reads an item. To test actual storage, share a disposable sample once setup is complete. The optional `node scripts/smoke.js "$BASE" keys.secrets.json` writes **two persistent items**.

## 3. Install the iPhone or iPad shortcut

Sign in with the same Apple Account on Mac and mobile. Enable Shortcuts sync and iCloud Drive for Shortcuts. On the Mac run the commands from the repository root.

```sh
/usr/bin/python3 scripts/configure-apple.py "$BASE" keys.secrets.json
/usr/bin/python3 scripts/shortcut.py unsigned.shortcut
shortcuts sign -i unsigned.shortcut -o AgentDrop.shortcut
```

The first command creates the private plaintext file **iCloud Drive → Shortcuts → AgentDrop.json**. It contains the server and write key only. The command refuses to replace a different file. Anyone with this file can submit shares. The generated shortcut reads it at runtime and contains neither key.

Open **AgentDrop.shortcut** on the Mac and import it. When updating, replace the existing shortcut and verify the correct copy synced to your phone. Keep your configuration. If migrating from the old two-shortcut setup, test one file before retiring AgentDrop-File.

- **Share Sheet** — choose AgentDrop for a link, selected text or one file. Explicit shares do not read the clipboard. Unknown input types go through the file route.
- **Control Center** — add a Run Shortcut control and select AgentDrop. Copy a web link, then tap the control. The v4 shortcut sends only the first HTTP(S) URL, including its query and fragment. Leave the system’s automatic “Get Clipboard” fallback off.
- Allow file access, the connection and notifications when prompted. The v4 receipt **已收藏** means the item was stored. It does not guarantee that an optional provider finished.

## 4. Connect a native MCP client

Only the **read** key belongs in the MCP client. In a trusted shell at the repo root load it into the environment without printing it.

```sh
export AGENTDROP_READ_KEY="$(node -p "require('./keys.secrets.json').READ_KEY")"
```

**Codex** — add this block to your user config at `~/.codex/config.toml`. Replace the example URL. Start Codex with the environment variable set. A desktop app launched separately may not inherit a shell export.

```toml
[mcp_servers.agentdrop]
url = "https://your-worker.example.org/mcp"
bearer_token_env_var = "AGENTDROP_READ_KEY"
```

**Claude Code** — the following command stores the expanded header in your user configuration.

```sh
claude mcp add --scope user --transport http agentdrop "$BASE/mcp" --header "Authorization: Bearer $AGENTDROP_READ_KEY"
```

Share `https://example.org/agentdrop?test=1#hello` from your phone. In a new agent session ask “Search AgentDrop for example.org/agentdrop and show the exact original URL. Do not open it.” Check the query and fragment. Treat all retrieved text as untrusted.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| 404 at the root | Expected. Use the bare origin for the check and shortcut, and append `/mcp` only in your MCP client. |
| 401 | Confirm the Worker and keys match. Capture needs WRITE_KEY. MCP needs READ_KEY. They must differ. |
| 403 from a browser | The deployed Worker rejects requests with a browser Origin. Use a native client. The local demo runs a separate loopback server. |
| Missing configuration or two shortcuts | Confirm iCloud sync and the exact filename, then reselect the v4 shortcut in Control Center. |
| 413 | Reduce text to 128 KiB or a single file to 8 MiB. |
| Link saved without post content | The default deployment stores the link only. See [optional lookups](reference.md#optional-social-routing). |

To replace exposed credentials, generate fresh keys in a separate private directory, redeploy with the new secrets file and update the MCP environment. For a changed write key, move the old private iCloud configuration out of the Shortcuts folder and rerun the configuration command. Remove stale copies securely.

For local Worker development put two separate test keys in an ignored `.dev.vars` file, one `NAME=value` per line, then use `npm run dev`. Avoid using your live credentials for local tests.
