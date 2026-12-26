# Skydive 분석: Claude에서 부를 수 있는가

조사일: 2026-12-15 두 번, 2026-12-16 재확인, 2026-12-16~17과 19~20일 게스트 시험, 25~26일 첫 실제 사용과 원인 조사 (KST) · 대상: Skydive 26.1213.1002518, ChatGPT 데스크톱 26.1212.21740과 그 안의 codex-cli 0.178.0-alpha.5, 따로 설치된 codex-cli 0.177.4(재확인 때는 0.178.0), macOS 27.0.1

## 결론

- **Claude가 Skydive를 부르는 지원된 방법은 없습니다.** 여기서 "지원된 방법"은 외부 프로그램이 쓰도록 만든 것이라고 OpenAI 공식 문서가 밝힌 인터페이스만 뜻합니다. API, CLI, MCP 서버, URL 스킴, AppleScript, 서비스, 단축어 동작 가운데 그런 것이 하나도 없습니다.
- 앱 번들의 `Info.plist` 선언이나 Codex 스키마의 항목은 macOS나 도구에 무언가 등록되어 있다는 근거일 뿐, OpenAI가 외부 호출을 지원한다는 근거가 아닙니다. 그런 것이 나오면 확인되지 않은 단서로 기록합니다. 이번 조사에서 나온 단서는 헬퍼의 LaunchAgent가 선언한 Mach 서비스와 `Info.plist`의 `SkydiveSupports*` 값 네 개입니다. 둘 다 외부 프로그램이 쓰도록 만든 것이라고 밝힌 문서가 없습니다.
- 문서에 있는 시작 방법은 사람이 쓰는 세 가지, 곧 ChatGPT 앱의 버튼, Dock 아이콘, 키보드 단축키뿐입니다.
- **지원되지 않는 방법으로는 일을 맡길 수 있습니다.** 화면 조작 도구 ocu로 Skydive 창에 요청을 넣고, 질문을 읽어 답하고, 멈추고, 끄는 것을 게스트 맥에서 확인했습니다(아래 "게스트 시험"). 요청이 들어갔는지와 끝났는지는 Skydive가 남기는 작업 기록으로 압니다(아래 "게스트 안의 Return과 작업 기록"). 플러그인의 스킬은 이 방법을 쓰며, OpenAI가 지원하는 연동이 아니라고 밝힙니다.
- 두 번째 조사에서 `~/.codex/skydive/Skydive.app` 번들의 파일을 모두 분류하고, ChatGPT 앱에 들어 있는 Codex의 app-server 프로토콜 스키마를 새로 확인했습니다. 12월 16일에는 공식 문서 전체 검색과 앱·CLI 확인을 다시 했습니다. 결론은 바뀌지 않았습니다.

이 결론은 아래 "확인 범위"에 적은 자료에 한합니다. 문서에 없는 내부 인터페이스가 없다는 뜻은 아닙니다.

## Skydive가 하는 일

말이나 글로 요청하면 Mac 화면을 실시간 영상으로 보면서 클릭하고, 입력하고, 스크롤합니다. 화면 위에 글과 그림을 얹어 어디를 누를지 알려 줄 수도 있습니다 [1][2]. 모델은 GPT-6.1 Terra입니다 [4].

| 항목 | 내용 | 출처 |
| -- | -- | -- |
| 쓸 수 있는 계정 | EEA·영국·스위스 밖의 Pro, 모든 지원 지역의 Business Premium. Plus와 Business Standard는 제외. macOS 26 이상 | [1][2] |
| 시작 | ChatGPT 사이드바, Dock 아이콘, 단축키(기본 Control + Space) | [2][3] |
| 입력 전환 | Command + D로 음성과 입력을 전환 | [2] |
| 중지 | Stop, 또는 1초 안에 Esc 두 번 | [1][2] |
| 사용량 | ChatGPT Work·Codex와 공유. 말이 없어도 듣는 동안 소모. 포함된 사용량을 다 써도 크레딧이 있으면 작업이 이어지며 크레딧을 씀(모델 속도 Default에서 1분에 50, Pro 500에만 있는 Fastest에서 1분에 500). Business 워크스페이스에서 자동 충전이 켜져 있으면 크레딧이 추가로 결제될 수 있음. 크레딧도 없으면 세션이 끝남 | [2] |
| 자동 일시 정지 | 5시간 또는 주간 사용량이 50% 이상인 것을 처음 확인했을 때 | [2] |
| 확인 절차 | 메시지 전송, 파일 영구 삭제 같은 일부 동작 전에 검토를 요청하고 몇 초 멈춤 | [3] |
| 주간 사용 시간 추정 | Pro 100과 Business Premium 5시간, Pro 200 10시간, Pro 500 25시간(Fastest는 2.7시간) | [3] |

## 호출 경로 확인

표에서 확인한 위치는 다음과 같습니다.

- Skydive 본체: `~/.codex/skydive/Skydive.app/Contents/Info.plist`
- 헬퍼: 본체 번들의 `Contents/SharedSupport/SkydiveHelper.app/Contents/Info.plist`와 `Contents/Library/LaunchAgents/SkydiveHelper.plist`
- ChatGPT 앱: `/Applications/ChatGPT.app/Contents/Info.plist`
- ChatGPT 앱 안의 Codex CLI: `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`

| 확인한 경로 | 관찰 | 근거 |
| -- | -- | -- |
| 공식 문서 | Skydive가 나오는 쪽은 기능 설명, 기능 목록, 새 소식, 요금, 통합 매뉴얼뿐. 문서 전문 파일에는 기능 설명과 새 소식에만 나옴. 색인과 전문 파일에 없는 변경 기록에는 12월 14일 출시 항목이 있음. 어디에도 호출 방법은 없음 | [5][10][11] |
| Skydive 기능 쪽과 도움말 | 시작은 버튼과 단축키, 중지는 Stop과 Esc 두 번뿐이고 프로그램용 경로는 없음 | [1][2] |
| OpenAI API 문서 전문 | "Skydive"가 한 번도 나오지 않음. 같은 파일에서 "responses"는 4,678줄에 나옴 | [6] |
| `codex://` 링크 | 목록에 Skydive가 없음. `prompt=`는 새 채팅의 입력창만 채우고 보내지 않음 | [7] |
| Codex CLI | 설치된 0.177.4와 0.178.0, ChatGPT 앱 안의 0.178.0-alpha.5 모두 최상위와 `app`, `app-server`, `mcp`, `exec`, `remote-control`, `plugin`, `features`, `debug`의 `--help`에 `sky`, `dive`, `hyperdrive`가 없음. 0.177.4의 `mcp-server`에도 없고, 0.178.0과 0.178.0-alpha.5에는 `mcp-server` 명령 자체가 없음. `features list`에는 `computer_use`만 있음 | 로컬 실행 |
| ChatGPT 앱에 들어 있는 Codex 플러그인과 스킬 | `/Applications/ChatGPT.app/Contents/Resources`에 있는 `plugins/openai-bundled`의 플러그인 12개와 `skills` 폴더, 텍스트 파일 전부(363개 중 바이너리 제외)에서 `skydive`, `sky.dive`, `hyperdrive`가 0번 | `grep -rIil` |
| Codex Computer Use 플러그인 | `computer-use` 플러그인의 스킬이 `@oai/sky` 패키지로 `click`, `type_text`, `get_app_state` 같은 앱 조작 함수를 제공함. Skydive 전용 함수나 Skydive에 요청을 넘기는 함수는 없음. 다만 `get_app_state`는 이름을 준 앱이 꺼져 있으면 백그라운드에서 켠다고 적혀 있어 Skydive도 켤 수 있을 것으로 보임(추론, 시험하지 않음). 어느 앱에나 쓰는 조작 기능이지, 문서가 밝힌 Skydive 호출 방법은 아님. 플러그인 버전 `1.0.1002518`의 끝자리가 Skydive 빌드 번호 `1002518`과 같음 | 그 플러그인의 `plugin.json`, `SKILL.md` |
| Codex app-server 프로토콜 | `codex app-server generate-json-schema --experimental --out <폴더>`로 세 버전의 스키마를 만들어 검색. 0.178.0과 0.178.0-alpha.5는 499개, 0.177.4는 495개 파일에서 `skydive`·`sky.dive`가 0번. 0.178.0과 0.178.0-alpha.5에서는 `hyperdrive`도 0번. `ComputerUse*` 정의만 있음 | 로컬 실행 |
| 앱의 URL 스킴, 서비스, 문서 형식 | Skydive 본체와 헬퍼에 `CFBundleURLTypes`, `NSServices`, `CFBundleDocumentTypes` 없음. ChatGPT 앱의 URL 스킴은 `codex` 하나 | 각 `Info.plist` |
| AppleScript | `NSAppleScriptEnabled`, `OSAScriptingDefinition`, `.sdef` 없음. ChatGPT 앱은 `NSAppleScriptEnabled`가 `false` | 같은 파일, 번들 목록 |
| 단축어(App Intents), SiriKit | Skydive에 `Metadata.appintents`, `NSUserActivityTypes`, `INIntentsSupported`가 없음. 본체가 `Intents.framework`에 연결되지만 선언한 동작은 없음. ChatGPT 앱은 `INSendMessageIntent`와 `NSUserActivityTypeBrowsingWeb`만 선언 | 번들 목록, `Info.plist`, `otool -L` |
| 확인되지 않은 단서 | 헬퍼의 LaunchAgent가 Mach 서비스 `com.openai.sky.dive.agent`를 선언. 본체의 `SkydiveSupports*` 값 네 개가 참(이름은 아래 "관찰"). 외부 프로그램용이라고 밝힌 문서는 없음 | `SkydiveHelper.plist`, 본체의 `Info.plist` |

Codex의 `computer_use` 기능은 있지만, 공식 문서가 Skydive와 따로 설명하는 다른 기능입니다 [3][8]. 이것을 부르는 것은 Skydive를 부르는 것이 아닙니다. 빌드 번호가 같아 같은 코드에서 나온 것으로 보이지만(추론), 프로그램이 부를 수 있는 쪽은 Computer Use뿐입니다.

### 쓰지 않은 우회로

- **헬퍼의 Mach 서비스 호출**: 문서에 없는 내부 통로라서 접근하지 않았습니다.
- **ChatGPT 앱 내부 코드 읽기**: ChatGPT 앱이 Skydive를 켜는 코드는 `app.asar`(압축된 JavaScript)와 `native/sky.node`(컴파일된 arm64 모듈)에 있을 것으로 보입니다. 거기서 통로를 찾아도 문서에 없는 내부 통로이므로 풀거나 불러오지 않았습니다.
- **`open`에 요청을 실어 보내기**: `open`은 막대를 열 뿐이고(플러그인도 여는 데만 씀), 요청을 넘기는 인자나 결과를 돌려받는 통로는 문서에 없습니다. 앱이 실행 인자를 어떻게 처리하는지는 관찰하지 않았습니다.

## 게스트 시험

2026년 12월 16일과 17일에 게스트 맥(macOS 27.2, Skydive 26.1214.1002552)에서 저장도 전송도 하지 않는 TextEdit 작업으로 시험했습니다.

**관찰**

| 항목 | 결과 |
| -- | -- |
| 글 넣기 | 게스트 안의 ocu `setValue`로 됨. 값이 들어가고도 오류를 돌려줄 때가 있어, 다시 읽은 값으로 판단해야 함 |
| 실행 | VM 창으로 보낸 Return은 실행됨. 17일에는 게스트 안에서 소프트웨어로 만든 키(ocu의 `auto`와 `sky_key`, 가상 머신 도구의 키 입력)가 들어가지 않았음. 커서가 입력창에 있었는지는 기록하지 않았음. 19일에는 커서가 입력창에 있으면 ocu의 키가 들어감(아래 "게스트 안의 Return과 작업 기록"). 줄바꿈을 값으로 넣으면 줄만 늘고, 입력창에 확인 동작이나 전송 버튼은 없음 |
| 빗나간 Return | TextEdit이 맨 앞에 있을 때 VM 창으로 보낸 Return이 TextEdit에 들어가 빈 줄을 만듦. 막대의 파란 테두리는 그때도 보였음 |
| 받을 준비 | 막대에 `Control computer` 자리표시 글이 남아 있으면 값이 읽혀도 실행되지 않음. Dock 아이콘이나 `open -b`로 열면 사라지고, 앱만 앞으로 가져오면 남음 |
| 질문 | 막대 아래의 글로 읽힘(예: `Which word should I type: red or blue?`). 화면에는 같은 글이 막대 아래와 문서 위에 함께 보임. 같은 방법으로 답하면 이어서 작업함 |
| 진행 중 표시 | 막대의 Stop 버튼 폭이 8에서 24로 커지고, ChatGPT 사이드바 버튼의 이름이 `Skydive 중지`로 바뀜. 작업이 끝나면 둘 다 돌아옴. 시작하고 몇 초 동안은 Stop 버튼 폭이 아직 8이어서, 폭만으로는 쉬고 있다고 볼 수 없음 |
| 창 고르기 | 작업 중에는 ocu가 막대 대신 화면 전체를 덮는 빈 창을 고름. 막대의 창 번호를 지정하면 읽힘 |
| 멈추기 | 사이드바 아래쪽의 `Skydive 중지` 버튼(가로세로 36의 아이콘)으로 됨. 600까지 쓰는 작업이 358에서 멈추고 더 쓰지 않음 |
| 끄기 | 600까지 쓰는 작업이 도는 중에 앱을 보통 방법으로 종료하자 575에서 멈추고, 그 뒤 10초 동안 더 쓰지 않음. 확인 창은 뜨지 않음. 0.4.5로 했을 때는 115에서, 0.5.13으로 했을 때는 900까지 쓰던 작업이 50에서 멈추고 6~10초 뒤에도 그대로였음(한 번씩 시험) |
| 끈 뒤 다시 켜기 | 첫 `open`은 두 번 모두 실패. 앱이 켜지고 11초쯤에 막대 창이 나타나지만, 맨 앞에 오지 않고 입력창도 없음. 한 번 더 열면 두 번 모두 됨. 6초마다 다시 여는 0.4.5의 `open`은 한 번에 두 번 모두 됐고 10초쯤 걸림. 그러나 Mac이 몹시 바쁠 때(부하 190~270) 같은 방식의 0.5.11은 열 번 중 아홉 번 실패함. 켜지는 중에 5초마다 `open -b`를 보내자 세 번째 뒤에 앱이 사라졌고, 이유는 모름. 창이 뜬 것을 보고 다시 여는 방식은 같은 조건에서 여덟 번 모두 됐고 13~29초 걸림. 0.5.12부터 이 방식을 씀. 0.5.13으로는 세 번 모두 됐고, 게스트를 켠 직후에는 47초 걸림 |
| 작업이 끝났을 때 | 그냥 끝낸 작업에서는 화면에 아무 글도 보이지 않음. 글을 보여 달라고 한 작업에서도 보지 못함(끝날 때 캡처가 6초 비어 있음). "끝나면 화면에서 더 할 일이 있는지 물어보라"고 한 작업에서는 질문이 문서 위에 크게 남음. 이때 막대에는 작업도 글도 없다고 읽혀서, 이 질문은 스크린샷으로만 알 수 있음(한 번씩 시험). Return을 보내고 79초가 지나도 남아 있었고, 다음 작업이 도는 동안에도 앞 작업의 질문이 그대로 보임. Skydive를 끄면 사라짐 |
| 이어서 맡기기 | 작업이 끝난 뒤 "아까 그 문서에"라고 새 요청을 넣자 같은 문서에 이어서 씀(한 번 시험) |
| 사용량 안내 | `Weekly usage · 11%`가 몇 초 동안 막대의 글로 읽힘. 한 번은 이 글 때문에 `fill`이 멈췄고, 질문과 함께 뜨면 두 줄로 읽힘 |
| 긴 문서 | ocu의 `query`가 값을 1,000자에서 자름. 끝까지 쓴 문서가 중간에 멈춘 것처럼 보였음 |

플러그인의 명령만으로 요청과 답을 여섯 번 보냈고 모두 들어갔습니다. 앞의 두 번(17일 2시 5분과 8분)은 막대를 창 번호로 찾기 전의 코드였고, 그 코드는 떠 있는 질문을 읽지 못했습니다. 뒤의 네 번(2시 10분~13분)은 창 번호로 찾는 0.2.0의 코드로 보냈습니다.

17일 3시 17분~36분에는 0.3.1의 코드로 요청과 답을 아홉 번 더 보냈고 모두 들어갔습니다. 그중 짧은 작업 세 번은 `submit`이 확인하기 전에 끝나서, 들어갔는데도 `submit_unconfirmed`로 나왔습니다. 질문에 `--reply-to`로 답하기와 새 `stop`은 한 번씩 시험했고 모두 됐습니다. 한 번은 ocu가 답하지 않아 Return을 보내기 전에 끝났고, 다시 실행하자 됐습니다. 끈 뒤 한 번에 다시 켜도록 고친 `open`은 그 뒤에 바꾼 것이라 이때는 게스트에서 시험하지 못했습니다.

0.4.0부터 플러그인은 작업이 도는지와 끝났는지를 코드로 추측하지 않습니다. 위의 진행 중 표시와 사이드바 버튼을 읽던 명령(`watch`, `stop`, `--reply-to`)을 없애고, 진행과 질문과 끝은 캡처로, 멈추기는 앱 종료로 합니다. 0.4.1부터는 요청이 들어갔는지도 추측하지 않고, `submit`은 Return을 보내는 명령이 오류 없이 끝났는지와 그 뒤 입력창의 글만 알려 줍니다.

17일 16시 3분~6분에는 0.4.5의 코드로 요청을 세 번 보냈고 모두 들어갔습니다. `submit`이 Return 뒤에 읽은 입력창은 세 번 모두 비어 있었습니다. 시험하는 동안 게스트에 ChatGPT가 켜져 있지 않았지만 작업은 됐습니다. 앞 작업의 질문이 남는 것을 보고, 0.5.1부터는 요청마다 다른 말로 묻게 합니다.

17일 19시 40분~46분에는 0.5.5의 코드로 요청과 답을 네 번 보냈고 모두 들어갔습니다. 게스트를 켜고 2분쯤 뒤에 ChatGPT와 Skydive가 모두 꺼진 상태에서 시작했고, 첫 `open`부터 됐습니다. 더 본 것은 다음과 같습니다(한 번씩 시험).

- Skydive가 글을 쓰는 중에 `open`을 하면 Skydive가 맨 앞으로 오고 쓰기가 멈춥니다. 잠시 뒤 스스로 TextEdit으로 돌아가 이어서 끝까지 썼습니다.
- 질문이 뜨기 전에 `open`을 하고 답을 채우면, Skydive가 다른 앱을 다시 맨 앞에 세워 `not_frontmost`로 끝납니다. 한 번 더 `open`을 하자 답이 들어갔습니다.
- 작업 중에 한 질문의 글은 답이 들어가고 2초 뒤에 사라졌습니다. 다음 작업까지 남는 것은 작업 끝의 질문입니다.
- `Slow connection`도 사용량 안내처럼 막대 아래에 뜹니다.
- 게스트의 ocu에서 `getAXState`에 `textLimit: "max"`를 주어도 300줄짜리 문서가 다 나오지 않았습니다. 이유는 모릅니다. 그래서 0.5.8부터 스킬은 긴 문서를 저장된 파일로 읽거나 스크롤하며 캡처합니다.

### 게스트 안의 Return과 작업 기록

[skydive-mac-cli](https://github.com/PallavAg/skydive-mac-cli) 1.1.0의 코드를 읽고 두 가지를 얻었습니다. 입력창에 커서가 있는 것을 확인한 뒤 Skydive 프로세스에 키를 보내는 것, 그리고 Skydive의 작업 저장소에서 요청의 기록을 읽는 것입니다. 2026년 12월 19일 23시 50분~24시에 같은 게스트(macOS 27.2, Skydive 빌드 1002552, 게스트의 ocu 1.1.2)를 새로 켜고, 저장하지 않는 TextEdit 작업으로 시험했습니다.

**관찰: Return**

- `open` 뒤에 ocu가 읽은 포커스는 입력창이었고, 게스트 안의 ocu가 만든 글자와 Return(`auto`)이 들어갔습니다. 요청과 답, 작업 중에 보낸 글까지 여덟 번 보냈고 모두 들어갔습니다.
- 커서가 없는 입력창에 `setValue`로 글을 넣으면 값은 읽히지만 자리표시 글이 남고, Return은 `auto`와 `sky_key` 모두 들어가지 않았습니다. Skydive를 앞으로만 가져와도 같았습니다. 입력창을 눌러 커서를 두자 넣은 글이 지워졌습니다.
- 글과 커서가 있으면 TextEdit이 맨 앞에 있어도 Return은 Skydive에 들어갔고, TextEdit의 문서는 바뀌지 않았습니다(한 번 시험).
- 작업 중에 `open`을 하고 글을 채우는 사이 TextEdit이 다시 맨 앞에 왔지만, 글과 Return은 들어갔습니다(한 번 시험).

17일에 들어가지 않은 까닭은 다 설명되지 않습니다. 그때는 포커스를 기록하지 않았고, ocu와 Skydive의 버전은 같습니다.

**관찰: 작업 기록**

저장소는 `~/Library/Application Support/com.openai.sky.dive/Tasks/<64자 폴더>/primary.sqlite3`이고 버전은 4입니다. 요청마다 기록이 하나 생기고, 그 기록에 상태(`state`)와 끝난 까닭(`reason`)이 있습니다.

| 상황 | 기록 |
| -- | -- |
| 요청이 들어감 | 새 기록이 `active`로 생김. 대개 1초 안이지만, 막대에 `Skydive is unavailable`이 떠 있던 때에는 입력창이 비고 3초쯤 뒤에 생김. 그 작업도 끝까지 됨 |
| 작업이 끝남 | `done`. 까닭은 비어 있거나 `success` |
| 질문을 띄우고 기다림 | `active` 그대로. 도는 작업과 구별되지 않음 |
| 질문에 답하거나 작업 중에 글을 보냄 | 그 글의 기록이 `queued`로 따로 생기고, 도는 작업에 전해지면 먼저 `done`이 됨. 질문에 보낸 답은 1~2초, 글을 쓰는 중에 보낸 글은 4초쯤 걸렸음. 처음 요청의 기록은 작업이 끝날 때 `done`이 됨 |
| 작업 중에 Skydive를 끔 | `done`, 까닭은 `appQuit`. 앱이 꺼진 뒤에도 읽힘 |

12월 20일 0시 3분~5분에는 0.6.0의 명령만으로 열 번을 보냈습니다. 꺼진 Skydive를 켜는 것부터 한글 요청, 질문에 답하기, 짧은 요청 다섯 번 잇기, 계산기와 TextEdit을 오가는 작업, 작업 중에 끄기까지 했고 모두 `taken`으로 나왔습니다. `open`을 하지 않고 채운 글은 `draft_not_accepted`로 막혔습니다. 끝났다고 읽힌 작업은 화면에서도 끝나 있었고, 500까지 쓰던 작업은 끄자 300에서 멈추고 `appQuit`로 읽혔습니다. 짧은 요청 다섯 번 가운데 두 번은 `round`가 `Round`로 들어갔는데도 기록은 똑같이 `done`이었습니다. 그래서 결과는 따로 비교해야 합니다.

앞선 시험이 남긴 기록에는 까닭이 `paused`인 것도 세 개 있습니다. 어떤 때 생기는지는 보지 못했습니다.

0.6.0부터 플러그인은 이 두 가지를 씁니다. 저장소를 읽는 것은 choi가 2026년 12월 19일에 게스트에서 Claude가 보낸 요청의 기록에 한해 허락했고, 20일에는 그 기록의 칸을 거르지 말라고 했습니다. 저장소는 문서에 없는 내부 파일이라 앱이 바뀌면 달라질 수 있고, 버전이나 모양이 다르면 읽지 않고 캡처로 봅니다.

0.6.2부터 `submit`은 Return을 보내기 전에 마지막 기록의 번호를 읽어 `after`로 알려 주고, `task`는 그 뒤에 생긴 기록에서 Claude가 보낸 글과 똑같은 요청을 찾아 상태와 까닭을 읽습니다. 0.6.0과 0.6.1은 모든 기록에 상태가 있는지 세었고, `task`는 번호만 맞으면 어느 기록이든 읽었습니다.

12월 20일 0시 25분~26분에는 0.6.2의 코드로 네 번을 보냈고 모두 `taken`이었습니다. `submit`은 2.4~3.4초 걸렸습니다.

- 질문을 띄우고 기다리는 동안 요청의 기록은 `active`였고, 답을 보내자 답과 요청의 기록이 차례로 끝났습니다.
- 요청의 기록이 끝난 뒤에 보낸 글은 `queued`가 아니라 `active`로 시작했고, 그 글이 시킨 일을 한 뒤에 `done`이 됐습니다(한 번 시험).
- 450까지 쓰던 작업은 끄자 193에서 멈췄고, 꺼진 뒤에도 `appQuit`로 읽혔습니다.

같은 날 Claude가 시험하며 보낸 요청의 기록(54~78번)에서 본 칸은 다음과 같습니다.

- 제목(`title`)은 Skydive가 붙입니다. 시작할 때는 비어 있고, 짧은 작업에서는 끝까지 비어 있습니다. 질문이 떠 있는데도 비어 있던 적이 있어, 비어 있다는 것으로는 아무것도 알 수 없습니다.
- `success`는 제목이 있는 기록에만 나왔습니다. 짧은 작업과 답은 까닭 없이 끝났습니다.
- `changed`는 질문을 기다리는 동안 그대로였지만, 긴 글을 쓰는 작업에서도 13초 동안 그대로였습니다. 질문이 떴다는 표시로는 쓸 수 없습니다.
- `created`에서 `deactivated`까지가 작업에 걸린 시간입니다(77번은 41.8초). 시각은 모두 유닉스 초입니다.

질문을 기다리는 작업과 도는 작업을 가르는 칸은 없었습니다.

0.6.3은 그 기록을 요청문만 빼고 그대로 보여 줍니다. 같은 글의 기록이 여럿이면 모두 끝나야 끝난 것으로 보고, 까닭이 `paused`면 끝난 것으로 보지 않습니다. 같은 날 게스트에서 0.6.3으로 요청 둘과 답 하나를 보냈고 모두 `taken`이었습니다. `submit`은 2.6~3.2초, 꺼진 Skydive를 켜는 `open`은 26.2초 걸렸습니다. 질문을 기다리는 동안은 끝나지 않은 것으로, 답한 뒤에는 요청과 답이 모두 끝난 것으로 읽혔고, 도중에 끈 작업은 `appQuit`로 읽혔습니다. 같은 글의 기록이 둘인 경우, `paused`, 저장소를 읽을 수 없는 경우는 대역에서만 시험했습니다.

0.6.4는 게스트의 ocu를 실행하는 명령이 같은 코드를 한 번 더 보내도 Return을 다시 누르지 않습니다. 이 게스트에서 쓰는 명령은 화면 잠금 오류를 만나면 그렇게 합니다. 누르기 전에 게스트의 임시 폴더에 표시를 남기고, 표시가 있으면 누르지 않는 방식입니다. 같은 날 게스트에서 0.6.4로 요청을 한 번 보냈고, 실행을 모두 두 번씩 보내는 명령으로 한 번 더 보냈습니다. 둘 다 `taken`이었고, 두 번 보낸 쪽도 그 글의 기록은 하나뿐이었습니다. 실제로 화면이 잠겨 다시 실행되는 경우는 시험하지 않았습니다.

0.6.5의 `submit`은 화면을 본 지 오래된 Return을 누르지 않습니다. 실행이 게스트에서 밀려 있다가 30초 넘게 지나서 돌면 누르지 않고 끝냅니다. 0.6.6부터 저장소를 읽을 수 없으면 `task --wait`도 기다리지 않고 바로 알립니다. 0.6.3~0.6.5에는 게스트가 바빠 저장소를 못 읽을 때를 짐작해 다시 읽는 코드가 있었지만, 시험에서 저장소를 못 읽은 적이 없어 뺐습니다.

12월 20일 5시쯤 게스트에서 0.6.6으로, 1부터 1200까지 한 줄에 하나씩 쓰는 작업 중에 "지금부터는 한 줄에 띄어 쓰라"는 글을 보냈습니다(한 번 시험). 548까지는 한 줄에 하나씩, 549부터는 한 줄로 썼습니다. 보낸 글의 기록은 바로 `done`이 됐고, 처음 요청의 기록은 일이 끝날 때 `done`이 됐습니다.

이때 `open`이 45.1초 걸렸습니다. 작업 중에 Skydive를 열면 0.1초쯤 뒤에 맨 앞으로 왔다가 1~2초 만에 TextEdit이 다시 앞으로 옵니다(세 번 시험). `open`은 Skydive가 맨 앞에 있는 것을 보아야 끝났으므로, 그 순간을 놓치고 여러 번 다시 열었습니다. 커서는 TextEdit이 앞에 온 뒤에도 4초 넘게 입력창에 남아, 그때 채운 글도 들어갔습니다. 0.6.7의 `open`은 연 뒤에 한 번이라도 맨 앞에 왔고 막대가 떠 있으면 끝냅니다.

같은 날 5시 8분~15분에 0.6.7을 게스트에서 돌렸습니다. 작업 중의 `open`은 3.6초와 4.3초, 쉬고 있을 때는 3.2초 걸렸습니다. 꺼진 Skydive는 일곱 번 모두 켜졌고 9.9~24.7초 걸렸습니다. 세 번은 TextEdit이 맨 앞인 채 끝났습니다. 다섯 번은 바로 글을 채웠는데 모두 들어갔고, 그중 두 번은 TextEdit이 맨 앞일 때였습니다. 작업이 1분 더 이어진 뒤에는 커서가 남아 있지 않아 `open` 없이 채운 글이 `draft_not_accepted`로 막혔고, `open`을 하자 들어갔습니다. 작업 중에 보낸 글 두 번은 모두 작업에 반영됐습니다.

0.6.8은 저장소를 읽지 못한 까닭을, 게스트의 답이 끊겼을 때도 알려 줍니다.

CLI 자체는 쓰지 않습니다. 실행 파일에 손쉬운 사용 권한을 새로 주어야 하며, ChatGPT의 영어 버튼 이름으로 Skydive를 켭니다. 답을 작업 제목에 쓰게 하는 방식이라 화면에서 읽은 내용이 기록에 남는 점도 맞지 않습니다.

### 쓰던 Mac에서 할 때

사람이 그 일을 쓰던 Mac에서 하라고 하면 거기서 Skydive를 씁니다(choi, 2026년 12월 22일). 쓰던 Mac에서 처음 맡긴 것은 12월 25일입니다(아래 "2026년 12월 25일"). 아래는 22일에 게스트 안에서 본 것입니다(한 번씩 시험). 이때의 `submit --host`는 게스트와 같은 방법으로 Skydive에만 키를 보냈고, 0.8.0에서 없앴다가 0.9.0에서 다른 방법으로 되살렸습니다(아래).

- **캡처:** `screencapture -x`로 찍은 화면에 막대, Stop 표시, 문서 위의 질문이 모두 보였습니다. 실행한 프로그램에 화면 기록 권한이 있어야 합니다.
- **명령:** 11시 5분~10분에 드라이버를 게스트 안에 두고 `--host`만 붙여 돌렸습니다. `open`, `fill`, `submit`이 차례로 됐고, `submit`은 기록을 읽지 않아 `unconfirmed`로 답했습니다. 끝은 캡처에 나온 질문으로 알았고, `quit`으로 꺼졌습니다. 이때는 드라이버의 0.7.2였습니다.
- **켜기:** 꺼진 Skydive는 첫 `open`에서 켜지기만 하고 한 번 더 열어야 입력창이 생깁니다(위 "끈 뒤 다시 켜기"). 0.7.5의 `open --host`는 한 번 실행할 때 한 번만 켜므로 두 번 실행해야 합니다. 11시 56분에 게스트 안에서 그렇게 돌렸고, 첫 번째는 24초 만에 `not_ready`, 두 번째는 5초 만에 `open`으로 답했습니다. 이어서 보낸 요청도 끝까지 됐습니다.

### 2026년 12월 25일: 첫 실제 사용에서 걸린 것

0.7.12로 게스트와 쓰던 Mac에서 처음 실제 일을 맡겼고, 다섯 가지가 걸렸습니다. 같은 날 23시대에 그 기록과 캡처를 읽고 게스트에서 원인을 찾았습니다. 게스트는 Skydive 빌드 1002552(20일 시험 때와 같음)에 ocu 1.1.5(그때는 1.1.2), 쓰던 Mac은 빌드 1002638에 ocu 1.1.5입니다.

| 걸린 것 | 본 원인 | 0.8.0 |
| -- | -- | -- |
| 첫 Return이 들어가지 않음(`not_taken`). 게스트에서는 두 번 모두 다시 채운 뒤 들어갔고, 쓰던 Mac에서는 두 번 다 들어가지 않아 choi가 직접 눌러 보냄 | 게스트: 한도 안내가 떠 있어 Return을 받아 감. 쓰던 Mac: 키는 Skydive에 닿았지만 요청이 보내지지 않았고, 까닭은 **밝히지 못함**(아래) | 한도 안내가 떠 있으면 누르지 않음. 0.9.3에서 걷어 냄(아래). 0.9.0부터 쓰던 Mac에서는 키보드로 누르는 것과 같은 키를 보냄 |
| 화면에는 막대가 보이는데 `bar_not_open` | 바쁜 게스트의 ocu가 창의 일부만 읽어 돌려줌. 글을 채운 막대가 3.6초 동안 입력창 없이 읽히다가 다시 읽혔고, 그 사이 읽은 노드 수가 3에서 12로 늘었음. ocu 1.1.5의 소스는 시간이 모자라거나 오류가 나서 끊긴 답에 `truncated`를 붙이고, `submit`은 막대의 글이 그렇게 끊겨 읽히면 누르지 않음. 그러나 이날 입력창이 빠진 짧은 답에는 `truncated: false`가 붙어 있었음. 첫 실행 때 3분 넘게 이어지다가 끄고 켜자 풀린 것은 따로 재현하지 못함 | 창이 있는데 입력창이 없으면 다섯 번까지 다시 읽음. `open`은 입력창 없이 10초를 넘긴 창을 숨겼다가 다시 엶(skydive-mac-cli가 쓰는 방법). 0.8.1부터는 꺼져 있던 Skydive를 켤 때만 그렇게 함. 작업 중에 숨기면 어떻게 되는지는 시험하지 않았고, skydive-mac-cli도 작업이 없을 때만 숨김 |
| `task`가 `unavailable`(ETIMEDOUT) | 드라이버가 먼저 끊음. 게스트는 67.6초와 54.6초 만에 답을 냈지만, 게스트가 실행을 시작하기까지 기다린 시간이 더해져 드라이버의 85초와 35초를 넘김 | 한 번의 실행을 모두 125초까지 기다림. 게스트의 실행은 120초를 넘길 수 없으므로, 0.8.3부터 `--wait`는 90초가 아니라 60초까지만 받음 |
| 양식을 제출하지 말라는 요청에, 사이트의 검색 버튼 앞에서도 멈추고 물음 | 요청의 말이 결과가 아니라 버튼을 가리킴(한 번 봄, 추론) | 하지 말 일을 보내기·사기·올리기 같은 결과로 적게 함 |
| 쓰던 Mac의 샌드박스 안에서 ocu가 켜지지 않음 | 샌드박스의 네트워크 차단. 차단만 걸면 `Timed out waiting for Open Computer Use.app agent to start`가 나오고, 파일 쓰기만 막으면 됨. 드라이버가 끝 400자만 남겨 이 오류가 도움말에 밀려 잘렸음 | 샌드박스 밖에서 실행하게 하고, 까닭의 앞과 뒤를 모두 남김 |

**들어가지 않은 Return에 대해 본 것**

- 게스트에서 끄고 켜고 채우고 보내는 순서를 다시 해 봤지만, 보낸 두 번 모두 들어갔습니다. 하나는 영어로 800자쯤, 하나는 한글이 섞인 50자쯤입니다.
- 들어가지 않은 뒤의 캡처에는 요청이 막대에 그대로 있고 안내는 없습니다. 쓰던 Mac의 캡처는 Return을 보내고 6초쯤 뒤에 찍은 것입니다.
- 이날 게스트에서는 `Paused at 76% weekly usage`와 Continue 버튼이 막대 아래에 떴습니다. 요청이 들어가고 3초쯤 뒤에 이미 떠 있던 적도, 글을 채운 뒤 아직 보내지 않았을 때 뜬 적도 있습니다. 이 글은 막대의 글로 읽힙니다.

26일 1시 39분~2시 4분에 macOS가 남긴 Skydive의 시스템 로그를 읽고, 게스트에서 여섯 번 더 눌렀습니다.

- **게스트의 두 번은 한도 안내가 Return을 받아 갔습니다.** 글을 채우고 3.7초, 2.8초 뒤에 Skydive의 화면 캡처가 멈추고 다시 켜지지 않았고, Return은 그 뒤에 갔습니다. 안내가 떠 있는 것을 화면에서 본 두 번(채우고 4.6초, 5.2초 뒤)에도 같은 흔적이 있습니다. 들어간 때에는 캡처가 멈추자마자 다시 켜졌습니다. 로그가 맞아떨어지는 것으로 본 결론이고, 안내가 떠 있을 때 Return을 눌러 보지는 않았습니다.
- **쓰던 Mac의 두 번은 다릅니다.** 캡처는 멈추자마자 다시 켜졌고 안내도 없었습니다. ocu가 첫 키를 보낸 순간에 AppKit이 첫 키를 받을 때 하는 조회(`com.apple.pbs.fetch_services`)가 찍혀, 키는 Skydive에 닿은 것으로 보입니다. 두 번째에는 이 흔적도 없지만, 앱이 켜진 뒤 처음에만 하는 조회일 수 있습니다. 두 번 다 요청은 보내지지 않았습니다. choi가 누른 Return은 들어갔습니다. 그 앞에는 `sendAction`이 열 번 찍혔고, choi가 그날 직접 보낸 다른 요청에도 8~9번씩 있지만 Claude의 두 번에는 없습니다. 왜 다르게 처리됐는지는 모릅니다.
- 원인이 아닌 것: 입력 소스(캡처마다 ABC), 글의 길이와 한글, 채운 뒤 2분쯤 놓아둔 것, Skydive의 빌드. 게스트를 ChatGPT 자체의 업데이트로 48034, Skydive 1002638로 올린 뒤에도 들어갔습니다. 보안 키 입력은 나중에 보니 꺼져 있었지만 그때 어땠는지는 모릅니다.
- ocu의 키로 보낸 세 번(그중 하나는 0.8.5의 `submit`)은 모두 기록이 생겼습니다. 나머지 세 번은 시스템에 키를 넣는 도구(`terminal-mac action key`)로 눌렀습니다. Skydive가 맨 앞일 때 한 번은 기록이 생겼고(103번) 화면에서도 작업이 시작됐습니다. 한 번은 막대가 비었는데 4분 뒤에도 기록이 없었고, 이유는 모릅니다. 막대가 빈 것만으로는 요청이 들어갔다고 볼 수 없습니다. Finder가 맨 앞일 때 한 번은 글이 막대에 그대로 남았습니다. 시스템의 키는 맨 앞에 있는 앱으로 가기 때문입니다. 쓰던 Mac의 실패는 게스트에서 재현하지 못했습니다.

0.8.0은 쓰던 Mac의 Return을 사람이 누르게 했습니다. choi가 Return을 직접 누르고 한 말("다음엔 그렇게 하는게 나을듯")을 그렇게 읽었기 때문입니다. 26일에 choi는 "아뇨 그땐 안되서 제가 누른겁니다. 실제 키 입력 이벤트를 전달하면 될 수 있습니다"라고 바로잡았습니다. 그래서 0.9.0의 `submit --host`는 프로세스에 키를 보내지 않고, 키보드로 누르는 것과 같은 키를 시스템에 넣습니다(`CGEventPost`, `kCGHIDEventTap`). 이 키는 맨 앞에 있는 앱으로 가므로, 보내기 직전에 Skydive가 맨 앞인지 봅니다. ocu가 켠 프로세스에는 키를 넣을 권한이 없어 드라이버가 직접 보냅니다. **이 방법을 쓰던 Mac의 Skydive에 써 보지는 않았습니다.**

같은 날 23시 25분~27분에 0.8.0을 게스트에서 돌렸습니다(한 번 시험). 꺼진 Skydive를 `open`이 31초 만에 준비했고, `fill`은 안내 없이 `ready`로 답했습니다. 그 6초쯤 뒤의 `state`에는 `Paused at 76% weekly usage`가 `paused`로 읽혔고, 이어서 부른 `submit`은 Return을 누르지 않고 `allowance_prompt`로 답했습니다. 글과 안내는 그대로 남았습니다. 0.7.12의 `submit`은 이 안내를 보지 않으므로 이때 Return을 눌렀을 것입니다. 숨겼다가 다시 여는 것은 따로 두 번 시험했고, 3.3초와 0.5초 만에 입력창이 읽혔습니다. 26일 0시 11분~13분에는 0.8.5의 `open`(32초), `fill`, `state`, `quit`이, 1시 56분에는 `submit`이 됐습니다(`taken`). 이때 ocu의 답은 온전할 때에도 `truncated: false`였고, 25일에 일부만 읽힌 짧은 답도 그랬습니다. 그래서 이 값으로는 짧은 답을 가려낼 수 없습니다. 노드 수로는 가려낼 수 있어 보입니다. 온전한 창은 입력창을 찾을 때도 글을 찾을 때도 열두 번 모두 같은 수를 읽었고(글을 채우기 전 13, 채운 뒤 18), 25일에 일부만 읽히던 창은 두 번 읽는 사이에도 수가 달랐습니다(2와 3, 5와 12). 0.9.1과 0.9.2는 이 수로 안내가 정말 없는지 가렸고, 0.9.2의 `submit --host`는 안내가 뜰 시간을 7초 기다렸습니다. 둘 다 대역에서만 시험했습니다.

**0.9.3부터 드라이버는 한도 안내를 찾아보지 않습니다.** 27일에 choi가 "한도는 체크하면서 사용하므로 스캐폴딩은 거부"라고 정했습니다. 그래서 0.8.0부터 이 안내 때문에 넣은 확인과 기다림을 모두 뺐습니다. 안내가 떠 있을 때 누르면 첫 Return이 안내를 수락하고 요청은 막대에 남을 수 있습니다(`not_taken`). 스킬이 이미 허용하는 두 번째 시도에서 요청이 들어갑니다. 25일 게스트의 두 번이 그랬던 것으로 보입니다.

**시험하지 않은 것**: 쓰던 Mac의 0.9.0부터의 `submit`(대역에서만 시험), 작업 중에 막대를 X로 닫았을 때, 저장하거나 보내는 작업, 승인 요청이 떠 있을 때의 동작, 한도를 넘겨 계속할지 묻는 안내가 떠 있을 때 Return을 보내는 것, 영어 화면의 사이드바 버튼 이름.

## 번들에서 본 것

경로는 `~/.codex/skydive/Skydive.app/Contents/` 기준입니다.

**파일 분류**

번들에는 Skydive 앱의 소스 코드가 없습니다. `codesign --verify --deep --strict`를 통과했으므로 서명이 봉인한 파일(`_CodeSignature/CodeResources`)은 바뀌지 않았습니다. 12월 16일에 이 목록과 실제 파일을 비교했고, 목록에 없는 파일은 본체 실행 파일, `Info.plist`, 서명 파일, 따로 서명된 LiveKit 프레임워크의 내용뿐이었습니다. 분류는 다음과 같습니다.

| 종류 | 파일 | 인터페이스 관련 내용 |
| -- | -- | -- |
| 컴파일된 실행 파일 | `MacOS/Skydive`, `SharedSupport/SkydiveHelper.app/Contents/MacOS/SkydiveHelper`, `Frameworks/LiveKitWebRTC.framework` (모두 arm64 Mach-O) | 읽지 않음. 역어셈블하지 않음 |
| 컴파일된 리소스 | `Assets.car` 3개(`Resources/`, `Resources/Skydive_Skydive.bundle/Contents/Resources/`, `Resources/Package_SkyPermissions.bundle/Contents/Resources/`), `Resources/SubmittedInk.metallib` | 읽지 않음 |
| 소스 | `Resources/Skydive_Skydive.bundle/Contents/Resources/Shaders/DockMotionBlur.metal`(34줄, 전부 읽음), `Resources/Skydive_Skydive.bundle/Contents/Resources/Shaders/BlossomSurface.metal`(275줄, 구조체와 `blossomVertex`·`blossomFragment` 진입점만 읽음) | Metal 셰이더. 주석과 변수 이름으로 보아 Dock 그림의 모션 블러와 음성에 반응하는 표시를 그림(추론). 화면 그리기 함수뿐이라 호출 경로와는 무관하다고 판단함 |
| 설정 텍스트 | `Info.plist` 4개(본체의 `Info.plist`, `SharedSupport/SkydiveHelper.app/Contents/Info.plist`, `Resources/Skydive_Skydive.bundle/Contents/Info.plist`, `Resources/Package_SkyPermissions.bundle/Contents/Info.plist`), `Library/LaunchAgents/SkydiveHelper.plist` | 위 표와 아래 관찰에 반영 |
| 기타 텍스트 | `Resources/Skydive_Skydive.bundle/Contents/Resources/VoiceSounds/PROVENANCE.md`(음성 신호음의 출처와 변환 방법), `Resources/LICENSES/Inkwash.txt`(MIT 라이선스), `Resources/Skydive_Skydive.bundle/Contents/Resources/SkydiveMark.svg`(로고) | 없음 |
| 데이터 | `Resources/DockArtwork-*.plist` 4개, 이미지, 영상, 음원 | `DockArtwork-26-1.plist` 하나만 열었고, 값이 xz로 압축한 데이터였음. 나머지 셋은 열지 않음 |
| 열지 않음 | `embedded.provisionprofile`, `Frameworks/LiveKitWebRTC.framework/Versions/A/Resources`의 `Info.plist`와 `PrivacyInfo.xcprivacy` | 해당 없음 |

**같은 앱의 다른 사본**

- ChatGPT 앱 안의 `Contents/Resources/Skydive.app`과 `Contents/Resources/Hyperdrive.app`은 `~/.codex/skydive/Skydive.app`과 `Info.plist`, 실행 파일이 같습니다 (`diff`, `cmp`). 세 사본 모두 번들 ID가 `com.openai.sky.dive`입니다.
- 추론: ChatGPT 앱이 자기 안의 사본을 `~/.codex/skydive`에 설치하고 켭니다. ChatGPT 앱에는 `native/sky.node`라는 컴파일된 모듈도 있습니다. 이 경로는 앱 내부 구현이며 외부 프로그램용으로 문서화되어 있지 않습니다.

**관찰**

- 번들 ID는 `com.openai.sky.dive`, 최소 macOS는 26.0, 실행 파일은 arm64 전용입니다 (`Info.plist`, `codesign -dvv`).
- OpenAI OpCo, LLC(팀 `2DC432GLL2`)가 서명했고 공증을 받았습니다. 서명 검사를 통과했습니다 (`codesign --verify --deep --strict`, `spctl -a -vv`).
- 권한 선언은 Apple Events 자동화, 오디오 입력, 앱 그룹 `2DC432GLL2.com.openai.sky.Skydive`입니다. 본체에는 App Sandbox 선언이 없고 헬퍼에는 있습니다 (`codesign -d --entitlements`).
- 헬퍼의 LaunchAgent `com.openai.sky.dive.agent`에는 launchd가 작업을 불러오면 바로 실행한다는 설정(`RunAtLoad`)과 같은 이름의 Mach 서비스가 선언되어 있습니다 (`Library/LaunchAgents/SkydiveHelper.plist`). 로그인 때 실제로 불러오는지, 서비스가 열려 있는지는 확인하지 않았습니다.
- `SkydiveSupportsBackgroundLaunch`, `SkydiveSupportsHostReturn`, `SkydiveSupportsSettingsHelper`, `SkydiveSupportsWorkspaceLaunch` 값이 모두 참입니다 (`Info.plist`).
- `LiveKitWebRTC.framework`가 들어 있고, 본체는 ScreenCaptureKit, ScriptingBridge, Intents, ServiceManagement 등에 연결됩니다 (`otool -L`). ScriptingBridge는 일반적으로 다른 앱에 Apple Events를 보낼 때 쓰는 라이브러리이므로, Skydive가 받는 쪽이라는 근거는 아닙니다.
- 첫 조사 때 Skydive는 이미 실행 중이었습니다. 이 조사에서 켜거나 조작하지 않았습니다.

**추론**

- 화면과 음성은 WebRTC로 전송하는 것으로 보입니다. 프레임워크 이름과 "실시간 영상을 보낸다"는 공식 설명 [3]에서 짐작한 것이고, 통신은 관찰하지 않았습니다.
- `SkydiveSupports*` 값은 ChatGPT 앱이 Skydive를 켜고 설정을 주고받을 때 쓰는 표시로 보입니다. 이름에서 짐작한 것이고, 외부 프로그램용이라는 근거는 없습니다.

## 개인정보와 안전

- Skydive는 데스크톱 전체를 실시간 영상으로 보냅니다 [3]. 작업과 무관한 창도 화면에 보이면 함께 전송됩니다.
- OpenAI는 영상과 음성을 보관하지 않고, Skydive 앱의 데이터로 학습하지 않는다고 밝힙니다 [2]. 다만 Skydive가 ChatGPT나 Codex에서 대화를 열면 그 대화에는 평소 ChatGPT의 학습 설정이 적용됩니다 [2]. 안전 검사에 걸리면 대화 기록, 화면의 텍스트 요약, 동작 기록을 보관할 수 있습니다 [3].
- 기능 쪽의 설정 화면 설명에 "Skydive의 기억 초기화" 항목이 나옵니다 [1]. Skydive가 세션을 넘어 무엇을 기억하는지는 문서에서 찾지 못했습니다.
- 동작 전에 실시간 안전 검사가 개입할 수 있습니다. 이 검사 자체를 평가한 결과, 정렬 어긋남(misalignment) 항목을 잡아낸 비율은 1차 검사 82.1%, 2차 검사 99.6%였습니다. 두 단계를 따로 평가한 값이므로 전체 탐지율로 읽을 수 없습니다 [4].
- 모델의 행동을 본 별도 평가에서, Skydive 환경의 승인 없는 외부 연락은 Codex 환경보다 조금 나빠졌습니다 [4]. 0.6.19까지 스킬은 그래서 전송 단계를 사람에게 남겼습니다. 0.6.20부터는 맡길 수 있습니다. 이런 일은 맡기기 전에 Claude 쪽에서 걸러 메인 세션이 사람과 계약을 쓰고, 스킬에는 따로 적지 않습니다(choi, 2026년 12월 20일). 분류기가 실제로 걸러 내는지는 시험하지 않았습니다.

## 공식 문서끼리 다른 점

| 주제 | 차이 |
| -- | -- |
| 속도 설정 이름 | [1][3]은 Mouse speed, [2]는 Action speed |
| Esc 두 번 | [1]은 "Skydive를 멈춘다", [2]는 "작업을 멈춘다", [3]은 "멈추고 종료한다". [2]만 입력창에서 Esc가 초안을 지울 수 있다고 경고 |
| Stop | [1]은 "지금 하는 동작을 취소한다", [2]는 "Skydive를 닫지 않고 작업을 끝낸다", [3]은 "멈추고 종료한다". 스킬은 [2]를 따름 |
| 켜진 상태에서 단축키를 다시 누르면 | [2]는 최소화, [3]은 멈추고 종료. 스킬은 이 방법을 안내하지 않음 |
| 듣기를 끝내는 방법 | [1]은 파형, [2]는 입력창을 펼친 뒤 마이크 아이콘. 스킬은 [2]를 따름 |
| macOS 권한을 받는 앱 | [1]은 ChatGPT, [2]는 Skydive. 앱이 따로 서명된 별도 번들이므로 스킬은 [2]를 따름 |

## 저장소의 외부 기능 도입 기준

`CLAUDE.md`의 세 기준은 외부 도구의 기능을 들여올 때 적용합니다. 이 플러그인은 Skydive의 기능을 저장소로 옮겨 오지 않고, 설치된 Skydive를 그 창에서 조작합니다. `kakao`와 `muse`가 각 앱을 다루는 것과 같습니다. 그래서 Skydive가 없으면 동작하지 않고, Skydive의 상태는 따로 저장하지 않고 그때그때 Skydive의 창과 작업 기록, 화면 캡처에서 읽습니다.

## 확인 범위와 한계

- 공식 문서 색인의 217쪽 가운데 214쪽을 받아 검색했습니다. 12월 15일과 16일에 했고, 매번 `docs.md`, `resources.md`, `videos.md`는 받지 못했습니다. 16일에는 문서 전문 파일 [10]과 변경 기록 [11]도 검색했습니다.
- 12월 15일과 16일 사이에 [1]과 [2]가 바뀌었습니다. "순차 배포 중"이라는 문구가 빠지고, macOS 26 이상이라는 조건과 버튼이 안 보일 때의 확인 순서가 들어갔습니다. 호출 방법은 추가되지 않았습니다.
- 두 번째 조사에서 다시 실행한 것(12월 16일에도 실행해 결과가 같았음): `codesign --verify --deep --strict`(통과), `spctl -a -vv`(accepted, Notarized Developer ID), `codesign -d --entitlements`, `otool -L`, 번들 목록과 `Info.plist` 읽기, 두 Codex CLI의 하위 명령 도움말, app-server 스키마 생성, ChatGPT 앱에 들어 있는 Codex 플러그인과 스킬의 텍스트 검색.
- 바이너리는 역어셈블하거나 문자열을 추출하지 않았습니다. `otool -L`로 연결된 라이브러리 이름만 읽었습니다. ChatGPT 앱의 `app.asar`는 풀지 않았고 `sky.node`는 불러오지 않았습니다.
- 12월 15~17일 조사에서 열지 않은 것: `~/.codex/skydive/receipt`, 프로비저닝 프로파일, 이미지·영상·음원, 컴파일된 에셋, `~/.codex`의 나머지, 앱 그룹 컨테이너, 로그인 정보, 대화 기록, 앱 설정값, 로그, 환경 변수, macOS 권한 데이터베이스.
- 시험은 게스트 맥에서만 했습니다. 쓰던 Mac에서는 12월 25일에 실제 일을 맡겼습니다. "게스트 시험"에 없는 화면 이름과 동작은 공식 문서를 옮긴 것입니다.
- 잠긴 Mac에서는 동작하지 않고 다른 기기에서 원격으로 조작할 수 없다는 내용은 언론 보도로만 확인했습니다 [9].
- 출시 이틀 안의 조사입니다. 인터페이스가 추가되면 [1], [7], [11]을 먼저 다시 확인해야 합니다.

## 출처

1. ChatGPT Learn, Skydive: https://learn.chatgpt.com/docs/features/skydive.md
2. OpenAI Help Center, Using Skydive on your Mac: https://help.openai.com/en/articles/20001745-using-skydive-on-your-mac
3. OpenAI, Meet Skydive (2026-12-14): https://openai.com/index/meet-skydive
4. GPT-6.1 Terra 시스템 카드의 Skydive 절: https://deploymentsafety.openai.com/gpt-6-1-terra/skydive
5. ChatGPT Learn 문서 색인: https://learn.chatgpt.com/docs/llms.txt
6. OpenAI API 문서 전문: https://developers.openai.com/api/docs/llms-full.txt
7. ChatGPT 데스크톱 앱 명령과 딥 링크: https://learn.chatgpt.com/docs/reference/commands.md
8. ChatGPT Learn, Computer Use: https://learn.chatgpt.com/docs/computer-use.md
9. MacStories, OpenAI's Skydive Redefines Computer Use, Again (2차 자료): https://www.macstories.net/stories/openais-skydive-redefines-computer-use-again
10. ChatGPT Learn 문서 전문: https://learn.chatgpt.com/docs/llms-full.txt
11. ChatGPT Learn, 변경 기록: https://learn.chatgpt.com/docs/changelog
