# Setup — read when a script or an MCP tool stops on a missing or refused prerequisite

The plugin root is the folder above this file's folder. What the user installs and applies for, with the links, is `README.md` §준비 there; give the user the row that is missing, not the whole section.

- A key comes from its environment variable or, on macOS, its login Keychain item: address search `JUSO_CONFM_KEY` or `api-key/juso-go-kr`; deals `DATA_GO_KR_SERVICE_KEY` or `api-key/data-go-kr`.
- A key's value stays out of the chat, a file and a command line. The user stores it as README §준비 says; `security find-generic-password -s <item>` without `-w` shows only whether the item exists.
- The application itself, with its identity check and its consent boxes, is the user's own act.
- `python3` or `npx` not found, or the MCP server not connected → the README's first table; `node -v` must read 22 or later.
- Address search `승인키가 없습니다` → no key stored. `E0001` → a refused key: the script's hint says when its last `=` was lost in copying; otherwise it is another API's key (this plugin uses the 도로명주소 검색 API, not the 팝업 API) or an expired development key.
- Deals `키가 설정되지 않았습니다` → no key stored; after it is stored, the MCP server has to be restarted (`/mcp`, or a new session).
- Deals `미신청` or `키 오류 또는 미신청` → `bash <plugin root>/scripts/korea-realestate.sh doctor` lists each dataset's state. All thirteen refused → the key is wrong or nothing was applied for; some refused → those datasets need an 활용신청, or their 24 months have run out.
- An approval can take up to an hour to work.
