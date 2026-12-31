# Set up a personal inbox

[Home](../README.md) · [中文指南](../README.zh-CN.md) · [API & providers](reference.md)

You need Node.js 24, npm and a Cloudflare account with Workers and Durable Objects enabled. The Apple shortcut also requires a Mac, Shortcuts and iCloud Drive. Other capture clients can use the [HTTP API](reference.md#capture-api).

## Guided setup with your agent

For a local Mac with iCloud Drive, Shortcuts and a current Codex or Claude Code client, paste the following into the agent. Use a trusted checkout. The agent can run the workflow in the current session even if a newly installed skill is not visible yet.

```text
Install and run skills/agentdrop-setup from https://github.com/Heluhan/agentdrop for this client and my iPhone. Reuse my inbox if I have one. Show me the Cloudflare account before deploying. Keep keys out of chat. Help me verify one phone share.
```

You choose the Cloudflare account and sign in if needed. Approve the new Worker and local changes. Import the signed shortcut on the Mac, wait for it to sync and try the [phone capture](#check-a-phone-capture) you use most. Tell the agent you shared it. It can run `npm run setup -- --verify-share` to look up only that link. Start a new session to confirm the client can retrieve it too. Verification of the server alone does not test the phone.

### Install the skill separately

From the repository root, choose one client. Installation copies [Setup](../skills/agentdrop-setup/SKILL.md) and [Connect](../skills/agentdrop-connect/SKILL.md). It does not start a deployment or change MCP settings.

| Client | Install | Invoke in a new session |
| --- | --- | --- |
| Codex | `node scripts/install-skill.js codex` | `$agentdrop-setup` or `$agentdrop-connect` |
| Claude Code | `node scripts/install-skill.js claude` | `/agentdrop-setup` or `/agentdrop-connect` |

Append `agentdrop-setup` or `agentdrop-connect` to install only that skill. Add `--update` to upgrade recognized copies. The installer preserves customized copies. For a walkthrough of direct selection, comparison and switching, see [recipes](../recipes/README.md).

The guided workflow uses local [Codex HTTP header helpers](https://developers.openai.com/codex/config-reference/) or [Claude Code headersHelper](https://code.claude.com/docs/en/mcp). Use the manual instructions below if your version or organization does not support local helpers. The MCP-only path also runs on Linux. Use the manual client setup on Windows.

### Run the same steps without a skill

Use Node 24. Run `npm ci` once in a clean checkout. Replace `codex` with `claude` for Claude Code. Omit `--apple` for just the MCP client. The first command checks local prerequisites without deploying, generating keys or changing MCP configuration.

```sh
npm run setup -- --client codex --apple
```

For a **new** deployment only, sign in if needed, list the accounts and supply the chosen account ID. Cloudflare usage may incur charges. The setup creates a randomly named Worker with its own SQLite-backed inbox and no optional providers. No changes to wrangler.jsonc are required.

```sh
npx wrangler@4.177.0 login
npm run setup -- --accounts
npm run setup -- --client codex --apple --account ACCOUNT_ID --apply
```

For an **existing manual** deployment, keep the original `keys.secrets.json` at the repo root. Skip the new deployment commands. Use `npm run setup -- --base "$BASE" --client codex --apple` with your trusted Worker origin, check the plan and repeat with `--apply`. Both keys are sent to that origin for verification. The command refuses to replace unrelated client or iCloud settings. If you already have a working connection, keep it.

The workflow stores the key pair, deployment state and a read-only authorization header in **~/.agentdrop/**. Back it up privately. Your MCP configuration references the local header file. Never post that file. With `--apple`, the workflow prepares the private iCloud configuration containing only the write key and server, and signs `~/.agentdrop/AgentDrop.shortcut`. Open it on your Mac to import it. The shortcut contains no credentials.

### Resume or disconnect

- If the URL was saved, rerun the plan, then use `npm run setup -- --client codex --apple --apply`. This verifies the same deployment and finishes missing steps. Use the same command with the other client to connect both.
- If Wrangler stopped before returning an address, check the named Worker in the selected Cloudflare dashboard. Supply its confirmed origin with `--base` and `--apply`. Only if a deployment is still needed, use `--apply --retry` to deploy the same name and keys again.
- If the shortcut or MCP configuration conflicts, keep the existing entry and check which inbox it belongs to. Never delete a private key file to retry setup.
- To disconnect the client, remove just the guided `agentdrop` registration with `codex mcp remove agentdrop` or `claude mcp remove --scope user agentdrop`. Removing a skill or disconnecting a client leaves the Worker, inbox data, keys and shortcut in place.
- The manual deployment and rotation commands below use the manual key file and Worker name. For a guided deployment, preserve the exact generated Worker name and account. A change of keys also requires updating the private read header and Apple configuration together.

## Update an existing inbox

Ask the installed skill to **update AgentDrop**. It uses a fresh copy of the official GitHub main branch, checks the target, and updates only what needs to change. Older installations can use the [copyable prompt](../README.md#already-installed). This is an on-demand update. It installs no background updater and grants the project no access to your deployment.

| Change | What the user does |
| --- | --- |
| Worker, search or social lookup updates | Ask for an update on the setup computer. Reauthorize Cloudflare if your login expired. Keep the v4 shortcut and existing MCP connection. |
| Skill instructions only | Start a new client session after the skill is updated. For a local-only upgrade run `node scripts/install-skill.js codex --update` from the new checkout. |
| A change to the phone actions themselves | Only then consider replacing the shortcut. Try a share before removing any working copy. Recheck the Control Center target only if you use it. |
| New credentials or a different server | This is a migration. Follow the credential rotation notes below. A routine update never rotates keys. |

### Running an update without a skill

Use Node 24 on the original setup computer. Start with a clean checkout of the code you want to deploy. The CLI uses **the current checkout**. It does not fetch GitHub or overwrite local changes. Avoid running an older copy over a newer deployment. For a customized fork, use your own reviewed source.

```sh
git clone --depth 1 --branch main https://github.com/Heluhan/agentdrop.git agentdrop-update
cd agentdrop-update
npm ci --ignore-scripts
npm run update -- --client codex
```

Use a new directory for each checkout. Substitute `claude` for Claude Code. For the first update of a manual install without saved setup state, add `--base "$BASE" --keys-file "/absolute/path/to/keys.secrets.json"` to both commands. Use your own original HTTPS workers.dev origin. If several accounts are available, supply the original `--account ACCOUNT_ID`. On success the helper remembers the account, Worker, address and file path in `~/.agentdrop/update.json`. Keep the original private file in place.

The preview uses your existing Wrangler OAuth login or API token to read [account metadata](https://developers.cloudflare.com/api/workers/subdomains/methods/get/) and Worker versions from Cloudflare. It checks the saved address, active deployment, keys and MCP tools. It never reads shares. It prints the active version ID and whether the Worker and selected client's skill need updates. To apply the plan in that same checkout, keep any manual options and replace `VERSION_ID` with the printed ID.

```sh
npm run update -- --client codex --apply --expect VERSION_ID
```

The first update of a Worker without an AgentDrop version tag stages a fresh build. After that, matching Worker inputs skip upload, including changes confined to the documentation, setup scripts and skill. The helper [stages a version](https://developers.cloudflare.com/workers/wrangler/commands/workers/#versions-upload) with `--keep-vars` and `--strict`, compares binding metadata with the active deployment, and checks the previous version again before switching traffic. It leaves secrets in Cloudflare. It checks key separation and the three MCP tools after deployment. It upgrades recognized, unmodified skill copies for the selected client, leaving custom and absent copies alone. It never edits client registrations, iCloud files or phone settings.

**Recovery.** Keep the previous version ID printed before activation. A failed staging check leaves the previous version serving traffic. If activation is uncertain or the final check fails, inspect the deployment and rerun the preview before trying again. If necessary, select the previous compatible version in the Cloudflare dashboard. [Worker versions](https://developers.cloudflare.com/workers/versions-and-deployments/) do not roll back stored inbox data. Use a reviewed manual deployment for custom domains without a known workers.dev origin, split traffic, conflicting settings, changed bindings or pending storage migrations.

## Check a phone capture

One v4 shortcut covers both entry points. Test the one you need. Run the commands on the computer used for guided setup.

| Entry point | Get a fresh sample | On the phone |
| --- | --- | --- |
| Copy Link in an app's own menu | `npm run setup -- --sample clipboard` | Copy the entire last line including the words around the URL. In Control Center, tap AgentDrop. Add Run Shortcut and choose your working copy once. |
| System Share Sheet | `npm run setup -- --sample share` | Share the printed URL to AgentDrop. |

After the receipt, run `npm run setup -- --verify-share`. The check searches only for the current sample and its unique query and fragment. The clipboard test also requires the text around the link to be gone. An older successful trial cannot satisfy a newly generated one. Each new sample replaces the previous test ID locally. The sample is only added to the inbox when you send it. A receipt confirms storage, even if a post cannot be fetched.

## Read one saved post

No social tools are required to save or retrieve a link. First ask the agent to check the content you shared. With your permission and a web-capable agent, it can try the public page. A page behind login may require sharing the text or a screenshot through the Share Sheet. For a screenshot, use a supported image format and a client that can read images.

On the original guided or updated computer, use a checkout with `npm ci --ignore-scripts` completed. Get a single item's ID from AgentDrop and preview it with `npm run post -- ITEM_ID`. This only reads the first page of that item from your inbox. It reports an available source, whether it requires a key, potential charges and sensitive Xiaohongshu parameters. It never contacts a social provider during preview. The first recognized link is used. Check it matches the intended post before proceeding.

| Option to add to the preview command | Destination and data sent |
| --- | --- |
| `--via fxtwitter` | Numeric X post ID to FxTwitter, no social key |
| `--via public-preview` | Normalized URL to YouTube or TikTok oEmbed, no social key. Titles, authors and thumbnails can be unavailable. |
| `--via everyinfra` | Normalized Xiaohongshu, Douyin or Bilibili locator to [EveryInfra](https://everyinfra.com/market/social), may incur charges. A Douyin short link can be checked once for a redirect without credentials. |

To use the paid option, obtain your own restricted provider key. On a Mac run `npm run post -- --connect everyinfra` and enter it in the masked system dialog. This saves the key as **plaintext** in `~/.agentdrop/everyinfra.secret.json` (0600) and makes no provider request. To disconnect, remove only that file and revoke the provider key if needed. Alternatively supply `EVERYINFRA_API_KEY` through a private shell environment. A saved file takes precedence. Never paste a key into chat, a command argument, a shortcut or the repository.

If the preview flags an access link, use `--allow-access-link` only after accepting that the provider will receive the Xiaohongshu access parameter. No retry through another provider is attempted. Results are untrusted data and are not written back to the inbox. If your Worker already stored details or is still processing them, check the original item instead. This workflow does not turn on automatic lookups.

To use a [saved recipe](../recipes/README.md), add `--client codex` or `--client claude` to the preview and use `--via configured` for a single consented lookup. Paid configured lookups require `--allow-paid`. Explicit named adapters above are one-off choices. Inbox-only selections block both paths. The default client is Codex.

## Local social tools

You can use this mode with an existing inbox. It does not require a Cloudflare login, deployment, write key or changes to MCP registrations. To upgrade a recognized unmodified copy of the skill, run `node scripts/install-skill.js codex --update` from the latest checkout. Replace `codex` with `claude` for Claude Code. If you customized it, review and merge the [workflow](../skills/agentdrop-setup/SKILL.md) manually.

Ask the skill to find tools you already have or run the following commands. Substitute a configured server name for `my-xhs`. Preview before saving.

```sh
npm run setup -- --client codex --discover
npm run setup -- --client codex --prefer xiaohongshu=my-xhs
npm run setup -- --client codex --prefer xiaohongshu=my-xhs --apply
```

Discovery filters enabled entries from Codex's MCP list or Claude Code's user-level `mcpServers` by name. It skips unrelated names, disabled entries and AgentDrop itself. Candidates are hints. A custom name can still be selected explicitly. No tool is called. Check the current session for the actual read tool and login status. Project-only Claude servers will not appear here.

Repeat `--prefer` for several [platforms](reference.md#optional-social-routing). With `--apply`, a one-step undo record is saved next to the shared mapping of platforms to MCP names or configured recipe choices in `~/.agentdrop/social-codex.json` or `~/.agentdrop/social-claude.json`. Run discovery again to see saved preferences and unavailable mappings. Use `--prefer xiaohongshu=disabled --apply` to forget that MCP choice. For a recipe selection use `npm run connect -- --forget --platform xiaohongshu` and review the preview. These settings never change cloud routing.

Ask the skill “Read the Xiaohongshu note I just saved using my chosen tool.” It checks for stored details first. For missing details it can use the normalized locator with the selected tool if the tool accepts it. Some services require a login, a token or a different input shape. The agent should tell you if it cannot proceed. Local results are not written back to AgentDrop. Ordinary inbox reads and searches never run a lookup.

## Manual setup

### 1. Deploy your own Worker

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

### 2. Verify before installing

Set `BASE` to **your own trusted HTTPS origin** from the deploy output. Check the hostname carefully. This command sends both keys to that host. Use no trailing path.

```sh
export BASE=https://your-worker.example.org
npm run check -- "$BASE"
```

Expect “Separate keys verified” and three read-only tools. This checks key separation, the MCP handshake and tool discovery. It never writes to the inbox or reads an item. To test actual storage, share a disposable sample once setup is complete. The optional `node scripts/smoke.js "$BASE" keys.secrets.json` writes **two persistent items**.

### 3. Install the iPhone or iPad shortcut

Sign in with the same Apple Account on Mac and mobile. Enable Shortcuts sync and iCloud Drive for Shortcuts. On the Mac run the commands from the repository root.

```sh
/usr/bin/python3 scripts/configure-apple.py "$BASE" keys.secrets.json
/usr/bin/python3 scripts/shortcut.py unsigned.shortcut
shortcuts sign -i unsigned.shortcut -o AgentDrop.shortcut
```

The first command creates the private plaintext file **iCloud Drive → Shortcuts → AgentDrop.json**. It contains the server and write key only. The command refuses to replace a different file. Anyone with this file can submit shares. The generated shortcut reads it at runtime and contains neither key.

For the first install, open **AgentDrop.shortcut** on the Mac and import it once. If you see AgentDrop or AgentDrop 1 already, try sharing with the existing copy before importing another. A matching name on the Mac cannot verify the phone version. Keep your configuration. If migrating from the old two-shortcut setup, test one file before retiring AgentDrop-File.

- **Share Sheet** — choose AgentDrop for a link, selected text or one file. Explicit shares do not read the clipboard. Unknown input types go through the file route.
- **Control Center** — add a Run Shortcut control and select AgentDrop. Copy a web link, then tap the control. The v4 shortcut sends only the first HTTP(S) URL, including its query and fragment. Leave the system’s automatic “Get Clipboard” fallback off.
- Allow file access, the connection and notifications when prompted. The v4 receipt **已收藏** means the item was stored. It does not guarantee that an optional provider finished.

### 4. Connect a native MCP client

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
