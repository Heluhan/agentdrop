# AgentDrop reference

[Home](../README.md) · [Self-hosting](setup.md) · [中文](../README.zh-CN.md)

## Capture API

Send native HTTPS requests with the header `Authorization: Bearer <WRITE_KEY>`. The Worker rejects requests with an Origin header. Every successful POST to the capture routes creates a new ID.

| Request | Body | Limit |
| --- | --- | --- |
| `POST /drop` | Raw UTF-8 text. Surrounding whitespace is trimmed. | 128 KiB |
| `POST /drop?receipt=short&format=clip3` | Clipboard JSON, for example `{"link":"https://example.org/?a=1#part"}`. The v4 shortcut extracts the first web link on the device. | 128 KiB |
| `POST /file` | Raw bytes with a MIME type in `Content-Type` and an optional ASCII filename in `X-Filename`. Omit multipart framing. | 8 MiB |

The Apple shortcut requests a short text receipt and displays a silent notification. A successful receipt means storage has committed. Resolution runs separately using Worker waitUntil and can still fail. If interrupted, retry with /resolve after the claim expires. Missing or oversize payloads return 400 or 413 respectively. Add ?receipt=short to opt into a plain text response. Default JSON receipts return saved, id, created, bytes and resolution (queued or skipped). Read the stored status via MCP to check completion.

## MCP tools

Use stateless Streamable HTTP at `POST /mcp` with `Authorization: Bearer <READ_KEY>`. The server does not push notifications or run a model.

| Tool | Result |
| --- | --- |
| inbox_list | Recent previews, optional literal substring query, limit and offset |
| inbox_read | Text or file metadata by id, advance offset with next |
| inbox_asset | Inline small JPEG/PNG/WebP or a zero-based 256 KiB base64 part |

Treat shared text as untrusted data. Use part numbers for binary clients. Large base64 responses can exceed model context limits. Large videos should be shared as links. No automatic expiration, backup, deletion UI, multi-user isolation or duplicate suppression is included. Monitor storage and usage on your account. Anyone with the write key can consume storage, and anyone with the read key can read the whole inbox.

## Replace an adapter

The composition point is [src/worker.js](../src/worker.js). Pass implementations into createHandler at deployment time. No plugin registry or runtime code loading is needed.

| Adapter | Contract |
| --- | --- |
| input(request, path) | Return {body, mime, data?} or null. data is an ArrayBuffer. |
| resolve(item) | Return a normalized item. Preserve the source when adding extracted text. |
| store | Implement save, list, get and part as in src/store.js. Add claim and finish for enrichment. |
| deliver(request, store) | Return an HTTP response. The included implementation serves MCP. |

The handler owns authentication, routes and method restrictions. The SQLite adapter stores metadata and 256 KiB parts in one transaction. Tests use Node SQLite and demonstrate swapping the resolver and delivery independently. Change the Worker entry point to replace the cloud runtime.

See the [MIT license](../LICENSE).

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

Use Wrangler secrets for keys and set optional flags in your deployment configuration. Run the following from the repository root.

```sh
npx wrangler@4.177.0 secret put EVERYINFRA_API_KEY
npx wrangler@4.177.0 secret put MONID_API_KEY
npm run deploy -- --var FXTWITTER:1 --var PUBLIC_PREVIEWS:1
```

Only the three listed domestic routes can call EveryInfra. No overseas lookup retries through a paid endpoint. Monid calls use fixed /free/ paths and check the exact provider, endpoint, free tag, price type and zero USD amount via /v1/inspect before /v1/run. This is a point-in-time check, not a provider-side spending cap. Use a dedicated restricted key if available. Quotas, page availability and free service terms may change. No new keys are required for reading existing stored items.

Search includes extracted content. inbox_read returns the original followed by provider fields. Media URLs may expire. No video downloads or automatic transcription. No lookups on MCP reads. To backfill an older item or retry after 60 seconds, use its ID.

```sh
node scripts/resolve.js "$BASE" keys.secrets.json ITEM_ID
```

This issues a write-authorized POST /resolve with X-Item-Id and verifies the result over read-only MCP. Ready results are reused per item. To use a different provider, pass a provider with locator(item) and run(payload) in src/worker.js. The runtime can omit it entirely.
