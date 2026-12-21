# bee

Bee 웨어러블과 Bee 앱에 쌓인 데이터(대화와 전사, 하루 요약, 사실, 할 일, 저널, 인사이트, 위치, 휴대폰 갤러리에서 동기화된 사진)를 Claude Code가 `bee` CLI로 읽게 하는 플러그인입니다. 스크립트 없이 skill 안내문 하나로, 새 세션이 설치부터 로그인, 읽기까지 따라갈 수 있게 합니다.

## 흐름

```mermaid
flowchart LR
  A[bee status] -->|Not logged in| B[bee login<br/>인증 링크 출력]
  B --> C[사용자가 링크를 열거나<br/>Bee 앱으로 QR 스캔·승인]
  C -->|승인| G[bee status] --> D[Verified as 이름]
  C -->|5분 경과| E[Login timed out] --> B
  A -->|Verified| D
  D --> F[bee conversations / daily / search … --json]
```

## 설치

```
claude plugin install bee --marketplace jongwony/cc-plugin
npm install -g @beeai/cli
bee version
```

npm이 postinstall 스크립트가 allow-scripts에 없다고 경고할 수 있습니다. 그 스크립트는 함께 들어 있는 `bee` 실행 파일에 실행 권한만 줍니다. `bee version`이 버전을 출력하면 설치는 정상입니다.

## 로그인

1. 휴대폰의 Bee 앱을 최신 버전으로 올리고, 설정에서 앱 버전을 5번 눌러 Developer Mode를 켭니다.
2. `bee login`을 실행하면 `https://bee.computer/connect#…` 링크가 나오고, 약 5분 동안 승인을 기다립니다.
3. 계정 주인이 링크를 열거나 그 페이지의 QR을 Bee 앱으로 스캔해 승인합니다.
4. `bee status`가 `Verified as <이름>`을 보이면 끝입니다.

앱이 열리기만 하고 확인 화면이 없으면 요청이 `Login timed out`이나 `Pairing request expired`로 끝납니다. 앱 업데이트와 Developer Mode를 확인한 뒤 `bee login`을 다시 실행하세요. 다시 실행한 `bee login`이 같은 링크를 내놓으면 그 요청도 이미 만료된 것이니, 한 번 더 실행해 새 링크를 받으세요.

## CLI와 MCP

Claude Code에서는 이 플러그인처럼 CLI를 Bash로 실행하는 것으로 충분합니다. 셸이 없는 Claude Desktop에서 쓰려면 `bee mcp connect claude`가 연 설치 패키지에서 Install을 눌러 MCP 커넥터를 연결해야 합니다.

## 개인정보

Bee 데이터는 대화 전사와 위치까지 담긴 개인 기록입니다. Claude가 읽은 내용은 그 세션의 대화 기록에 남습니다. 할 일이나 사실을 바꾸는 명령은 사용자가 그 변경을 요청할 때만 실행합니다.

참고: [Bee CLI 문서](https://docs.bee.computer/docs/cli) · [Bee MCP 문서](https://docs.bee.computer/docs/mcp)
