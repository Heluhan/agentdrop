"""Check Apple Shortcut wiring and clipboard filtering without a personal key."""
import pathlib
import plistlib
import re
import subprocess
import sys
import tempfile
import unittest


def build(mode):
    with tempfile.TemporaryDirectory() as tmp:
        out = pathlib.Path(tmp) / 'test.shortcut'
        script = pathlib.Path(__file__).resolve().parents[1] / 'scripts' / 'shortcut.py'
        subprocess.run([sys.executable, script, 'https://example.org', mode, out], check=True)
        return plistlib.loads(out.read_bytes())['WFWorkflowActions']


class Capture(unittest.TestCase):
    def test_filter(self):
        actions = build('drop')
        pattern = re.compile(next(a['WFWorkflowActionParameters']['WFMatchTextPattern']
                                  for a in actions if a['WFWorkflowActionIdentifier'].endswith('.text.match')))
        for url in ('http://xhslink.com/o/Ab123', 'https://x.com/test/status/1234567',
                    'https://v.douyin.com/abc-1/', 'https://youtu.be/jNQXAC9IVRw',
                    'https://www.youtube.com/watch?v=jNQXAC9IVRw','https://b23.tv/abc123',
                    'https://www.instagram.com/reel/abc123/', 'https://vm.tiktok.com/abc/',
                    'https://www.reddit.com/r/test/comments/abc123/'):
            self.assertEqual(pattern.search('笔记标题 '+url+'?tracking=abc 复制后打开').group(),url)
        for invalid in ('', '123456', 'Bearer password', 'https://example.org/',
                        'https://xhslink.com.evil.example/o/abc','https://x.com/settings'):
            self.assertIsNone(pattern.search(invalid))

    def test_share_and_clipboard_are_separate(self):
        for mode in ['drop','file']:
            actions=build(mode)
            ids=[a['WFWorkflowActionIdentifier'].split('actions.')[1] for a in actions]
            params=[a['WFWorkflowActionParameters'] for a in actions]
            self.assertNotIn('showresult',ids)
            self.assertEqual(ids[-1],'notification')
            self.assertEqual(ids.count('downloadurl'),1)
            request=params[ids.index('downloadurl')]
            self.assertTrue(request['WFURL'].endswith('/'+mode+'?receipt=short'))
            if mode=='file':
                self.assertNotIn('Clipboard',str(actions))
                self.assertEqual(request['WFRequestVariable']['Value']['Type'],'ExtensionInput')
                continue
            self.assertEqual(params[1]['WFInput']['Variable']['Value']['Type'],'ExtensionInput')
            self.assertIn('Clipboard',str(params[ids.index('text.match')]))
            self.assertEqual(params[ids.index('text.match')-1]['WFControlFlowMode'],1)
            self.assertLess(ids.index('exit'),ids.index('downloadurl'))
            self.assertEqual(request['WFRequestVariable']['Value']['OutputUUID'],params[-3]['UUID'])
            self.assertEqual(params[-3]['GroupingIdentifier'],params[1]['GroupingIdentifier'])


if __name__=='__main__':
    unittest.main()
