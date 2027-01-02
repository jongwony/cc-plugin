#!/bin/bash
# SessionEnd hook: releases the ended session's pasteboard. The hook's JSON comes on stdin.
[ "$(uname)" = Darwin ] || exit 0
exec /usr/bin/osascript -l JavaScript "$(dirname "$0")/pasteboard.js" release
