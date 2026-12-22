# skydive

ChatGPT 데스크톱 앱의 Mac 조작 기능인 Skydive에 Claude가 일을 맡기는 플러그인입니다. 일은 게스트 맥(가상 머신)에서 하고, 사람이 그 일을 쓰던 Mac에서 하라고 하면 거기서도 합니다. Skydive는 Mac 한 대의 화면을 통째로 넘겨받아 일합니다. Claude는 에이전트를 부르듯 일을 맡기고 시작과 끝을 관리합니다. 시작할 때 Skydive를 켜고, 시작 전과 끝난 뒤의 화면을 비교해 결과를 확인하고, 끝나면 끕니다. 사람은 중간에 글이나 말로 방향을 잡습니다. 작업이 요청과 다르게 가는 것을 캡처로 보면 Claude도 요청의 범위 안에서 바로잡는 글을 한 번 보내고 바로 알립니다. 쓰던 Mac에서는 끝난 뒤에 알립니다. 사람이 방향을 바꾼 흔적이 보이면 보내지 않습니다. 요청과 다르다는 이유로 끄지는 않으며, 잘못된 것은 끝난 뒤 사람의 말에 따라 되돌리거나 다시 맡깁니다.

평소에는 게스트 맥에서 씁니다. 화면을 통째로 넘겨도 쓰던 Mac은 그대로 쓸 수 있기 때문입니다. 게스트에서 여러 앱을 오가거나 그림이나 캔버스를 봐야 하는 일은 Claude가 알아서 Skydive에 맡길 수 있습니다. 회사나 고객의 데이터가 화면에 나오는 일은 사람이 그 일을 Skydive로 하라고 했을 때만 맡깁니다. Skydive가 화면 전체를 OpenAI로 보내기 때문입니다.

쓰던 Mac에서는 사람이 그 일 하나를 콕 집어 "이 Mac에서 Skydive로" 하라고 했을 때만 합니다. Skydive라는 이름만 나왔거나, 다른 세션이 전한 말이거나, 예약된 작업이면 하지 않습니다. Claude는 켜기 전에 무엇이 화면에 나와 OpenAI로 가는지, 어떤 앱을 숨길지, 어떻게 멈추는지 알리고 답을 기다립니다. 도는 동안 키보드와 마우스는 Skydive가 씁니다. Claude와 대화하던 앱도 그 일에 쓰지 않으면 끝날 때까지 숨겨 두고, 그동안 사람이 할 일이 생기면 화면에 창을 띄워 알립니다. 어떻게 끝나든 Skydive를 끄고 숨긴 앱을 되돌리며, 그 밖의 앱과 창은 닫지 않습니다. Skydive가 이미 켜져 있었으면 먼저 끄고 시작합니다. 절차는 [host.md](skills/skydive/references/host.md)에 있습니다.

**OpenAI가 지원하는 방법은 아닙니다.** 2026년 12월 16일에 확인한 공식 문서에는 다른 프로그램이 Skydive를 부르는 방법이 없습니다. 이 플러그인은 화면 조작 도구 ocu로 Skydive 창을 직접 다루고, 요청이 들어갔는지와 끝났는지는 Skydive가 게스트에 남기는 작업 기록에서 읽습니다. 쓰던 Mac에서는 둘 다 화면 캡처로 봅니다. 둘 다 문서에 없는 방법이라 앱이 바뀌면 동작하지 않을 수 있습니다. 근거와 시험 기록은 [분석 보고서](docs/analysis.md)에 있습니다.

## 흐름

```mermaid
flowchart TD
  A[요청문을 씀] --> P{사람이 그 일을 쓰던 Mac에서<br/>Skydive로 하라고 했나?}
  P -->|아니오| N[게스트를 켬]
  P -->|예| H[무엇이 OpenAI로 가는지 알리고<br/>답을 받은 뒤, 다른 앱을 숨김]
  N --> O[다른 작업이 없으면 open:<br/>Skydive를 켜고 커서를 막대에 둠.<br/>시작 화면을 캡처]
  H --> O
  O --> B[fill: 요청을 채움]
  B --> C{캡처에 승인 요청이나 한도를 넘겨<br/>계속할지 묻는 안내가 없고,<br/>요청이 그대로 들어갔나?}
  C -->|아니오| X[Return을 누르지 않고 이유를 알림]
  X -->|막대에 사람의 글이나<br/>작업이 없으면| Q
  C -->|예| D[submit: 그 Mac 안에서<br/>Return을 한 번 보냄]
  D -->|taken: Skydive의<br/>작업 기록이 생김| E[게스트: task로 끝났는지,<br/>캡처로 무엇을 묻는지 번갈아 봄.<br/>쓰던 Mac: 캡처로만 봄]
  D -->|답은 다르지만 기록이 있거나<br/>글이 막대에 없음| E
  D -->|기록이 없고 글이 막대에<br/>그대로 남음. 한 번만 다시| O
  E -->|캡처에 질문이 있거나<br/>요청과 다르게 감| F[요청으로 답이 정해지면 답하고,<br/>사람이 바꾼 것이 아닌 이탈은<br/>한 번 바로잡음.<br/>다른 질문은 사람에게 물음]
  F -->|open으로 다시 앞에 세움| B
  E -->|보낸 글의 기록이 모두 끝나고<br/>화면에 물음이 없음.<br/>기록을 읽을 수 없으면 캡처로 판단| G[끝 화면을 시작 화면,<br/>요청과 비교해 알림]
  G --> Q[quit: Skydive를 끔.<br/>쓰던 Mac은 숨긴 앱을 되돌림]
  E -->|멈춰야 할 때| Q
  Q -->|더 맡길 일이 있음| A
  Q -->|없고, 답을 기다리는<br/>이탈도 없음| V[게스트는 다른 일이 없으면 종료]
```

## 필요한 것

게스트에서 쓰려면 게스트 맥을 켜고 끄고, 그 화면을 캡처하고, 게스트에서 ocu를 실행하는 명령을 주는 스킬이 따로 있어야 합니다. 이 플러그인에는 들어 있지 않습니다. Node.js 18 이상은 Claude를 실행하는 Mac과 게스트 맥에 모두 있어야 합니다(`brew install node`). 게스트에서는 ocu가 씁니다. 쓰던 Mac에서 맡길 때는 Claude를 실행하는 앱에 화면 기록 권한이 있어야 합니다. 화면 캡처에 씁니다.

Skydive가 일하는 Mac에는 다음이 필요합니다.

- macOS 26 이상, 최신 ChatGPT 데스크톱 앱
- Skydive를 쓸 수 있는 계정: EEA·영국·스위스 밖의 ChatGPT Pro, 또는 ChatGPT Business Premium 좌석(Plus와 Business Standard는 제외)
- Skydive의 macOS 권한: 화면 기록과 손쉬운 사용. 음성으로 쓸 때만 마이크
- [open-computer-use](https://www.npmjs.com/package/open-computer-use)(`ocu`): `npm i -g open-computer-use`로 설치하고 `ocu doctor`로 손쉬운 사용과 화면 기록 권한을 허용
- ChatGPT에 로그인되어 있을 것

## 설치

```bash
claude plugin marketplace add jongwony/cc-plugin
claude plugin marketplace update cc-plugin
claude plugin install skydive@cc-plugin
```

`add`는 이미 등록된 마켓플레이스를 새로 받지 않습니다. 예전에 등록해 두었다면 `update`를 해야 목록에 skydive가 나옵니다. 이미 열려 있는 Claude Code 세션에서는 설치한 뒤 `/reload-plugins`를 실행하거나 세션을 새로 엽니다.

이미 설치한 skydive는 `install`로 새 버전이 되지 않습니다. 마켓플레이스를 `update`한 다음 이렇게 올립니다.

```bash
claude plugin update skydive@cc-plugin
```

기본 설치 스크립트(`scripts/install.sh`)는 이 플러그인을 설치하지 않습니다.

## 명령

| 명령 | 하는 일 |
| -- | -- |
| `skydive state` | 막대가 떠 있는지, 입력창의 글, 맨 앞에 있는 앱, 작업 기록을 읽을 수 있는지(`records`)를 읽음 |
| `skydive open` | Skydive를 켬. Dock 아이콘을 누른 것처럼 막대를 열고 커서를 둠. 꺼져 있었다면 창이 뜨기를 기다렸다가 다시 열어 맨 앞에 세움. 작업 중에 열면 작업하던 앱이 곧 다시 맨 앞에 오지만 커서는 한동안 남음. 최대 60초. 작업 기록을 읽을 수 있는지도 알려 줌 |
| `skydive fill --text-file <path\|-> [--over <path>]` | 요청을 채움. 다른 글이 있으면 건드리지 않음. `--over` 파일의 글과 똑같으면 바꿈(Claude가 넣었던 글을 고칠 때) |
| `skydive submit --text-file <path\|->` | 요청이 그대로 들어가 있을 때만 그 Mac 안에서 Skydive에 Return을 한 번 보냄. 다시 누르지 않음. 그 글의 기록이 생기면 `taken`, 기록 없이 글이 그대로 남아 있으면 `not_taken`, 어느 쪽인지 모르면 `unconfirmed`. 기록을 읽을 수 있으면 보내기 직전의 마지막 기록 번호를 `after`로 함께 알려 줌 |
| `skydive task --text-file <path\|-> --after <번호> [--wait <초>]` | `after` 뒤에 생긴 기록 가운데 요청이 그 글과 똑같은 것을 읽어 끝났는지와 함께 보여 줌. 여럿이면 모두 끝나야 끝난 것이고, 일시정지(`paused`)는 끝난 것이 아님. `--wait`를 주면 기록이 생기고 끝날 때까지 기다림. 최대 90초. Skydive가 꺼져 있어도 됨 |
| `skydive quit` | Skydive를 끔. 도는 작업도 멈춤. 강제로 끄지는 않으며, 꺼진 것을 확인하지 못하면 `quit_unconfirmed`. ocu로 앱을 부르지 않아, 잠긴 Mac을 열지 않음 |
| `screen list` | 쓰던 Mac에서 할 때 씀. `screen hide`가 숨길 앱과 숨길 수 없는 앱(`regular`가 `false`), Skydive가 켜져 있는지, 화면이 잠겼는지를 읽음. 창 제목은 읽지 않음 |
| `screen hide <번들 ID>...` | 적은 앱과 Skydive만 남기고 나머지 앱을 숨김. 숨기려 한 앱은 `asked`로, 그 가운데 숨지 않은 앱은 `not_hidden`으로 알려 줌. 적은 앱 가운데 켜져 있지 않은 것이 있으면 아무것도 숨기지 않음. 닫거나 끄지는 않음 |
| `screen rehide <항목>...` | 도는 중에 다시 나온 앱을 숨김. `screen list`가 앱마다 알려 주는 `entry`를 적으며, 적은 앱만 숨김 |
| `screen show <항목>...` | 적은 앱을 되돌림. `screen hide`가 `asked`로 알려 준 것을 적음. 숨어 있지 않은 앱은 그대로 둠 |
| `screen tell <글>` | 제목이 Claude인 창으로 글을 보여 줌. OK를 누르거나 5분이 지나면 닫힘. 누가 눌렀는지는 알 수 없음 |

모두 JSON 한 줄을 출력합니다. 기록은 작업이 끝났다는 것만 알려 주고 결과가 맞는지는 알려 주지 않습니다. 질문을 띄우고 기다리는 작업도 도는 작업과 똑같이 읽힙니다. 그래서 질문과 승인 요청과 결과는 Claude가 화면 캡처로 봅니다.

명령은 먼저 마지막 기록의 번호를 읽습니다. 그 뒤에 생긴 기록에서 Claude가 보낸 글과 똑같은 요청을 찾아, 요청문만 빼고 Skydive가 적은 그대로 보여 줍니다. 상태, 끝난 까닭, 제목, 시각 같은 것이 들어 있습니다. 그 전의 기록은 내용을 열지 않습니다. 앱이 바뀌어 기록을 읽을 수 없으면 `open`과 `state`는 `records`를 `false`로, `submit`과 `task`는 까닭(`reason`)으로 알려 주고, 그때는 들어갔는지와 끝났는지도 캡처로 봅니다.

캡처를 본 뒤 Return을 누르기까지는 몇 초가 걸립니다. 그 사이에 승인 요청이나 한도를 넘겨 계속할지 묻는 안내가 뜨면 Return이 그것을 수락할 수 있습니다.

`skydive` 명령에는 모두 일하는 곳을 붙입니다. 빠지면 아무것도 하지 않고 끝납니다.

- **게스트:** `--ocu <명령>`. 게스트에서 ocu 코드를 실행하는 명령으로, 한 번에 120초까지 돌 수 있어야 합니다.
- **쓰던 Mac:** `--host`. 이 Mac의 ocu로 실행합니다. `quit`은 ocu가 멈춰 있어도 끌 수 있도록 ocu 없이 실행합니다. `open`은 기다리는 사이에 사람이 Skydive를 끄면 다시 켜지 않습니다. 작업 기록을 읽어도 된다는 허락은 게스트에 한한 것이라 기록을 읽지 않고, 들어갔는지와 끝났는지를 캡처로 봅니다. 그래서 `task`에는 붙일 수 없습니다. 화면이 잠기면 `quit`만 실행하고, 나머지는 도는 중이라도 `locked`로 끝냅니다.

## 시험

```bash
node --test skydive/tests/
```

ocu에 보내는 코드를 Skydive를 흉내 낸 대역에서 실행합니다. 실제 Skydive는 움직이지 않습니다. 작업 기록을 읽는 코드는 메모리에 만든 데이터베이스에서 돌려 보므로 `sqlite3`가 있어야 합니다. macOS에는 들어 있습니다.

## 사용

Claude에게 "이 작업 Skydive로 해줘"라고 말하거나 `/skydive`를 실행합니다.
