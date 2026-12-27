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

## iPhone capture

On macOS with Python 3, generate and sign the share actions for your own endpoint. They contain no key until imported.

```sh
python3 scripts/shortcut.py "$BASE" drop text.unsigned.shortcut
python3 scripts/shortcut.py "$BASE" file file.unsigned.shortcut
shortcuts sign -i text.unsigned.shortcut -o AgentDrop.shortcut
shortcuts sign -i file.unsigned.shortcut -o AgentDrop-File.shortcut
```

Open each signed shortcut, enter only WRITE_KEY when prompted and enable sharing in the Share Sheet. If the import prompt is skipped, replace the first Text action with WRITE_KEY. Use AgentDrop for a URL or text and AgentDrop-File for a single small attachment. Allow access to your own host. Verify the receipt contains saved=true. Apps control what they share. If an app sends a card, copy the URL and share it as text. Test from the phone's network before relying on it.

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

## Optional EveryInfra adapter

The default installation makes no third-party content calls. Enable per deployment with:

```sh
npx wrangler@4.177.0 secret put EVERYINFRA_API_KEY
```

With this secret, new text shares are saved first. The first recognized link is sent to [EveryInfra](https://everyinfra.com/en/twitter-api/post) for one detail lookup, which can incur charges. The response includes a resolution status. X uses a numeric post ID. YouTube, Bilibili, Douyin, Xiaohongshu, TikTok and Instagram use a post/video URL. Only supported URL shapes are matched, and Xiaohongshu links may retain xsec_token and xsec_source. Surrounding text and binary uploads stay in the inbox. Keep WRITE_KEY private since it permits billable calls.

The lookup has a 15 second deadline. Search includes extracted content, and inbox_read returns the original followed by provider fields. Media URLs may expire. Detail lookup does not download media, transcribe videos, expand threads or guarantee full X Article bodies. An empty or failed result leaves the original intact. No lookup is triggered by reading. To backfill an older item or retry after 60 seconds, use its ID:

```sh
node scripts/resolve.js "$BASE" keys.secrets.json ITEM_ID
```

This issues a write-authorized POST /resolve with X-Item-Id and verifies the result over read-only MCP. Ready results are reused per item. To use a different provider, pass a provider with locator(item) and run(payload) in src/worker.js. The runtime can omit it entirely.
