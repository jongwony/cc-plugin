# skydive

ChatGPT 데스크톱 앱의 Mac 조작 기능인 Skydive에 Claude가 일을 맡기는 플러그인입니다. Skydive는 Mac 한 대의 화면을 통째로 넘겨받아 일합니다. Claude는 에이전트를 부르듯 일을 맡기고 시작과 끝을 관리합니다. 시작할 때 Skydive를 켜고, 시작 전과 끝난 뒤의 화면을 비교해 결과를 확인하고, 끝나면 끕니다. 사람은 중간에 글이나 말로 방향을 잡습니다.

일은 주로 게스트 맥(가상 머신)에서 합니다. 화면을 통째로 넘겨도 쓰던 Mac은 그대로 쓸 수 있기 때문입니다. 이 Mac에만 있는 앱이나 파일, 로그인이 필요하거나 사람이 이 Mac을 고르면 이 Mac에서 합니다.

**OpenAI가 지원하는 방법은 아닙니다.** 2026년 12월 16일에 확인한 공식 문서에는 다른 프로그램이 Skydive를 부르는 방법이 없습니다. 이 플러그인은 화면 조작 도구 ocu로 Skydive 창을 직접 다루므로, 앱이 바뀌면 동작하지 않을 수 있습니다. 근거와 시험 기록은 [분석 보고서](docs/analysis.md)에 있습니다.

## 흐름

```mermaid
flowchart TD
  A[요청문을 씀] --> O[게스트를 켜고 open:<br/>Skydive를 켜고 시작 화면을 캡처]
  O --> B[fill: 요청을 채움]
  B --> C{Skydive가 맨 앞이고<br/>요청이 그대로 들어갔고<br/>다른 작업이나 안내가 없나?}
  C -->|아니오| X[Return을 누르지 않고 이유를 알림]
  C -->|예| D[submit: 게스트에서는 Return 한 번,<br/>이 Mac에서는 사람의 Return을 기다림]
  D --> E[watch: 지켜봄]
  E -->|질문| F[요청으로 답이 정해지면 답하고,<br/>아니면 사람에게 물음]
  F --> B
  E -->|멈춰야 할 때,<br/>상태를 읽지 못할 때| S[stop: 멈춤]
  E -->|끝남| G[끝 화면을 캡처해 남은 질문을 확인하고,<br/>시작 화면, 요청과 비교해 알림]
  S --> G
  G --> Q[quit: Skydive를 끔]
  Q -->|더 맡길 일이 있음| A
  Q -->|없음| V[게스트를 종료]
```

## 필요한 것

- macOS 26 이상, 최신 ChatGPT 데스크톱 앱
- Skydive를 쓸 수 있는 계정: EEA·영국·스위스 밖의 ChatGPT Pro, 또는 ChatGPT Business Premium 좌석(Plus와 Business Standard는 제외)
- Skydive의 macOS 권한: 화면 기록과 손쉬운 사용. 음성으로 쓸 때만 마이크
- [open-computer-use](https://www.npmjs.com/package/open-computer-use)(`ocu`): `npm i -g open-computer-use`로 설치하고 `ocu doctor`로 손쉬운 사용과 화면 기록 권한을 허용
- Node.js 18 이상: `brew install node`
- ChatGPT에 로그인되어 있고 사이드바가 펼쳐져 있을 것. 사이드바의 Skydive 버튼으로 멈추므로, 이 버튼이 보이지 않으면 요청을 넣지 않습니다

## 설치

```bash
claude plugin marketplace add jongwony/cc-plugin
claude plugin marketplace update cc-plugin
claude plugin install skydive@cc-plugin
```

`add`는 이미 등록된 마켓플레이스를 새로 받지 않습니다. 예전에 등록해 두었다면 `update`를 해야 목록에 skydive가 나옵니다. 이미 열려 있는 Claude Code 세션에서는 설치한 뒤 `/reload-plugins`를 실행하거나 세션을 새로 엽니다.

기본 설치 스크립트(`scripts/install.sh`)는 이 플러그인을 설치하지 않습니다.

## 명령

| 명령 | 하는 일 |
| -- | -- |
| `skydive state` | 막대의 상태를 읽음. 작업 중인지 알 수 없으면 `running`이 `null` |
| `skydive open` | Skydive를 켬. Dock 아이콘을 누른 것처럼 막대를 열고 커서를 둠. 꺼져 있었다면 막대가 글을 받을 때까지 최대 40초 동안 다시 엶. ChatGPT의 Skydive 버튼이 보이지 않으면 ChatGPT도 뒤에서 엶 |
| `skydive fill --text-file <path\|-> [--over <draft_id>]` | 요청을 채움. 다른 초안, 진행 중인 작업, 떠 있는 메시지가 있으면 건드리지 않음. `--over`로 지목한 초안만 바꿔 씀 |
| `skydive submit --text-file <path\|-> --return <명령>` | 같은 조건을 다시 확인하고 Return을 한 번 보냄. 다시 누르지 않음 |
| `skydive submit --text-file <path\|->` | 아무 키도 누르지 않고, 사람이 Return을 누를 때까지 90초 동안 기다림 |
| `skydive watch [--seconds <n>]` | 작업이 끝나거나, 같은 메시지가 8초 동안 남아 있을 때까지 지켜봄. 끝나면서 남긴 글은 `message`에 담음 |
| `skydive stop` | ChatGPT 사이드바의 버튼으로 멈춤. 멈춘 것을 읽지 못하면 `stop_unconfirmed`. 그때는 `quit`으로 끄고, 그것도 안 되면 게스트를 종료함. 이 Mac에서는 사람에게 막대의 Stop과 Dock 아이콘의 종료를 부탁 |
| `skydive quit` | Skydive를 끔. 강제로 끄지는 않음. 꺼진 것을 확인하지 못하면 `quit_unconfirmed` |

모두 JSON 한 줄을 출력합니다. Skydive의 질문에 답할 때는 `fill`과 `submit`에 `--reply-to <message_id>`로 어느 메시지에 답하는지 적습니다. Return 명령을 부르기 직전에 메시지가 바뀌었으면 보내지 않습니다. 그 확인과 Return 사이의 몇 초 안에 새로 뜬 메시지는 걸러내지 못합니다.

다른 Mac(가상 머신)의 Skydive를 다룰 때는 두 명령을 바깥에서 받습니다. `--ocu`는 그 Mac에서 ocu 코드를 실행하는 명령으로 한 번에 120초까지 돌 수 있어야 하고, `--return`은 바깥에서 가상 머신 창으로 Return을 한 번 보내는 명령입니다. 게스트 시험에서 Skydive는 같은 Mac의 소프트웨어가 만든 키를 받지 않았습니다. 지금 쓰는 Mac에서도 그럴 것으로 보고, 여기서는 사람이 막대에서 Return을 누릅니다. 이 Mac에서 직접 시험하지는 않았습니다. 가상 머신에 접속하는 방법은 플러그인에 들어 있지 않습니다.

## 시험

```bash
node --test skydive/tests/
```

기록해 둔 상태를 다시 넣고, ocu에 보내는 코드는 Skydive를 흉내 낸 대역에서 실행합니다. 실제 Skydive는 움직이지 않습니다.

## 사용

Claude에게 "이 작업 Skydive로 해줘"라고 말하거나 `/skydive`를 실행합니다.
