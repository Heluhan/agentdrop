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
| inbox_read | Text or file metadata by id, advance offset with next. The first page may include a normalized post locator derived from the original text. |
| inbox_asset | Inline small JPEG/PNG/WebP or a zero-based 256 KiB base64 part |

Treat shared text as untrusted data. Use part numbers for binary clients. Large base64 responses can exceed model context limits. Large videos should be shared as links. No automatic expiration, backup, deletion UI, multi-user isolation or duplicate suppression is included. Monitor storage and usage on your account. Anyone with the write key can consume storage, and anyone with the read key can read the whole inbox.

## Replace an adapter

The composition point is [src/worker.js](../src/worker.js). Pass implementations into createHandler at deployment time. No plugin registry or runtime code loading is needed.

| Adapter | Contract |
| --- | --- |
| input(request, path) | Return {body, mime, data?} or null. data is an ArrayBuffer. |
| resolve(item) | Return a normalized item. Preserve the source when adding extracted text. |
| provider | Optional. Return a normalized post or null from locator(item). Return {status, content?} from async run(post). See [social routing](#optional-social-routing). |
| store | Implement save, list, get and part as in src/store.js. Add claim and finish for enrichment. |
| deliver(request, store) | Return an HTTP response. The included implementation serves MCP. |

The handler owns authentication, routes and method restrictions. The SQLite adapter stores metadata and 256 KiB parts in one transaction. Tests use Node SQLite and demonstrate swapping the resolver and delivery independently. Change the Worker entry point to replace the cloud runtime.

See the [MIT license](../LICENSE).

## Optional social routing

New installations store the original only. To use a tool you already have on your computer, see [local social tools](setup.md#local-social-tools). The rest of this section is for **automatic Worker lookups**. The Worker never reads your laptop's MCP configuration.

Set `SOCIAL_PROVIDERS` as a JSON object or JSON string in the target Worker's variables. For example, merge this into your private Wrangler configuration at the top level. Use secret bindings for credentials. Keep the exact Worker name and account from setup when deploying an update. A guided deployment generates its own name in `~/.agentdrop/setup.json`, which can differ from the repo default.

```json
{
  "vars": {
    "SOCIAL_PROVIDERS": {
      "xiaohongshu": "agent",
      "douyin": "http",
      "youtube": "public-preview",
      "twitter": "fxtwitter",
      "default": "disabled"
    },
    "SOCIAL_HTTP_URL": "https://your-service.example.org/post"
  }
}
```

- **An explicit map replaces all legacy settings.** Omitted platforms, `disabled` and `agent` make no Worker lookup. The latter documents your intention to use a local tool later. It never invokes or configures that tool. Only `disabled` or `agent` are valid defaults. Set `{}` to disable every route even with keys present.
- **No map** preserves existing deployments. `EVERYINFRA_API_KEY` enables the three EveryInfra platforms, `FXTWITTER=1` enables X, and `MONID_API_KEY` enables all four Monid platforms. Without a Monid key, `PUBLIC_PREVIEWS=1` enables public previews for YouTube and TikTok. Removing the map can reactivate these settings.
- **One destination per share.** After storage, only the first recognized URL in a plain-text share is considered. A disabled first platform does not cause the next link to be sent. No tool runs on inbox reads. Unsupported routes, missing credentials and invalid configuration fail closed with `invalid_config`. Errors do not trigger another provider. Files are never parsed.

| Platform keys | Available built-in route | What it does |
| --- | --- | --- |
| `douyin`, `xiaohongshu`, `bilibili` | `everyinfra` | Details via `EVERYINFRA_API_KEY`. May incur charges. A Douyin short link may first be expanded via one unauthenticated redirect check. |
| `twitter` | `fxtwitter` | X / Twitter public post by numeric ID |
| `youtube`, `tiktok` | `public-preview` | Public oEmbed title, author and thumbnail when available |
| `youtube`, `tiktok`, `reddit`, `instagram` | `monid` | `MONID_API_KEY` for SFT video or post details, or TinyFish public web preview for Instagram |

Monid uses fixed free endpoints. The adapter checks the exact provider, endpoint, tag, price type and zero USD amount via `/v1/inspect` before calling `/v1/run`. This checks the quoted price at that moment. It cannot cap provider billing. Use restricted keys and monitor quotas.

### Bring your own service

For any listed platform, select `http` or `mcp`. Each route uses one fixed HTTPS endpoint per Worker. Use a URL without embedded credentials, query or fragment. Redirects are refused. Give the service a dedicated token if required. Never reuse an inbox key. Enable only trusted read-only services. They receive locators and may log or bill for them.

The [locator](../src/locator.js) strips surrounding text and tracking fields. X and Reddit use `params.id`, Instagram uses `params.urls` with one URL, and other platforms use `params.url`. The optional `action` describes the post type. **Xiaohongshu links can retain sensitive `xsec_token` and `xsec_source` values.** Choose local handling if these must stay private.

**HTTP** sends a JSON POST to `SOCIAL_HTTP_URL`, with an optional `SOCIAL_HTTP_TOKEN` bearer secret. For example, the service receives

```json
{"platform":"douyin","action":"video","params":{"url":"https://www.douyin.com/video/1234567890123456789"}}
```

Return HTTP 200 with JSON such as `{"status":"ready","content":"Title and post text"}`, or `{"status":"empty"}` if nothing is available. Only ready text is indexed. Treat all returned content as untrusted data.

**Remote MCP** uses Streamable HTTP. Set `SOCIAL_MCP_URL`, a fixed `SOCIAL_MCP_TOOL` and optionally a dedicated `SOCIAL_MCP_TOKEN` bearer secret. For example, use these Worker variables for a tool that accepts `{"url":"..."}`.

```json
{
  "SOCIAL_PROVIDERS": {"xiaohongshu":"mcp"},
  "SOCIAL_MCP_URL": "https://your-service.example.org/mcp",
  "SOCIAL_MCP_TOOL": "get_note",
  "SOCIAL_MCP_ARGUMENT": "url"
}
```

The default argument mode `params` passes the inner params object. Use `locator` for the complete locator, `url` for a single URL field, or `id` for a single ID field. An incompatible shape stops the call. Text results are joined, with structured JSON used when text is absent. This route does not support interactive OAuth, arbitrary argument mappings or local stdio servers. Use a local agent or a code adapter for those cases.

### Add a code adapter

Register a trusted implementation at the Worker composition point and set the corresponding route, for example `{"bilibili":"mine"}`. A share cannot register an adapter or choose a tool name.

```js
const mine = {
  platforms: ['bilibili'],
  async run(post, {signal}) {
    const title = await lookupTitle(post.params.url, {signal}) // your implementation
    return title ? {status:'ready', content:title} : {status:'empty'}
  }
}
const provider = socialProvider(env, fetch, {mine})
```

The router allows up to 20 seconds and accepts up to 512 KiB of UTF-8 text. Honor the abort signal and return only public post fields. See [adapter tests](../test/providers.test.js) for an executable example. To support a new platform, extend the allowlist and recognition rules in [locator.js](../src/locator.js) with tests for valid and lookalike URLs.

### Retry or backfill

Search includes stored text. `inbox_read` returns the original followed by the extract. Media URLs may expire. There are no automatic downloads or transcriptions. To retry after 60 seconds or resolve an older item, use the trusted Worker origin and matching keys file. For a manual deployment run

```sh
node scripts/resolve.js "$BASE" keys.secrets.json ITEM_ID
```

For guided setup use `"$HOME/.agentdrop/keys.secrets.json"` in place of the repo file. This issues a write-authorized `POST /resolve` with `X-Item-Id` and verifies the result over read-only MCP. The same routing policy applies. Ready results are reused even if the provider changes.
