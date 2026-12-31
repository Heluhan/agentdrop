# Contributing to AgentDrop

AgentDrop moves a share into a personal inbox and lets a client retrieve it on demand. A useful first contribution is a reproducible capture issue, a clearer setup step or a small client that speaks the existing HTTP contract.

## Local verification

Use Node 24 and Python 3. Run these commands from the repo root.

```sh
npm ci
npm test
python3 test/shortcut_test.py
npm run demo
```

The tests use disposable databases, dummy keys, mocked providers and a temporary loopback port. No Cloudflare account or paid API key is required. If Homebrew Python cannot import `plistlib` on macOS, try `/usr/bin/python3 test/shortcut_test.py`.

For changes to the shortcut, verify the generated actions and, if available, test on an Apple device. List which of the following you tried.

- Share selected text, a Safari link and a single small file.
- Launch from Control Center with a copied link surrounded by text. Only the first link should arrive.
- Repeat with unrelated clipboard text. Nothing should arrive.
- Check the receipt and read the item from a new MCP session.

## Changes and reports

Keep the default path independent of providers. Preserve the original share before starting a lookup. Keep MCP read-only. For changes that send data to a third party, describe which fields leave the deployment, when they leave and how the user opts in.

Include the smallest reproduction, your OS, Node and shortcut versions, the expected result and what you observed. Use synthetic links and files. Never include bearer keys, private shares, signed URLs, your configuration file or full request logs. For a suspected credential exposure, rotate the keys before sharing a report.
