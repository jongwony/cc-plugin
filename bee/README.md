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

앱이 열리기만 하고 확인 화면이 없으면 요청이 `Login timed out`이나 `Pairing request expired`로 끝납니다. 앱 업데이트와 Developer Mode를 확인한 뒤 `bee login`을 다시 실행하세요.

## "녹음 중"으로 남은 대화

앱에서 `Process now`를 누르지 않아도 Claude는 처리를 기다리지 않고 그때까지 올라온 전사를 읽습니다. 처리가 끝나야 생기는 것은 요약입니다.

- Bee는 보통 마지막 발화 후 6분쯤 지나면 대화를 닫고 요약을 만듭니다. 그 전에 녹음이 끊기면 대화가 "녹음 중"으로 남을 수 있습니다.
- Claude는 마지막 발화가 10분 넘게 지난 대화는 녹음이 멈췄을 가능성이 크다고 봅니다.
- 열린 채 남은 대화에는 다음 녹음이 이어 붙습니다. Claude는 발화 사이에 긴 공백이 있으면 앞뒤를 별개의 자리로 나눠 읽습니다.
- 처리를 앞당기는 명령은 CLI와 개발자 API에 없습니다. 요약이 바로 필요하면 Bee 앱(Mac 앱 포함)에서 `Process now`를 누르거나, Claude에게 눌러 달라고 요청하세요. 누르면 그 대화는 거기서 닫힙니다.

## CLI와 MCP

Claude Code에서는 이 플러그인처럼 CLI를 Bash로 실행하는 것으로 충분합니다. 셸이 없는 Claude Desktop에서 쓰려면 `bee mcp connect claude`가 연 설치 패키지에서 Install을 눌러 MCP 커넥터를 연결해야 합니다.

## 개인정보

Bee 데이터는 대화 전사와 위치까지 담긴 개인 기록입니다. Claude가 읽은 내용은 그 세션의 대화 기록에 남습니다. 할 일이나 사실을 바꾸는 명령은 사용자가 그 변경을 요청할 때만 실행합니다.

참고: [Bee CLI 문서](https://docs.bee.computer/docs/cli) · [Bee MCP 문서](https://docs.bee.computer/docs/mcp)
