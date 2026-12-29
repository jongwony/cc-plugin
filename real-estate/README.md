# real-estate

건물 이름만 말하면 주소를 찾아 맞는 건물인지 확인하고, 국토교통부 실거래가(매매·전월세)를 목록으로 보여 주는 플러그인입니다.

```mermaid
flowchart LR
  A[건물 이름] --> B[address-search<br/>도로명주소 API]
  B -->|한 곳, 이름 일치| D[korea-realestate MCP<br/>실거래가 조회]
  B -->|여러 곳이거나 이름이 다름| C[사용자가 고름] --> D
  B -->|없음| E[동네를 물음]
  D --> F[매매·전월세 표]
```

## 들어 있는 것

| 구성 | 하는 일 |
|---|---|
| `address-search` skill | 건물 이름, 도로명, 지번으로 주소와 법정동코드를 찾음 |
| `real-estate` skill | 대상을 확인한 뒤 실거래가를 조회하고 정리 |
| `korea-realestate` MCP 서버 | 국토교통부 실거래가 조회. [korea-realestate-mcp](https://github.com/hall7024/korea-realestate-mcp) 0.1.2를 버전을 고정해 실행 |

조회는 정부 서버(`business.juso.go.kr`, `apis.data.go.kr`)로만 갑니다. MCP 서버 프로그램은 처음 실행할 때 npm에서 내려받습니다.

## 준비

**1. 프로그램**

| 필요한 것 | 쓰는 곳 | 확인 |
|---|---|---|
| Node.js 22 이상 | 실거래가 MCP 서버 | `node -v` |
| `python3` | 주소 검색 | `python3 --version` |

**2. 키** (둘 다 무료)

| 키 | 받는 곳 | 환경변수 | Keychain 항목 |
|---|---|---|---|
| 주소 검색 승인키 | [주소기반산업지원서비스](https://business.juso.go.kr) → 주소정보 API 연계 → 도로명주소 **검색 API** | `JUSO_CONFM_KEY` | `api-key/juso-go-kr` |
| 공공데이터포털 일반 인증키 | [공공데이터포털](https://www.data.go.kr) → 마이페이지 | `DATA_GO_KR_SERVICE_KEY` | `api-key/data-go-kr` |

- 승인키는 운영용과 개발용이 있습니다. 운영용은 본인인증이 필요하고, 개발용은 본인인증 없이 나오지만 기간이 정해져 있습니다.
- 승인키는 끝의 `=`까지 복사하세요. 두 번 눌러 고르면 `=`가 빠질 수 있습니다.

**3. 활용신청** — 공공데이터포털은 자료마다 따로 신청합니다. 자동승인이고 24개월마다 연장합니다.

| 종류 | 매매 | 전월세 |
|---|---|---|
| 연립·다세대(빌라) | [신청](https://www.data.go.kr/data/15126467/openapi.do) | [신청](https://www.data.go.kr/data/15126473/openapi.do) |
| 아파트 | [신청](https://www.data.go.kr/data/15126469/openapi.do) | [신청](https://www.data.go.kr/data/15126474/openapi.do) |
| 오피스텔 | [신청](https://www.data.go.kr/data/15126464/openapi.do) | [신청](https://www.data.go.kr/data/15126475/openapi.do) |

단독·다가구, 토지, 상업업무용, 공장·창고, 분양·입주권은 볼 때 신청하면 됩니다.

**4. 키 저장** — 환경변수가 있으면 그 값을 쓰고, 없으면 macOS 로그인 Keychain에서 읽습니다. 터미널에서 아래 명령을 실행하면 값을 묻습니다. 키를 대화창에 붙여 넣지 마세요. 플러그인을 설치한 뒤에 공공데이터포털 키를 저장했다면 새 세션을 열어야 적용됩니다.

```
security add-generic-password -U -a "$USER" -s api-key/juso-go-kr -w
security add-generic-password -U -a "$USER" -s api-key/data-go-kr -w
```

## 설치

```
claude plugin marketplace add jongwony/cc-plugin
claude plugin install real-estate@cc-plugin
```

같은 MCP 서버를 따로 등록해 두었다면 하나를 지우세요. 조회가 막히면 Claude에게 "실거래가 키 상태 확인해 줘"라고 하면 됩니다. Claude가 [`references/setup.md`](references/setup.md)를 읽고 어느 키나 신청이 빠졌는지 찾습니다.

## 알아 둘 점

- 매매는 2006년 1월, 전월세는 2011년 1월 계약부터 있습니다. 호수는 공개되지 않습니다.
- 매매 신고 기한이 계약 후 30일이라 최근 한두 달은 건수가 적게 나옵니다.
- 짧은 시간에 많이 부르면 서버가 잠시 거절합니다. 그래서 이름만으로 여러 지역을 훑지 않고, 주소를 먼저 찾습니다.
- 결과는 참고 자료이며 계약이나 투자 판단의 근거가 아닙니다.
