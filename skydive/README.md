# skydive

ChatGPT 데스크톱 앱의 Mac 조작 기능인 Skydive에 Claude가 일을 맡기는 플러그인입니다. Claude가 요청을 넣고, Skydive의 질문을 읽고, 필요하면 멈추고, 결과를 확인합니다. 사람은 중간에 글이나 말로 방향을 잡습니다.

**OpenAI가 지원하는 방법은 아닙니다.** 2026년 12월 16일에 확인한 공식 문서에는 다른 프로그램이 Skydive를 부르는 방법이 없습니다. 이 플러그인은 화면 조작 도구 ocu로 Skydive 창을 직접 다루므로, 앱이 바뀌면 동작하지 않을 수 있습니다. 근거와 시험 기록은 [분석 보고서](docs/analysis.md)에 있습니다.

## 흐름

```mermaid
flowchart TD
  A[요청문을 쓰고 원본 사본을 둠] --> B[open, fill: 막대를 열고 요청을 채움]
  B --> C{Skydive가 맨 앞이고<br/>요청이 그대로 들어갔나?}
  C -->|아니오| X[Return을 누르지 않고 이유를 알림]
  C -->|예| D[submit: Return 한 번]
  D --> E[watch: 지켜봄]
  E -->|질문| F[요청으로 답이 정해지면 답하고,<br/>아니면 사람에게 물음]
  F --> B
  E -->|멈춰야 할 때| S[stop]
  E -->|끝남| G[문서를 읽어 결과 확인]
```

## 필요한 것

- macOS 26 이상, 최신 ChatGPT 데스크톱 앱
- Skydive를 쓸 수 있는 계정: EEA·영국·스위스 밖의 ChatGPT Pro, 또는 ChatGPT Business Premium 좌석(Plus와 Business Standard는 제외)
- Skydive의 macOS 권한: 화면 기록과 손쉬운 사용. 음성으로 쓸 때만 마이크
- [open-computer-use](https://www.npmjs.com/package/open-computer-use)(`ocu`)와 손쉬운 사용 권한, Node.js 18 이상
- ChatGPT 창과 그 사이드바가 열려 있을 것. 멈추기에 사이드바의 Skydive 버튼을 씁니다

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
| `skydive state` | 막대의 상태를 읽음 |
| `skydive open` | Dock 아이콘을 누른 것처럼 막대를 열고 커서를 둠 |
| `skydive fill --text-file <path\|->` | 요청을 채움. 다른 초안이 있으면 건드리지 않음 |
| `skydive submit --text-file <path\|-> --return <명령>` | 조건을 확인하고 Return을 한 번 보냄. 다시 누르지 않음 |
| `skydive watch [--seconds <n>]` | 끝나거나 같은 메시지가 8초 동안 남아 있을 때까지 지켜봄 |
| `skydive stop` | ChatGPT 사이드바의 버튼으로 멈춤 |

모두 JSON 한 줄을 출력합니다. 다른 Mac(가상 머신)의 Skydive를 다룰 때는 두 명령을 바깥에서 받습니다. `--ocu`는 그 Mac에서 ocu 코드를 실행하는 명령이고, `--return`은 그 Mac에서 Return을 한 번 누르는 명령입니다. Skydive는 같은 Mac에서 소프트웨어가 만든 키를 받지 않으므로, 지금 쓰는 Mac에서는 사람이 막대에서 Return을 눌러야 합니다. 가상 머신에 접속하는 방법은 플러그인에 들어 있지 않습니다.

## 시험

```bash
node --test skydive/tests/
```

기록해 둔 상태를 다시 넣어 판단만 검사합니다. 실제 Skydive는 움직이지 않습니다.

## 사용

Claude에게 "이 작업 Skydive로 해줘"라고 말하거나 `/skydive`를 실행합니다.
