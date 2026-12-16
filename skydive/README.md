# skydive

ChatGPT 데스크톱 앱의 Mac 조작 기능인 Skydive에 일을 맡길 때, 그 앞뒤를 Claude가 맡는 플러그인입니다.

**Claude가 Skydive를 실행하지는 않습니다.** 2026년 12월 16일에 확인한 공식 문서에는 다른 프로그램이 Skydive를 부르는 방법이 없습니다. 켜고, 요청을 넣고, 멈추는 일은 사람이 합니다. 근거는 [분석 보고서](docs/analysis.md)에 있습니다.

## 흐름

```mermaid
flowchart LR
  A[Claude: 요청문 작성,<br/>시작 상태 보관,<br/>되돌릴 방법 안내] -->|사람이 시작하자고 하면| B[사람: Skydive를 켜고<br/>요청을 입력]
  B --> C[Skydive: 화면에서 작업]
  C -->|사람이 지켜보며 수정·중지| C
  C --> D[사람: 끝났다고 알림]
  D --> E[Claude: 결과를 읽어 확인]
```

## 필요한 것

- macOS 26 이상, 최신 ChatGPT 데스크톱 앱
- Skydive를 쓸 수 있는 계정: EEA·영국·스위스 밖의 ChatGPT Pro, 또는 ChatGPT Business Premium 좌석(Plus와 Business Standard는 제외)
- macOS 권한: 화면 기록과 손쉬운 사용. 음성으로 쓸 때만 마이크

## 설치

```bash
claude plugin marketplace add jongwony/cc-plugin
claude plugin marketplace update cc-plugin
claude plugin install skydive@cc-plugin
```

`add`는 이미 등록된 마켓플레이스를 새로 받지 않습니다. 예전에 등록해 두었다면 `update`를 해야 목록에 skydive가 나옵니다. 이미 열려 있는 Claude Code 세션에서는 설치한 뒤 `/reload-plugins`를 실행하거나 세션을 새로 엽니다.

기본 설치 스크립트(`scripts/install.sh`)는 이 플러그인을 설치하지 않습니다.

## 사용

Claude에게 "이 작업 Skydive로 하게 준비해줘"라고 말하거나 `/skydive`를 실행합니다.
