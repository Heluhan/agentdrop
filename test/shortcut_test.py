"""Check Apple Shortcut wiring and clipboard filtering without a personal key."""
import pathlib
import plistlib
import re
import subprocess
import sys
import tempfile
import unittest


def build():
    with tempfile.TemporaryDirectory() as tmp:
        out = pathlib.Path(tmp) / 'test.shortcut'
        script = pathlib.Path(__file__).resolve().parents[1] / 'scripts' / 'shortcut.py'
        subprocess.run([sys.executable, script, out], check=True)
        return plistlib.loads(out.read_bytes())


class Capture(unittest.TestCase):
    def test_filter(self):
        actions = build()['WFWorkflowActions']
        pattern = re.compile(next(a['WFWorkflowActionParameters']['WFMatchTextPattern']
                                  for a in actions if a['WFWorkflowActionIdentifier'].endswith('.text.match') and 'https?' in str(a)))
        for url in ('http://xhslink.com/o/Ab123', 'https://x.com/test/status/1234567',
                    'https://v.douyin.com/abc-1/', 'https://youtu.be/jNQXAC9IVRw',
                    'https://www.youtube.com/watch?v=jNQXAC9IVRw','https://b23.tv/abc123',
                    'https://www.instagram.com/reel/abc123/', 'https://vm.tiktok.com/abc/',
                    'https://vt.tiktok.com/ZS-a_B/', 'https://www.tiktok.com/t/ZT123/',
                    'https://www.tiktok.com/@name.a/photo/12345', 'https://m.tiktok.com/@a/video/12345',
                    'https://www.reddit.com/r/test/comments/abc123/'):
            self.assertEqual(pattern.search('笔记标题 '+url+'?tracking=abc 复制后打开').group(),url+'?tracking=abc')
        for url in ('https://example.org/', 'https://x.com/settings',
                    'https://new.example:8080/中文?q=1&lang=zh#part',
                    'https://example.com/wiki/Title_(year)', 'HTTP://example.test/a?b=%2F',
                    'https://example.test/share?token=A+B=='):
            self.assertEqual(pattern.search('【'+url+'】 https://other.test').group(),url)
        sample=r'4.30 复制打开抖音😭 https\://v.douyin.com/Example/ x@s.Rx 04/27'
        self.assertEqual(pattern.search(sample).group(),r'https\://v.douyin.com/Example/')
        self.assertEqual(pattern.search('链接 https://new.example/post。后面是文案').group(),'https://new.example/post')
        for invalid in ('', '123456', 'Bearer password', 'https://', 'file:///tmp/test', 'https:///bad'):
            self.assertIsNone(pattern.search(invalid))

    def test_type_detection(self):
        actions=build()['WFWorkflowActions']
        regex=re.compile(next(a['WFWorkflowActionParameters']['WFMatchTextPattern']
                              for a in actions if a['WFWorkflowActionIdentifier'].endswith('.text.match') and 'Safari' in str(a)))
        for name in ('URL','Safari Web Page','Safari 网页','文本','文字','Text','Rich Text','網址'):
            self.assertTrue(regex.fullmatch(name),name)
        for name in ('File','Image','Video','PDF','文件','图片','影片','unknown'):
            self.assertFalse(regex.fullmatch(name),name)

    def test_routes_and_configuration(self):
        workflow=build()
        classes=workflow['WFWorkflowInputContentItemClasses']
        for kind in ('URL','String','Image','AVAsset','GenericFile','PDF','SafariWebPage'):
            self.assertIn('WF'+kind+'ContentItem',classes)
        actions=workflow['WFWorkflowActions']
        ids=[a['WFWorkflowActionIdentifier'].split('actions.')[1] for a in actions]
        params=[a['WFWorkflowActionParameters'] for a in actions]
        self.assertNotIn('WRITE_KEY',str(workflow))
        self.assertNotIn('https://example.org',str(workflow))
        self.assertNotIn('showresult',ids)
        self.assertEqual(ids.count('documentpicker.open'),1)
        file=params[ids.index('documentpicker.open')]
        self.assertEqual(file['WFGetFilePath'],'AgentDrop.json')
        self.assertFalse(file['WFShowFilePicker'])
        refs={x['WFDictionaryKey']:x['UUID'] for x in params if 'WFDictionaryKey' in x}
        self.assertEqual(set(refs),{'writeKey','server'})
        uploads=[i for i,name in enumerate(ids) if name=='downloadurl']
        self.assertEqual(len(uploads),3)
        for index,mode in zip(uploads,['drop','file','drop']):
            request=params[index]
            self.assertIn(refs['server'],str(request['WFURL']))
            self.assertIn(refs['writeKey'],str(request['WFHTTPHeaders']))
            self.assertNotIn(refs['writeKey'],str(request['WFURL']))
            self.assertTrue(request['WFURL']['Value']['string'].endswith('/'+mode+'?receipt=short'+('&format=clip3' if index==uploads[-1] else '')))
            self.assertEqual(ids[index+1],'notification')
        explicit,binary,plain=uploads
        self.assertEqual(params[explicit]['WFRequestVariable']['Value']['OutputUUID'],params[explicit-1]['UUID'])
        self.assertEqual(params[plain]['WFHTTPBodyType'],'JSON')
        self.assertIn(params[plain-1]['UUID'],str(params[plain]['WFJSONValues']))
        self.assertEqual(params[plain+1]['WFNotificationActionTitle'],'AgentDrop · v4')
        self.assertEqual(params[binary]['WFRequestVariable']['Value']['Type'],'ExtensionInput')
        self.assertEqual(ids[binary+2],'exit')
        shared=params[ids.index('conditional')]
        self.assertEqual(ids[0],'count')
        self.assertEqual(params[0]['Input']['Value']['Type'],'ExtensionInput')
        self.assertIn(params[1]['UUID'],str(shared))
        clip=[i for i,name in enumerate(ids) if name=='getclipboard']
        self.assertEqual(len(clip),1)
        self.assertGreater(clip[0],binary+2)
        self.assertEqual(params[clip[0]-1]['WFControlFlowMode'],1)
        self.assertEqual(params[clip[0]-1]['GroupingIdentifier'],shared['GroupingIdentifier'])
        self.assertEqual(ids[plain-2],'getitemfromlist')
        self.assertIn(params[plain-2]['UUID'],str(params[plain-1]))
        self.assertEqual(params[-1]['GroupingIdentifier'],shared['GroupingIdentifier'])


if __name__=='__main__':
    unittest.main()
