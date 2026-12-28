"""Provision the private iCloud Drive file once. Do not put it in a release."""
import json
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

base, keys = sys.argv[1:]
url = urlsplit(base)
if url.scheme != 'https' or not url.hostname or url.username is not None or url.query or url.fragment:
    sys.exit('Expected an HTTPS server URL without credentials, query or fragment.')
key = json.loads(Path(keys).read_text())['WRITE_KEY']
if not isinstance(key,str) or len(key)<32 or not key.isascii() or any(c.isspace() for c in key):
    sys.exit('Invalid write key.')
root = Path.home() / 'Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents'
if not root.is_dir():
    sys.exit('Enable iCloud Drive for Shortcuts first.')
target = root / 'AgentDrop.json'
config = dict(server=base.rstrip('/'), writeKey=key)
if target.is_symlink():
    sys.exit('Refusing to follow a symlink.')
if target.exists():
    if json.loads(target.read_text()) != config:
        sys.exit('Existing AgentDrop.json differs. No changes made.')
else:
    with os.fdopen(os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as stream:
        json.dump(config,stream)
        stream.flush()
        os.fsync(stream.fileno())
if json.loads(target.read_text()) != config:
    sys.exit('Configuration verification failed.')
print('Verified private Shortcuts/AgentDrop.json')
