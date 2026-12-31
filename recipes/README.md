# 按需读取收藏 · Reading saved posts

把下面任意一句发给已安装 [AgentDrop Connect](../skills/agentdrop-connect/SKILL.md) 的 Agent。还没装可以先看[首次安装](../README.zh-CN.md#让-agent-帮你装)。收藏和找回原链接不需要开通社媒服务。

| 场景 | 直接发给 Agent |
| --- | --- |
| 看视频来的 | 按 `cn-budget-v1` 只配置抖音和小红书。密钥我自己在本机填，付费查询前先告诉我价格。 |
| 已有服务 | 帮我用我装好的 `my-xhs` 读小红书，检查它能不能取笔记正文。 |
| 从零开始 | 我每月大概看 100 条抖音配文，帮我选一个省钱的办法。先查现有工具，缺什么再查最新价格。 |
| 想换服务 | 帮我查清楚是收藏时扣钱，还是后来读取时扣钱。用同一条比较新旧方案，测试前让我确认费用。 |

For an existing inbox, ask your agent to use a named recipe, compare options for a specific field and volume, or review an existing connection. Tell it what you need from the post. Examples include the author, title or written caption. A recipe changes **local reading preferences**. It cannot search an entire platform, transcribe a video, change Worker billing or make a link-only post searchable by its contents.

## 方案 · Recipes

| ID | 获取什么 · Coverage | 费用与限制 · Cost and limits |
| --- | --- | --- |
| `cn-budget-v1` | 小红书笔记、抖音视频详情 · EveryInfra | 按需付费，需单独密钥。预算来自控制调用次数，不承诺市场最低价。 Metered, no automatic calls. |
| `public-v1` | X 帖文 · FxTwitter. YouTube / TikTok 标题和作者 · oEmbed | 无需社媒密钥，可能返回空。 Keyless, availability varies. |
| `mixed-v1` | 以上五个平台 · Same five routes | 国内两项可能收费。 Missing paid prerequisites block the entire change. |
| `inbox-only-v1` | 八个平台都只用已经收藏的内容 · Saved content only | 本机不补查。 Existing cloud lookups and your agent's own data handling are separate. |

[可执行的映射 · Catalog](catalog.json) · [本机已有 MCP · Local tools](../docs/setup.md#local-social-tools) · [云端自动解析 · Worker settings](../docs/reference.md#optional-social-routing)

## 核验记录 · Evidence

2026-12-31 · Prices are provider list prices in USD, rounded as published. Check the actual plan, minimum top-up and billing unit before spending. No paid requests were made for this check. The public probes used an isolated test inbox and one public sample per platform. They measure those samples only.

| 接口与披露范围 · Destination and data sent | 核验结果 · Observed result |
| --- | --- |
| [EveryInfra 抖音视频详情](https://everyinfra.com/douyin-api/video) · normalized post URL, short links can first contact Douyin | $0.56 / 1,000 calls. Vendor lists captions. Local adapter tested with simulated responses only in this release. |
| [EveryInfra 小红书笔记详情](https://everyinfra.com/xiaohongshu-api/note) · note URL, including access fields only with consent | $5.56 / 1,000 calls. Local adapter tested with simulated responses only. |
| [FxTwitter](https://docs.fxembed.com/) · numeric X status ID | [One public post](https://twitter.com/theellenshow/status/440322224407314432) returned text and author. No key used. |
| [YouTube oEmbed](https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DjNQXAC9IVRw&format=json) · normalized video URL | [One video](https://www.youtube.com/watch?v=jNQXAC9IVRw) returned title, author and thumbnail. No key used. |
| [TikTok oEmbed](https://developers.tiktok.com/doc/embed-videos/) · normalized video URL | [One sample](https://www.tiktok.com/@scout2015/video/6718335390845095173) returned a network error in the latest check. Treat this route as experimental. |

Bilibili can be selected explicitly with the existing EveryInfra adapter. Price and live results were unverified, so it is outside the budget recipe. For Reddit or Instagram use an existing compatible tool or supply the text directly. An MCP name alone cannot confirm capabilities or price.

## 在本机操作 · Local commands

Use Node 24 and `npm ci --ignore-scripts` in a trusted checkout. Replace `codex` with `claude` throughout for Claude Code. The first three commands are previews. Each recipe accepts a subset of its platforms.

```sh
npm run connect -- --client codex --recommend --platform douyin,xiaohongshu
npm run connect -- --client codex --recipe cn-budget-v1
npm run connect -- --client codex --recipe public-v1 --platform youtube
```

For paid details, read the [local key instructions](../docs/setup.md#read-one-saved-post). Resolve any issues first. The following example saves just YouTube and shows how to verify a single chosen item. Replace ITEM_ID with the inbox UUID. The last command sends the normalized video URL to YouTube.

```sh
npm run connect -- --client codex --recipe public-v1 --platform youtube --apply
npm run connect -- --client codex --status
npm run post -- ITEM_ID --client codex
npm run post -- ITEM_ID --client codex --via configured
```

- Use `--provider everyinfra --platform douyin` or `--mcp my-xhs --platform xiaohongshu` in place of recipe selection. Use the exact enabled server name. The agent must check the actual read tool and obtain permission to use it. The CLI never invokes that MCP.
- Preview and then repeat with the printed apply flags. Replacements need a matching `--expect` value. Local checks cannot validate a provider account, remaining credits or live response. With `--via configured`, paid routes also need `--allow-paid` for that lookup. Sensitive Xiaohongshu URLs additionally require `--allow-access-link`.
- Inspect `npm run connect -- --client codex --undo` to reverse the last change, or `--forget --platform douyin` to clear just one preference. Review before applying. Undo restores saved names even if a provider has since become unavailable. Recheck status. No API keys or subscriptions are removed.
- The client keeps platform choices and one rollback record in private `~/.agentdrop/social-CLIENT.json` and `social-CLIENT.undo.json`. Bare names identify MCP servers. Reserved values such as `@inbox` and `@public-preview` select built-in behavior. The original shortcut keeps working.

### Contributing

Keep released recipe IDs stable. Add a new version to change destinations. Use only known adapters, with no keys, shell commands, remote installers or arbitrary endpoints. Include the exact field, data sent, a primary source for pricing, a check date, sample result or failure, and test evidence. Clearly identify any commercial relationship.
