# tailnet-inbound

Tailscale.app이 한 tailnet에 붙어 있는 Mac을, 다른 tailnet의 기기에서도 접속할 수 있게 합니다. 두 번째 `tailscaled`를 userspace 모드로 띄우고, caffeinate처럼 켜고 끕니다.

예: Mac은 회사 tailnet에 둔 채, 개인 tailnet의 iPhone·iPad에서 Screens 같은 화면 공유 앱으로 이 Mac에 접속합니다.

## 동작

- 두 번째 `tailscaled`는 `go install`로 `~/.local/tailnet-inbound/bin`에 빌드합니다. PATH에 넣지 않으므로 앱의 `tailscale` CLI를 가리지 않습니다.
- `--tun=userspace-networking`으로 돕니다. macOS에 라우트나 DNS를 더하지 않고, 앱 쪽 tailnet과 충돌하지 않습니다. 두 번째 tailnet 주소로 들어온 연결은 이 Mac의 localhost로 이어집니다.
- **들어오는 접속만** 다룹니다. 이 Mac에서 두 번째 tailnet의 기기로 나가려면 SOCKS5 프록시(`--socks5-server`)를 따로 설정해야 하며, 이 플러그인은 하지 않습니다.
- `on`이 상태 폴더에 둔 plist로 띄우는 launchd 작업으로 돕니다. 의도치 않게 죽으면 launchd가 다시 띄웁니다. `~/Library/LaunchAgents`에는 아무것도 두지 않으므로, 재부팅하거나 로그아웃하면 꺼진 채로 있고 토글로 켤 때까지 스스로 켜지지 않습니다. 상태줄 표시로 켜짐 여부를 보고 꺼져 있으면 토글로 켭니다.
- 끄면(`off`나 토글) 작업을 내려 다시 띄우지 않고, 로그인 상태는 남깁니다. 다시 켤 때 로그인이 필요 없습니다.
- 백그라운드 자동 업데이트는 없습니다. 이미 켜져 있을 때의 `on`은 아무것도 바꾸지 않습니다. 꺼진 상태에서 켤 때마다 빌드된 버전을 Tailscale.app CLI 버전(앱이 없으면 최신 `tailscale.com` 모듈)과 비교하고, 다르면 먼저 다시 빌드합니다. 빌드는 1분 안팎 걸리고, Go 캐시가 비어 있는 첫 빌드는 더 오래 걸립니다.

## 사전 준비

- macOS
- Go (`brew install go`). 기본값 `GOTOOLCHAIN=auto`와 네트워크가 필요합니다. `tailscale.com`이 설치된 Go보다 새 버전을 요구하면 Go가 그 버전을 내려받습니다.
- python3 (Command Line Tools: `xcode-select --install`)
- Tailscale.app standalone 버전, `/Applications/Tailscale.app` (버전 기준으로 씁니다. 없으면 최신 모듈로 빌드합니다)
- 접속받을 서비스. 화면 공유라면 시스템 설정 → 일반 → 공유 → 화면 공유
- 두 번째 tailnet에 로그인할 브라우저

## 설정

```bash
echo '{"hostname":"<name>"}' | claude plugin configure tailnet-inbound@cc-plugin --values-stdin
```

- `hostname`: 두 번째 tailnet에서 이 Mac이 쓸 이름(DNS 레이블: 영문자, 숫자, 하이픈). 비워 두면 `<LocalHostName>-inbound`입니다. 로그인할 때만 쓰이고, 스킬을 거쳐서만 스크립트에 전달됩니다. `claude plugin configure tailnet-inbound@cc-plugin`은 현재 값을 보여 줍니다.

## 사용

Claude Code에서 `/tailnet-inbound:tailnet-inbound`로 켜고 끄거나, 스크립트를 직접 부릅니다.

```bash
S="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/cache/cc-plugin/tailnet-inbound/<version>/scripts/tailnet-inbound.sh"
bash "$S" toggle        # STARTED / STOPPED
bash "$S" login <hostname>  # 처음 켤 때: 출력된 URL을 브라우저에서 승인. 직접 부를 때는 설정한 hostname이 전달되지 않으니 인자로 줍니다
bash "$S" status
bash "$S" check 5900    # 자기 tailnet 주소로 5900에 접속해 응답 확인
```

플러그인을 지울 때만 따로 실행합니다. launchd 작업을 내리고 바이너리와 로그인 상태를 지웁니다.

```bash
bash "$S" uninstall
```

접속은 `status`에 나오는 MagicDNS 이름(`<hostname>.<tailnet>.ts.net`)으로 하고, MagicDNS가 꺼져 있으면 `status`에 나오는 100.x 주소로 합니다.

## 보안

- 두 번째 tailnet의 기본 ACL은 모든 기기 사이의 접속을 허용합니다. 그대로 두면 그 tailnet의 모든 기기가 이 Mac의 localhost에서 열려 있는 서비스 전체에 닿습니다. 접속할 기기와 포트(예: 5900)만 허용하도록 ACL을 좁히는 것을 권합니다.
- 두 번째 tailnet 계정이 탈취되면, 남는 방어선은 화면 공유 같은 서비스 자체의 인증입니다.
- 앱 쪽 tailnet에는 아무것도 공유하지 않습니다.

## 상태줄

두 번째 데몬의 프로세스는 `tailnet-inbound/bin/tailscaled`를 경로에 담고 있습니다. 상태줄에서 이렇게 켜짐 여부를 그릴 수 있습니다.

```bash
pgrep -f 'tailnet-inbound/bin/tailscaled' >/dev/null && printf "📲 "
```
