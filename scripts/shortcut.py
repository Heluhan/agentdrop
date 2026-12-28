"""Build the Apple share action. No personal credentials in exported files."""
import plistlib
import sys
import uuid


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
    r'(?:www\.|m\.)?tiktok\.com/(?:@[a-z0-9_.-]+/(?:video|photo)/\d+|t/[a-z0-9_-]+)/?|'
    r'v[mt]\.tiktok\.com/[a-z0-9_-]+/?|'
    r'(?:(?:www|old)\.)?reddit\.com/(?:r/[a-z0-9_]+/)?comments/[a-z0-9]+/?|redd\.it/[a-z0-9]+/?'
    r')(?![a-z0-9_-])'
)

output, = sys.argv[1:]
# Get Type returns localized names. Unknown types stay binary to avoid
# converting a file to its name or OCR text. Only match the type, never the body.
TEXT_TYPE = (r'(?i)^(?:text|rich text|plain text|URL|Safari.*|web page|'
             r'文本|文字|纯文本|純文字|富文本|格式化文本|格式化文字|网页|網頁|网址|網址|連結|链接|'
             r'texte|texto|testo|tekst|テキスト|텍스트|текст)$')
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
    action('notification', WFNotificationActionTitle='AgentDrop · v3',
           WFNotificationActionBody=body, WFNotificationActionSound=False)

# Count incoming items before reading configuration, including when launched directly.
source = dict(Type='ExtensionInput')
count = action('count', WFCountType='Items', Input=token(source))
has_input = action('text.match', text=string('', count), WFMatchTextPattern=r'^[1-9][0-9]*$',
                   ShowWhenRun=False)
folder = dict(displayName='Shortcuts', filename='Documents',
              fileLocation=dict(relativeSubpath='', WFFileLocationType='Shortcuts'))
config_file = action('documentpicker.open', WFFile=folder, WFGetFilePath='AgentDrop.json',
                     WFShowFilePicker=False, WFFileStorageService='iCloud Drive',
                     WFFileErrorIfNotFound=True, WFGetFolderContents=False)
config = action('detect.dictionary', WFInput=token(config_file))
def field(name):
    return action('getvalueforkey', WFDictionaryKey=name, WFGetDictionaryValueType='Value',
                  WFInput=token(config))

base = field('server')
key = field('writeKey')
headers = dict(WFSerializationType='WFDictionaryFieldValue', Value=dict(WFDictionaryFieldValueItems=[
    dict(WFItemType=0, WFKey=string('Authorization'), WFValue=string('Bearer ', key))
]))
def send(mode, ref):
    endpoint = string('', base)
    endpoint['Value']['string'] += '/'+mode+'?receipt=short'
    response = action('downloadurl', WFURL=endpoint, WFHTTPMethod='POST',
                      WFHTTPHeaders=headers, WFHTTPBodyType='File', WFRequestVariable=token(ref))
    notify(string('', response))

shared = branch(has_input)
kind = action('getitemtype', WFInput=token(source))
text_kind = action('text.match', text=string('', kind), WFMatchTextPattern=TEXT_TYPE,
                   WFMatchTextCaseSensitive=False, ShowWhenRun=False)
is_text = branch(text_kind)
shared_text = action('gettext', WFTextActionText=string('', source))
send('drop', shared_text)
otherwise(is_text)
send('file', source)
action('exit')
end(is_text)
otherwise(shared)
clipboard = action('getclipboard')
clip_text = action('gettext', WFTextActionText=string('', clipboard))
matches = action('text.match', text=string('', clip_text),
                 WFMatchTextPattern=POST, WFMatchTextCaseSensitive=False, ShowWhenRun=False)
found = branch(matches)
first = action('getitemfromlist', WFInput=token(matches), WFItemSpecifier='First Item')
link = action('gettext', WFTextActionText=string('', first))
# A URL is a string field. Avoid Shortcuts resolving it as a file upload.
endpoint = string('', base)
endpoint['Value']['string'] += '/drop?receipt=short&format=clip3'
payload = dict(WFSerializationType='WFDictionaryFieldValue', Value=dict(WFDictionaryFieldValueItems=[
    dict(WFItemType=0, WFKey=string('link'), WFValue=string('', link))
]))
response = action('downloadurl', WFURL=endpoint, WFHTTPMethod='POST',
                  WFHTTPHeaders=headers, WFHTTPBodyType='JSON', WFJSONValues=payload)
notify(string('', response))
otherwise(found)
notify('剪贴板里没找到支持的帖子链接。请重新复制，或从分享菜单发送。')
action('exit')
end(found)
end(shared)
workflow = dict(
    WFWorkflowActions=actions, WFWorkflowTypes=['ActionExtension'],
    WFWorkflowHasShortcutInputVariables=True,
    WFWorkflowInputContentItemClasses=['WFURLContentItem','WFStringContentItem','WFSafariWebPageContentItem',
                                       'WFImageContentItem','WFGenericFileContentItem','WFAVAssetContentItem',
                                       'WFPDFContentItem'],
    WFWorkflowIcon=dict(WFWorkflowIconGlyphNumber=59511, WFWorkflowIconStartColor=431817727),
    WFWorkflowClientRelease='18.0', WFWorkflowMinimumClientVersion=900,
    WFWorkflowMinimumClientVersionString='900', WFWorkflowOutputContentItemClasses=[])
with open(output,'wb') as stream:
    plistlib.dump(workflow,stream,fmt=plistlib.FMT_BINARY)
