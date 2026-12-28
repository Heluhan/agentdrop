"""Build the Apple share action. No personal credentials in exported files."""
import plistlib
import sys
import uuid
from urllib.parse import urlparse

# Clipboard use is explicit (launch without a share). Match only a post locator.
# Avoid tracking parameters and text next to a copied link.
POST = (
    r'(?i)https?://(?:'
    r'(?:www\.|m\.|mobile\.)?(?:x|twitter)\.com/(?:[a-z0-9_]+|i/web)/status(?:es)?/\d{5,22}|'
    r'(?:www\.)?xhslink\.com/(?:[a-z]/)?[a-z0-9_-]+/?|'
    r'(?:www\.|m\.)?xiaohongshu\.com/(?:explore|discovery/item)/[a-z0-9_-]+/?|'
    r'(?:www\.)?douyin\.com/(?:video|note)/\d+/?|'
    r'v\.douyin\.com/[a-z0-9_-]+/?|'
    r'(?:www\.|m\.)?bilibili\.com/video/(?:BV[a-z0-9]+|av\d+)/?|b23\.tv/[a-z0-9_-]+/?|'
    r'(?:www\.|m\.)?youtube\.com/(?:watch\?v=|shorts/|live/)[a-z0-9_-]{11}|'
    r'youtu\.be/[a-z0-9_-]{11}|'
    r'(?:www\.)?instagram\.com/(?:p|reel)/[a-z0-9_-]+/?|'
    r'(?:www\.)?tiktok\.com/@[a-z0-9_.-]+/video/\d+/?|vm\.tiktok\.com/[a-z0-9_-]+/?|'
    r'(?:(?:www|old)\.)?reddit\.com/(?:r/[a-z0-9_]+/)?comments/[a-z0-9]+/?|redd\.it/[a-z0-9]+/?'
    r')(?![a-z0-9_-])'
)

base, mode, output = sys.argv[1:]
url = urlparse(base)
if mode not in ('drop', 'file') or url.scheme != 'https' or not url.hostname or url.username or url.query or url.fragment:
    sys.exit('Expected an HTTPS server base URL and drop or file.')
actions = []

def action(name, **kwargs):
    ident = str(uuid.uuid4()).upper()
    actions.append(dict(WFWorkflowActionIdentifier='is.workflow.actions.' + name,
                        WFWorkflowActionParameters=dict(UUID=ident, **kwargs)))
    return dict(Type='ActionOutput', OutputUUID=ident)

def token(value):
    return dict(WFSerializationType='WFTextTokenAttachment', Value=value)

def string(prefix, ref=None):
    data = {'string': prefix}
    if ref:
        data['attachmentsByRange'] = {'{%d, 1}' % len(prefix): ref}
        data['string'] += '\ufffc'
    return dict(WFSerializationType='WFTextTokenString', Value=data)

def branch(ref):
    group = str(uuid.uuid4()).upper()
    action('conditional', GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=100,
           WFInput=dict(Type='Variable', Variable=token(ref)))
    return group

def otherwise(group):
    action('conditional', GroupingIdentifier=group, WFControlFlowMode=1)

def end(group):
    return action('conditional', GroupingIdentifier=group, WFControlFlowMode=2)

def notify(body):
    action('notification', WFNotificationActionTitle='AgentDrop',
           WFNotificationActionBody=body, WFNotificationActionSound=False)

key = action('gettext', WFTextActionText='WRITE_KEY')
source = dict(Type='ExtensionInput')
if mode == 'drop':
    shared = branch(source)
    action('gettext', WFTextActionText=string('', source))
    otherwise(shared)
    matches = action('text.match', text=string('', dict(Type='Clipboard')),
                     WFMatchTextPattern=POST, WFMatchTextCaseSensitive=False, ShowWhenRun=False)
    found = branch(matches)
    first = action('getitemfromlist', WFInput=token(matches), WFItemSpecifier='First Item')
    action('gettext', WFTextActionText=string('', first))
    otherwise(found)
    notify('请先复制一条支持的社媒帖子链接')
    action('exit')
    end(found)
    source = end(shared)

headers = dict(WFSerializationType='WFDictionaryFieldValue', Value=dict(WFDictionaryFieldValueItems=[
    dict(WFItemType=0, WFKey=string('Authorization'), WFValue=string('Bearer ', key))
]))
response = action('downloadurl', WFURL=base.rstrip('/')+'/'+mode+'?receipt=short', WFHTTPMethod='POST',
                  WFHTTPHeaders=headers, WFHTTPBodyType='File', WFRequestVariable=token(source))
notify(string('', response))
workflow = dict(
    WFWorkflowActions=actions, WFWorkflowTypes=['ActionExtension'],
    WFWorkflowHasShortcutInputVariables=True,
    WFWorkflowInputContentItemClasses=(['WFURLContentItem','WFStringContentItem','WFSafariWebPageContentItem']
                                      if mode == 'drop' else ['WFImageContentItem','WFGenericFileContentItem','WFAVAssetContentItem']),
    WFWorkflowImportQuestions=[dict(ActionIndex=0, Category='Parameter', ParameterKey='WFTextActionText',
                                    Text='粘贴 AgentDrop 写入密钥，无需添加 Bearer', DefaultValue='')],
    WFWorkflowIcon=dict(WFWorkflowIconGlyphNumber=59511, WFWorkflowIconStartColor=431817727),
    WFWorkflowClientRelease='18.0', WFWorkflowMinimumClientVersion=900,
    WFWorkflowMinimumClientVersionString='900', WFWorkflowOutputContentItemClasses=[])
with open(output,'wb') as stream:
    plistlib.dump(workflow,stream,fmt=plistlib.FMT_BINARY)
