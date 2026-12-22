# iphone-unlock

USB로 이 Mac에 연결된 시험 iPhone의 잠금을, iPhone을 만지지 않고 풉니다. 도구가 홈 버튼을 눌러 비밀번호 화면을 띄우고, 키체인에 저장해 둔 비밀번호를 숫자 키로 한 번 넣습니다.

입력은 내가 동의할 때만 일어납니다. 동의하는 방법은 둘입니다.

- 세션에서 하는 말: "잠금 풀어 줘"라고 시키거나, 풀어도 되는지 묻는 Claude에게 "네"라고 답합니다. 그러면 Claude가 `iphone-unlock unlock`을 실행합니다. 다른 세션이나 서브에이전트에 내 말을 그대로 전한 경우도 같습니다. 동의 한 번에 입력도 한 번입니다.
- 내 iPhone에 온 푸시의 **잠금 풀기** 버튼

비밀번호는 도구가 키체인에서 직접 읽으므로 Claude와 대화에는 보이지 않습니다.

Claude가 자기 지침 때문에 비밀번호 입력을 맡지 못할 때는 내가 시작합니다. 이 Mac의 터미널 앞에 있으면 `! iphone-unlock unlock`을 치고, Claude 앱이나 웹으로 보고 있으면 거기서는 `!` 줄이 실행되지 않으므로 푸시 버튼을 씁니다.

## 흐름

```mermaid
flowchart TD
  A["세션에서 동의<br/>Claude가 unlock 실행"] --> C
  B["푸시의 버튼"] --> G{"내 iPhone이<br/>처음 누른 것인가"}
  G -->|예| C{"잠겨 있고<br/>이어진 실패가 3번 미만인가"}
  G -->|아니오| X["404, 아무 일도 없음"]
  C -->|예| D["홈 버튼으로 깨움"]
  D --> E{"빈 비밀번호 화면인가"}
  E -->|예| F["키체인에서 비밀번호를 읽음"]
  F --> K{"숫자마다: 아직 잠겨 있고 화면이 켜져 있는가<br/>첫 숫자 앞에서는 빈 비밀번호 화면인지도"}
  K -->|예| L["첫 숫자이면 실패 횟수 +1<br/>숫자 키 하나 입력"]
  L -->|남은 숫자가 있음| K
  L -->|모두 넣음| H{"풀렸는가"}
  K -->|풀렸음| I
  K -->|아니오| J
  H -->|예| I["횟수를 0으로"]
  H -->|아니오| J["횟수를 남기고 멈춤"]
  C -->|아니오| Y["이유를 말하고 멈춤"]
  E -->|아니오| Y
```

## 각 부분이 하는 일

코드는 `scripts/src`에 있습니다.

| 파일 | 하는 일 | 기대는 것 |
|---|---|---|
| `main.swift` | 명령 다섯 개(`store`, `check`, `unlock`, `button`, `version`)를 받아 나머지를 잇습니다. | |
| `Unlock.swift` | 입력 순서와 실패 횟수. iPhone도 키체인도 모르므로 가짜 iPhone으로 시험할 수 있습니다. | |
| `Screen.swift` | iPhone 화면 사진에서 글자를 읽고, 빈 비밀번호 화면인지 판정합니다. | Apple의 공개 기능 Vision |
| `Phone.swift` | 잠금 상태·화면 켜짐·화면 사진을 읽고, 홈 버튼과 숫자 키를 보냅니다. | 읽기는 Xcode의 `devicectl`, 누르기는 **비공개** CoreDevice |
| `Secret.swift` | 비밀번호를 키체인에 저장하고 읽습니다. | macOS 키체인 |
| `Button.swift` | 한 번만 쓰는 주소를 열고, 푸시를 보내고, 누른 기기를 확인합니다. | `tailnet-inbound` 플러그인(그 안의 `tailscale`), ntfy.sh |

### 비공개 API

Xcode가 설치하는 `/Library/Developer/PrivateFrameworks/CoreDevice.framework`에서 네 가지만 부릅니다.

- `DeviceManager`: Mac에 연결된 iPhone을 찾습니다.
- `acquireDeviceUsageAssertion`: 쓰는 동안 iPhone의 개발자 기능이 꺼지지 않게 붙잡습니다.
- `HIDButton`: 홈 버튼(번호 0x0C/0x40)을 누르고 뗍니다.
- `HIDKeyboard`: 숫자 키를 누르고 뗍니다.

Apple이 공개한 기능이 아니므로 Xcode를 올리면 바뀔 수 있습니다. 그때는 빌드가 실패하거나 `check`가 멈춥니다. 선언 파일(`scripts/Interfaces`)은 [ios-remote-screen](https://github.com/agrim0312/ios-remote-screen)(MIT)에서 필요한 만큼 줄여 왔고, 키보드 부분은 프레임워크가 내보내는 이름을 읽어 더했습니다(`NOTICE`).

## 처음 설정

```bash
claude plugin install iphone-unlock@cc-plugin
```

1. iPhone: USB로 연결, 개발자 모드 켬, **설정 → 스탠바이 끔**. 스탠바이가 켜져 있으면 가로로 충전 중일 때 홈 버튼이 시계만 띄웁니다.
2. 플러그인 설정값을 넣습니다.

   ```bash
   echo '{"device_udid":"<UDID>","button_device":"<StableID>","topic_command":"<토픽을 출력하는 명령>"}' \
     | claude plugin configure iphone-unlock@cc-plugin --values-stdin
   ```

   `device_udid`는 시험 iPhone의 하드웨어 UDID로, `xcrun devicectl list devices`가 `(UDID)`라고 표시하는 값입니다. 이 표시는 Xcode 27부터 나오므로 Xcode 27 이상이 필요합니다.

   `button_device`는 버튼을 누를 iPhone의 StableID입니다. `~/.local/tailnet-inbound/bin/tailscale --socket "$HOME/Library/Application Support/tailnet-inbound/tailscaled.sock" status --json`의 `Peer`에서 그 iPhone의 `ID`입니다. 그 iPhone의 ntfy 앱은 `topic_command`가 출력하는 토픽을 구독하고 있어야 푸시가 옵니다.

   버튼을 쓰려면 `tailnet-inbound`가 쓰는 개인 tailnet의 ACL에서 버튼을 누를 iPhone이 이 Mac의 TCP 8791 포트에 닿게 허용합니다. `tailnet-inbound`는 필요한 포트만 열도록 ACL을 좁히라고 권합니다.

3. 도구를 빌드합니다. Claude에게 시켜도 되고, 직접 할 때는 설치된 플러그인의 스크립트를 부릅니다. `~/.local/bin/iphone-unlock`에 놓입니다.

   ```bash
   bash "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/cache/cc-plugin/iphone-unlock/<version>/scripts/build.sh"
   ```

   아래 명령을 이름만으로 부르려면 `~/.local/bin`이 PATH에 있어야 합니다. 빌드할 때 플러그인의 버전이 도구에 새겨지고, `iphone-unlock version`이 그 버전을 출력합니다. 플러그인을 올려 설치된 버전과 달라지면 다시 빌드합니다. Claude는 도구를 쓰기 전에 두 버전을 비교합니다.

4. **터미널 창에서** 비밀번호를 저장합니다. 두 번 묻고, 치는 글자는 보이지 않습니다. 세션의 `!` 줄에는 입력할 터미널이 없어 여기서는 쓸 수 없습니다. `<UDID>`는 `device_udid`에 넣은 값입니다. 도구는 이때 적은 iPhone에만 입력하고, 연결된 iPhone의 하드웨어 UDID가 이 값과 다르면 아무것도 누르지 않습니다. 설정값의 iPhone을 바꾸면 다시 저장합니다.

   ```bash
   iphone-unlock store <UDID>
   ```

5. 숫자를 넣지 않고 비밀번호 화면까지만 띄워 봅니다.

   ```bash
   iphone-unlock check
   ```

`build.sh --adhoc --out <폴더>`는 인증서 없이 빌드합니다. `check`를 시험할 때만 쓰며, 이렇게 만든 도구는 저장된 비밀번호를 읽지 못합니다. 그래도 `store`는 먼저 해 두어야 합니다. `check`는 어느 iPhone을 다룰지를 저장된 항목에서 읽습니다.

## 비밀번호를 다루는 방법

- 키체인의 `iphone-unlock` 항목 하나에만 있습니다. 명령 인자, 출력, 기록, 파일, 환경 변수에는 넣지 않습니다.
- 항목을 읽는 것은 같은 Apple Development 인증서로 서명된 이 도구뿐입니다. 다시 빌드해도 인증서가 같으면 묻지 않고 읽습니다. 인증서가 바뀌면 새 도구는 예전 항목을 읽지도 지우지도 못하므로, `security delete-generic-password -s iphone-unlock`으로 지운 뒤 `store`를 다시 합니다.
- 화면이 빈 비밀번호 화면으로 확인된 뒤에야 읽습니다.
- **막지 못하는 것:** 이 Mac에서 내 계정으로 도는 프로그램은 같은 인증서로 서명한 도구를 만들거나 이 도구를 직접 실행할 수 있습니다. 키체인은 다른 프로그램이 우연히 읽는 것은 막지만, 내 계정을 쓰는 프로그램이 작정하면 막지 못합니다. Claude가 동의를 받고서만 `unlock`을 실행하는 것도 스킬의 규칙이지 기술적인 잠금이 아닙니다.

## 버튼이 안전한 이유

- 주소에는 푸시마다 새로 만든 256비트 값이 들어 있고, 한 번 쓰면 닫힙니다.
- Mac은 `127.0.0.1`의 8791 포트에서만 듣고, 한 번에 버튼 하나만 엽니다. 밖에서는 개인 tailnet의 기기만 `tailnet-inbound`를 거쳐 닿습니다.
- 주소를 알아도 설정해 둔 iPhone이 아니면 거절합니다. 어느 기기인지는 Tailscale에 물어 확인합니다. 이 Mac에서 보낸 요청도 거절합니다.
- 푸시는 ntfy.sh를 거치므로 ntfy.sh는 주소를 볼 수 있습니다. 위 확인 때문에 주소만으로는 쓸 수 없습니다.
- 버튼을 누를 iPhone이 잠겨 있으면 먼저 잠금을 풀어야 합니다. ntfy 앱의 소스를 보면 알림 버튼은 [앱을 앞으로 띄우는 방식](https://developer.apple.com/documentation/usernotifications/unnotificationactionoptions/foreground)으로 등록되고, Apple 문서에 따르면 이때 iOS가 잠금 해제를 요구합니다. 실제 잠긴 iPhone에서 재지는 않았습니다.

## 멈추는 경우

입력은 빈 비밀번호 화면을 확인한 뒤에만 시작합니다. 다만 확인할 화면을 찍은 때부터 첫 숫자를 넣을 때까지 길게는 2초쯤 틈이 있습니다. 도구는 돌아가는 동안 아무도 iPhone을 만지지 않는다고 봅니다.

**알아채지 못하는 것:** 두 번째 숫자부터는 화면이 켜져 있는지만 봅니다. 입력하는 도중에 전화가 오는 것처럼 화면이 켜진 채 다른 화면으로 바뀌면 알아채지 못하고, 남은 숫자가 그 화면에 들어갈 수 있습니다. 숫자마다 화면 내용까지 읽으면 입력이 그만큼 느려집니다.

| 상황 | 하는 일 |
|---|---|
| 이미 풀려 있음 | 아무것도 누르지 않습니다. |
| USB로 연결되어 있지 않음 | 아무것도 누르지 않고, 버튼 푸시도 보내지 않습니다. Wi-Fi로만 닿는 iPhone은 누구 손에 있는지 알 수 없습니다. iPhone에 붙는 데 시간이 걸리므로, 붙은 뒤에 한 번 더 확인합니다. |
| 화면이 가로(StandBy) | 멈춥니다. |
| 비밀번호 칸에 이미 숫자가 있음 | 멈춥니다. 화면이 꺼진 뒤 다시 해 봅니다. |
| 여러 번 틀려 iPhone이 입력을 막아 둠 | 숫자판이 나오지 않으므로 홈을 몇 번 눌러 본 뒤 멈춥니다. |
| 첫 숫자를 넣기 직전에 화면이 꺼졌거나 빈 비밀번호 화면이 아님(전화가 온 경우 등) | 숫자를 넣지 않고 멈춥니다. 실패로 세지 않습니다. |
| 두 번째 숫자부터, 넣기 직전에 화면이 꺼져 있음 | 남은 숫자를 넣지 않고 멈춥니다. 실패 한 번으로 셉니다. |
| 입력 중에 iPhone이 풀림 | 숫자마다 넣기 직전에 잠김을 확인하고, 풀렸으면 남은 숫자를 넣지 않습니다. 확인과 숫자 사이의 1초 안팎에 풀리면 숫자 하나가 풀린 화면에 들어갈 수 있습니다. |
| 이어서 3번 실패 | iPhone을 직접 풀고 `check`를 할 때까지 입력하지 않습니다. iOS가 입력을 막기 시작하기 전에 멈추려는 것입니다. `store`로 비밀번호를 다시 저장해도 횟수는 남습니다. 다시 저장한 비밀번호도 틀리면 iOS의 실패가 더 쌓이기 때문입니다. 도구는 자기가 넣은 횟수만 압니다. |
| 숫자 키를 누른 뒤 떼지 못함 | 멈추고, 그 숫자가 들어갔는지 모른다고 말합니다. |
| Claude가 동의를 받거나 버튼을 보낸 뒤 저장된 iPhone이 바뀜 | 아무것도 누르지 않습니다. |
| 다른 실행이 진행 중 | 멈춥니다. 두 시작 방법이 같은 자물쇠를 씁니다. |

## 잰 것과 모르는 것

2026-12-15에 iPhone 15 Pro(iOS 27.2.1, 한국어), Xcode 27.1, macOS 27.0.1로 쟀습니다.

- `! iphone-unlock unlock` 한 줄로 첫 시도에 풀렸습니다.
- 잠기고 꺼진 화면에서 홈 두 번으로 비밀번호 화면이 뜹니다. 도구로는 5~8초 걸립니다.
- 새로 빌드한 도구는 첫 글자 인식에 약 17초가 걸립니다. 그래서 버튼을 누르기 전에 인식을 한 번 돌려 둡니다.
- 셀룰러에 있는 iPhone에서 푸시 버튼(`http`)이 이 Mac에 닿습니다. 주소를 여는 방식(`view`)은 한 번 눌러도 요청이 두 번 와서 쓰지 않습니다.
- 사람이 보지 않는 동안 비밀번호 화면을 여러 번 띄우면 Face ID가 꺼지고 비밀번호를 요구합니다. 한 번 풀면 돌아옵니다.
- Mac 화면이 잠긴 동안에도, 같은 인증서로 서명한 시험용 도구가 키체인의 연습용 항목을 읽고 iPhone의 버튼·키 입력 기능을 열었습니다. 이 Mac의 로그인 키체인은 시간이 지나도 잠기지 않게 되어 있습니다.

아직 모르는 것:

- 지금의 입력 순서로 풀리는지. 위의 첫 시도는 첫 숫자 앞에서 화면을 다시 읽고 숫자마다 화면이 켜져 있는지 보기 전의 도구로 쟀습니다.
- Claude가 `unlock`을 실행해 풀리는지. 내가 친 `!` 줄로만 쟀습니다.
- 푸시 버튼을 눌러 실제로 풀리는지. 누른 요청이 Mac에 닿는 것까지만, 고정 포트 8791이 아닌 임의의 포트로 쟀습니다.
- iPhone을 다시 켠 뒤 한 번도 풀지 않은 상태, 오래 잠겨 있던 상태에서 되는지.
- Mac 화면이 잠긴 동안 비밀번호를 넣어 실제로 풀리는지.
- 영어 화면. 문구는 넣어 두었지만 실제 화면으로 재지 않았습니다.

Mac이 잠자기에 들어가거나 재부팅으로 `tailnet-inbound`가 꺼지면 버튼은 닿지 않습니다.

## 시험

```bash
tests/run.sh
```

가짜 iPhone과 지어낸 비밀번호를 씁니다. iPhone과 키체인을 다루는 파일은 시험 빌드에 들어가지 않습니다.
