// The session's pasteboard. Run by osascript:
//   pasteboard.js copy <session id>     stdin -> the pasteboard
//   pasteboard.js paste <session id>    the pasteboard -> stdout; exit 3 when it holds nothing
//   pasteboard.js release               drops the pasteboard of the session named in the hook JSON on stdin
// Bytes go in and come out as they are.
ObjC.import('AppKit');
ObjC.import('stdlib');

const stdin = () => $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
const board = id => $.NSPasteboard.pasteboardWithName($('session-clipboard.' + id));
const TEXT = $.NSPasteboardTypeString;

function run([act, id]) {
  if (act === 'copy') {
    const data = stdin();
    const b = board(id);
    b.clearContents;
    if (!b.setDataForType(data, TEXT)) $.exit(1);
  } else if (act === 'paste') {
    const data = board(id).dataForType(TEXT);
    if (data.isNil()) $.exit(3);
    $.NSFileHandle.fileHandleWithStandardOutput.writeData(data);
  } else if (act === 'release') {
    const json = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(stdin(), $.NSUTF8StringEncoding));
    const ended = JSON.parse(json).session_id;
    if (ended) board(ended).releaseGlobally;
  } else {
    $.exit(2);
  }
  $.exit(0);
}
