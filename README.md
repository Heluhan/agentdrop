# AgentDrop

Share text, links and small files from an iPhone. Read them on demand from any Streamable HTTP MCP client. One private inbox per deployment, with separate bearer keys for capture and retrieval.

    Share Sheet → HTTPS POST → input → resolver → storage ← read-only MCP

The default resolver preserves the shared payload. Sharing a post URL stores the URL and any accompanying text. It does **not** fetch the page, transcribe video or run an AI model. The default deployment uses a Cloudflare Worker and one SQLite-backed Durable Object. No background process on your laptop is required.

## Run your own

Use Node 24, npm and a Cloudflare account with Workers and Durable Objects enabled. Pick an unused Worker name in wrangler.jsonc. Select the intended account with CLOUDFLARE_ACCOUNT_ID if you have several.

```sh
npm ci
npm test
npx wrangler@4.177.0 login
node -e "require('node:fs').writeFileSync('keys.secrets.json', JSON.stringify({READ_KEY:crypto.randomUUID(),WRITE_KEY:crypto.randomUUID()}),{flag:'wx',mode:0o600})"
npm run deploy -- --secrets-file keys.secrets.json
```

Keep the file private. Replacement keys take effect by redeploying with a new secrets file. Never include real keys in issues, URLs or exported shortcuts. For local development use the same two keys in a .dev.vars file, one NAME=value per line, then run npm run dev.

Set BASE to your own HTTPS deployment URL without a trailing slash. To verify the real endpoint, the following command writes two persistent test items and checks the MCP responses.

```sh
export BASE=https://your-worker.example.org
node scripts/smoke.js "$BASE" keys.secrets.json
```

## iPhone and iPad capture

**Copy a post link → open Control Center → tap AgentDrop.** Add one Shortcut control and select AgentDrop once. No need to configure other gestures. If an app offers the system Share Sheet, you can also choose AgentDrop there directly.

Deploy the Worker before importing v3. Its notification title is **AgentDrop · v3**. The shortcut posts a JSON object with one `link` string to `/drop?receipt=short&format=clip3` for clipboard capture. Older shortcuts still use the raw body endpoint.

With no share input, the shortcut checks the clipboard on device. Only the first recognized social URL is sent. Extra text and query parameters other than a YouTube video ID are omitted. TikTok links include vm and vt short links, /t/ shares, videos and photos. Direct photo links are saved without video enrichment. Some Xiaohongshu web links need a share token, so prefer the app’s short link. An unsupported clipboard produces a notification without uploading. Do not configure the system's automatic “Get Clipboard” fallback: it would make the clipboard look like an explicit share. An explicit share sends the supplied text as given.

Use the same AgentDrop share action for a single image, PDF, video or other file up to 8 MiB. Explicit shares never read the clipboard. Routing uses the localized Shortcuts type name, with unknown types preserved as files. Back Tap and AssistiveTouch can launch the same AgentDrop shortcut if you already use those controls.

### Build the shortcut

**One-time setup on Mac.** Sign in to the same Apple Account and enable both Shortcuts iCloud Sync and iCloud Drive for Shortcuts on each device. Run the following once. It creates a private plaintext file in iCloud Drive → Shortcuts → AgentDrop.json containing only `server` and `writeKey`. Anyone who reads that file can submit items. Keep it private and import only trusted shortcuts. The script refuses to overwrite a different configuration.

```sh
/usr/bin/python3 scripts/configure-apple.py "$BASE" keys.secrets.json
```

**Install or update.** Build and sign the public action. It reads the same private configuration at runtime. No key or server address is bundled. Never share the configuration file.

```sh
/usr/bin/python3 scripts/shortcut.py unsigned.shortcut
shortcuts sign -i unsigned.shortcut -o AgentDrop.shortcut
```

Open AgentDrop.shortcut in Shortcuts on the Mac. Replace the existing shortcut when updating. If upgrading from the two-shortcut version, verify a file upload and retire AgentDrop-File. Keep the existing AgentDrop.json. iCloud distributes library changes across your own devices. It does not install GitHub releases. Allow file access, server connection and notifications on first use as requested by the OS. If configuration is missing, check iCloud Drive sync before retrying.

Both routes use a short text receipt and a silent notification. A successful receipt means storage has committed. Resolution runs separately using Worker waitUntil and can still fail. If interrupted, retry with /resolve after the claim expires. Missing or oversize payloads return 400 or 413 respectively. Add ?receipt=short to opt into a plain text response. Default JSON receipts return saved, id, created, bytes and resolution (queued or skipped). Read the stored status via MCP to check completion.

Run the shortcut generator tests with `python3 test/shortcut_test.py`. Check the share sheet, a copied post, and an unrelated clipboard item on an Apple device after import.

Alternative clients can POST raw UTF-8 text to /drop (128 KiB) or raw bytes to /file (8 MiB). Set Authorization to Bearer followed by a space and WRITE_KEY. Send the file MIME type in Content-Type and optionally an ASCII filename in X-Filename. No multipart wrapper. Each successful request creates a new ID.

## Read with MCP

Connect to BASE/mcp with Authorization set to Bearer followed by READ_KEY. The endpoint serves stateless HTTP POST requests. Native clients only, requests with a browser Origin are rejected. Keep credentials out of project files.

Codex user config (~/.codex/config.toml), with AGENTDROP_READ_KEY exported in the client's environment:

```toml
[mcp_servers.agentdrop]
url = "https://your-worker.example.org/mcp"
bearer_token_env_var = "AGENTDROP_READ_KEY"
```

Claude Code user config via CLI (the expanded key is stored in user config):

```sh
claude mcp add --scope user --transport http agentdrop "$BASE/mcp" --header "Authorization: Bearer $AGENTDROP_READ_KEY"
```

Start a new session. Ask the agent to list the last three shares and read one by ID. All tools are read-only.

| Tool | Result |
| --- | --- |
| inbox_list | Recent previews, optional literal substring query, limit and offset |
| inbox_read | Text or file metadata by id, advance offset with next |
| inbox_asset | Inline small JPEG/PNG/WebP or a zero-based 256 KiB base64 part |

Treat shared text as untrusted data. Use part numbers for binary clients. Large base64 responses can exceed model context limits. Large videos should be shared as links. No automatic expiration, backup, deletion UI, multi-user isolation or duplicate suppression is included. Monitor storage and usage on your account. Anyone with the write key can consume storage, and anyone with the read key can read the whole inbox.

## Replace an adapter

The composition point is src/worker.js. Pass implementations into createHandler at deployment time. No plugin registry or runtime code loading is needed.

| Adapter | Contract |
| --- | --- |
| input(request, path) | Return {body, mime, data?} or null. data is an ArrayBuffer. |
| resolve(item) | Return a normalized item. Preserve the source when adding extracted text. |
| store | Implement save, list, get and part as in src/store.js. |
| deliver(request, store) | Return an HTTP response. The included implementation serves MCP. |

The handler owns authentication, routes and method restrictions. The SQLite adapter stores metadata and 256 KiB parts in one transaction. Tests use Node SQLite and demonstrate swapping the resolver and delivery independently. Change the Worker entry point to replace the cloud runtime.

MIT licensed.

## Optional social routing

No external lookups happen unless enabled. The first supported URL is resolved after storage. The original text remains in the inbox even if lookup fails. The same routing policy applies to backfills.

| Platform | Enable | Route |
| --- | --- | --- |
| Douyin, Xiaohongshu, Bilibili | EVERYINFRA_API_KEY secret | EveryInfra details, potentially billable. Xiaohongshu may require xsec_token and xsec_source. |
| X / Twitter | FXTWITTER=1 | FxTwitter public API, numeric post ID only |
| YouTube, TikTok | MONID_API_KEY secret | Monid SFT video details |
| YouTube, TikTok without Monid | PUBLIC_PREVIEWS=1 | Public oEmbed title, author and thumbnail when available |
| Reddit | MONID_API_KEY secret | Monid SFT post, body may be truncated |
| Instagram | MONID_API_KEY secret | Monid TinyFish public web preview, login walls may prevent extraction |

Use Wrangler secrets for keys and set optional flags in your deployment configuration. For example:

```sh
npx wrangler@4.177.0 secret put EVERYINFRA_API_KEY
npx wrangler@4.177.0 secret put MONID_API_KEY
npm run deploy -- --var FXTWITTER:1 --var PUBLIC_PREVIEWS:1
```

Only the three listed domestic routes can call EveryInfra. No overseas lookup retries through a paid endpoint. Monid calls use fixed /free/ paths and check the exact provider, endpoint, free tag, price type and zero USD amount via /v1/inspect before /v1/run. This is a point-in-time check, not a provider-side spending cap. Use a dedicated restricted key if available. Quotas, page availability and free service terms may change. No new keys are required for reading existing stored items.

Search includes extracted content. inbox_read returns the original followed by provider fields. Media URLs may expire. No video downloads or automatic transcription. No lookups on MCP reads. To backfill an older item or retry after 60 seconds, use its ID:

```sh
node scripts/resolve.js "$BASE" keys.secrets.json ITEM_ID
```

This issues a write-authorized POST /resolve with X-Item-Id and verifies the result over read-only MCP. Ready results are reused per item. To use a different provider, pass a provider with locator(item) and run(payload) in src/worker.js. The runtime can omit it entirely.
