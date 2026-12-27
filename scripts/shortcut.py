"""Generate an unsigned Apple Shortcut. Sign with macOS shortcuts sign."""
import plistlib
import sys
import uuid
from urllib.parse import urlparse

base, mode, output = sys.argv[1:]
assert mode in ('drop', 'file') and urlparse(base).scheme == 'https'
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

key = action('gettext', WFTextActionText='WRITE_KEY')
source = dict(Type='ExtensionInput')
if mode == 'drop':
    source = action('gettext', WFTextActionText=string('', source))
headers = dict(WFSerializationType='WFDictionaryFieldValue', Value=dict(WFDictionaryFieldValueItems=[
    dict(WFItemType=0, WFKey=string('Authorization'), WFValue=string('Bearer ', key))
]))
response = action('downloadurl', WFURL=base.rstrip('/')+'/'+mode, WFHTTPMethod='POST',
                  WFHTTPHeaders=headers, WFHTTPBodyType='File', WFRequestVariable=token(source))
action('showresult', Text=string('', response))
workflow = dict(
    WFWorkflowActions=actions, WFWorkflowTypes=['ActionExtension'],
    WFWorkflowHasShortcutInputVariables=True,
    WFWorkflowInputContentItemClasses=(['WFURLContentItem','WFStringContentItem','WFSafariWebPageContentItem']
                                      if mode == 'drop' else ['WFImageContentItem','WFGenericFileContentItem','WFAVAssetContentItem']),
    WFWorkflowImportQuestions=[dict(ActionIndex=0, Category='Parameter', ParameterKey='WFTextActionText',
                                    Text='Paste your AgentDrop WRITE_KEY', DefaultValue='')],
    WFWorkflowIcon=dict(WFWorkflowIconGlyphNumber=59511, WFWorkflowIconStartColor=431817727),
    WFWorkflowClientRelease='18.0', WFWorkflowMinimumClientVersion=900,
    WFWorkflowMinimumClientVersionString='900', WFWorkflowOutputContentItemClasses=[])
with open(output,'wb') as stream:
    plistlib.dump(workflow,stream,fmt=plistlib.FMT_BINARY)
