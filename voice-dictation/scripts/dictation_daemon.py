#!/usr/bin/env uv run --quiet --script
# /// script
# requires-python = ">=3.8"
# dependencies = ["pynput>=1.7"]
# ///
"""voice-dictation 프로토타입 데몬 — 오른쪽 Option(⌥) 홀드 푸시투토크.

누르는 동안 녹음 → 떼면 whisper.cpp 전사 → 현재 활성창에 클립보드 paste.

필요 권한 (이 스크립트를 띄운 터미널 앱에 부여):
- Microphone        : rec 녹음
- Input Monitoring  : pynput 전역 키 감지
- Accessibility     : osascript Cmd+V 합성

중지: Ctrl+C
"""
import argparse
import atexit
import fcntl
import glob
import os
import queue
import shutil
import signal
import struct
import subprocess
import tempfile
import threading
import time

from pynput import keyboard

# ── 설정 (벤치마크로 검증된 기본값) ──
MODEL = os.path.expanduser("~/whisper-models/ggml-large-v3-turbo-q5_0.bin")
WHISPER_CLI = "whisper-cli"
LANG = "auto"          # ko / en / auto
# initial prompt — 명령문이 아니라 '원하는 출력 스타일의 샘플 문장'. whisper 의 --prompt 는
# '지시'가 아니라 '직전 문맥'이라 모델은 프롬프트의 스타일을 이어쓴다(OpenAI). 한국어+영어가
# 섞이고 영어는 Latin·숫자는 아라비아로 적힌 짧은 샘플 하나로 code-switching 표기를 편향한다.
# (정적이라 단순; 무음/불명료 입력의 bleed 는 디코더 임계(아래 _transcribe)로 막는다.
#  자주 쓰는 영어 용어로 다듬어도 됨.)
PROMPT = "오늘 회의에서 project 일정을 확인했고 3시에 다시 meeting을 했습니다."
TRIGGER = keyboard.Key.alt_r   # 오른쪽 Option
MIN_SEC = 0.3          # 이보다 짧은 녹음은 오발화로 간주, 무시
MAX_REC_SEC = 180.0     # 최대 녹음 시간(초) — 도달 시 정지 후 폐기(전사 안 함). release
                         # 이벤트가 아예 유실되거나 리스너 자체가 멈추는 경우까지 잡아야 하므로,
                         # 리스너 콜백이 아니라 리스너와 무관한 독립 watchdog 스레드로 감시한다
                         # (아래 _watchdog).
# rec 녹음 포맷 — whisper 친화적인 컴팩트 s16 PCM 으로 고정한다. _wav_duration
# 은 더 이상 이 값에 의존하지 않고(WAV `fmt ` 청크에서 실제 포맷을 읽음) 포맷이
# 드리프트해도 길이가 조용히 틀어지지 않으므로, 아래 -b/-e 고정은 정확성의
# 근거가 아니라 파일 크기 절감용 best-effort 다(미반영돼도 길이는 정확).
SAMPLE_RATE = 16000
CHANNELS = 1
SAMPLE_BYTES = 2       # rec -b 16 -e signed-integer 선호 포맷 s16(16-bit signed)
# 전사 타임아웃 하한 — whisper-cli 는 매 호출 fresh 프로세스라 모델 콜드 로드 +
# Metal 셰이더 컴파일(첫 호출 수십 초 가능) 비용을 짧은 발화에서도 흡수해야 한다.
WHISPER_MIN_TIMEOUT = 40.0
WHISPER_TIMEOUT_FACTOR = 4.0  # 실제 오디오 길이 대비 타임아웃 배수
# 알림(osascript) 상한 — 감시 스레드가 이 호출에서 무한정 막히면 상한 자체가
# 사라지므로(그 스레드가 유일한 감시자다), 알림은 반드시 시간 제한을 건다.
NOTIFY_TIMEOUT = 10.0
# rec 자식 종료를 기다리는 상한 — SIGINT 응답분과 SIGKILL 후 reap 에 각각 적용.
REC_EXIT_TIMEOUT = 2.0
WAV = os.path.join(tempfile.gettempdir(), "voice_dictation.wav")
LOCK = os.path.join(tempfile.gettempdir(), "voice_dictation.lock")
DEBUG = False
KEEP_DIR = None

_rec_proc = None
_recording = False
_rec_start_ts = None   # time.monotonic() 녹음 시작 시각 — watchdog 의 경과 판정 기준
                        # (wall clock 은 시각 조정으로 점프할 수 있어 monotonic 사용)
_state_lock = threading.Lock()  # _recording/_rec_proc/_rec_start_ts 전이를 원자화 —
                                 # 정상 정지(리스너)와 watchdog 폐기가 동시에 도달해도
                                 # 정확히 하나만 선점하게 한다 (아래 _claim_stop)
_dying = set()         # 종료 진행 중인 rec 자식. _claim_stop 이 _rec_proc 를 비우는
                        # 순간부터 종료가 끝날 때까지 이 자식은 전역 어디에도 없어,
                        # 그 사이 프로세스가 끝나면 정리 담당 스레드와 함께 사라지며
                        # 마이크를 쥔 채 남는다 — 그 구간을 여기서 붙잡아 둔다.
_last_watchdog_error = None   # 감시 루프의 마지막 오류 메시지 — 같은 오류 반복 시 로그 억제
_lock_fp = None        # 단일 인스턴스 락 fd — 프로세스 수명 동안 열어 둬 락 유지
_transcribe_q = queue.Queue()  # (snapshot, dur) FIFO 큐 — 단일 consumer 워커가 순서대로 전사
_wav_seq = 0           # WAV 스냅샷 고유 카운터(리스너 단일 스레드에서만 증가)


def _start_recording():
    global _rec_proc, _recording, _rec_start_ts
    with _state_lock:
        if _recording:
            return
        _recording = True
        _rec_start_ts = time.monotonic()
        # mono s16, 장치 네이티브 샘플레이트로 캡처 — -r 을 강제하지 *않는다*.
        # AirPods 등 블루투스(HFP) 입력의 네이티브는 24kHz인데 -r 16000 을 강제하면
        # SoX coreaudio 경로의 리샘플이 스트림을 잡음으로 손상시킨다(같은 AirPods를
        # 네이티브 레이트로 받는 정상 앱에선 깨끗). whisper-cli 가 임의 입력 레이트를
        # 내부에서 16kHz 로 리샘플하므로 네이티브 캡처를 그대로 넘기면 된다. -b/-e 는
        # 컴팩트 s16 선호 요청일 뿐(정확성용 아님 — _wav_duration 이 `fmt ` 청크에서
        # 실제 포맷을 읽음). SIGINT 으로 종료해야 sox 가 WAV 헤더를 정상 finalize 함.
        try:
            # 이전 녹음 파일을 먼저 제거 — rec 가 새 파일을 못 쓰는 상황(장치 점유/권한
            # 오류)에서 직전 녹음을 stale 하게 전사·붙여넣기 하는 것을 방지. 지우지
            # *못한* 경우도 같은 위험이므로(남은 파일이 그대로 스냅샷돼 전사된다)
            # FileNotFoundError 만 넘기고 나머지 OSError 는 아래 롤백으로 보낸다.
            try:
                os.remove(WAV)
            except FileNotFoundError:
                pass
            _rec_proc = subprocess.Popen(
                ["rec", "-q", "-b", str(SAMPLE_BYTES * 8), "-e", "signed-integer",
                 "-c", str(CHANNELS), WAV],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except OSError as exc:
            # rec 를 띄우지 못했거나(미설치·fd 고갈) 직전 파일을 지우지 못한 경우,
            # 위에서 세운 상태를 되돌린다. 되돌리지 않으면 _recording 이 True 로 남아
            # 이후 모든 누름이 조용히 no-op 이 되고, 감시자가 상한 시간 뒤 초기화할
            # 때까지 받아쓰기가 죽는다.
            _recording = False
            _rec_start_ts = None
            _rec_proc = None
            print(f"  (녹음 시작 실패: {exc})", flush=True)
            return
    print("● 녹음…", flush=True)


def _claim_stop(expected_ts=None, take_wav=None):
    """_recording→False 전이를 원자적으로 선점한다.

    정상 정지(리스너 release)와 watchdog 폐기(상한 도달)가 동시에 도달해도 정확히
    하나만 (True, proc, wav) 를 받고 나머지는 (False, None, None) 으로 즉시
    반환된다 — 이중 정지·이중 reap·이미 지운 파일을 전사하는 race 를 막는다.
    실제 종료·전사·삭제 같은 느린 작업은 이 함수가 반환한 뒤 락 밖에서 수행한다.

    expected_ts — 호출자가 앞서 관찰한 _rec_start_ts. 넘기면 락 안에서 동일성을
      재확인하고, 다르면 선점하지 않는다. 관찰과 선점 사이는 락 밖이라 그 틈에
      '정상 정지 + 새 누름'이 끼어들 수 있고, 그때 선점을 그대로 진행하면 상한과
      무관한 *갓 시작한* 녹음을 대신 끊게 된다. 관찰한 녹음이 아니면 손대지 않는다.

    take_wav — 넘긴 경로로 WAV 를 선점과 같은 임계구역 안에서 옮겨 오고 그 경로를
      돌려준다(옮기지 못하면 None). 선점 직후 _recording 은 이미 False 라 다음
      누름이 곧바로 새 녹음을 같은 WAV 경로에 시작할 수 있고, 그 뒤 락 밖에서
      공유 경로를 건드리면 남의 세대를 건드리게 된다 — 폐기 쪽은 새 녹음의 파일을
      지우고(녹음 중이라 믿는데 파일이 없다), 전사 쪽은 새 녹음이 쓰는 중인 파일을
      스냅샷으로 채 가거나 그 빈 파일 길이를 읽어 방금 한 말을 '너무 짧음'으로
      버린다. 경로를 선점 시점에 떼어 오면 이후 작업은 항상 자기 세대의 파일만
      본다. rec 는 fd(inode)에 계속 쓰므로 옮긴 뒤에도 그 파일에 정상 기록·마감된다.
    """
    global _recording, _rec_proc, _rec_start_ts
    with _state_lock:
        if not _recording:
            return False, None, None
        if expected_ts is not None and _rec_start_ts != expected_ts:
            return False, None, None
        _recording = False
        proc, _rec_proc = _rec_proc, None
        if proc is not None:
            # 전역에서 사라지는 바로 그 순간 추적 목록에 넣는다. 종료를 맡은 쪽이
            # 넣게 두면 선점과 등록 사이에 자식이 어디에도 없는 틈이 생기고, 그
            # 틈에 프로세스가 끝나면 종료 정리가 자식을 찾지 못한다. 이 대입 이후
            # rec 자식은 언제나 _rec_proc 이거나 _dying 둘 중 하나에서 발견된다.
            _dying.add(proc)
        _rec_start_ts = None
        taken = None
        if take_wav is not None:
            taken = take_wav
            try:
                os.replace(WAV, taken)
            except OSError:
                # rec 가 파일을 아직/전혀 만들지 못한 경우
                taken = None
        return True, proc, taken


def _terminate_rec(proc):
    """rec 자식을 SIGINT 로 먼저 종료 — sox 가 CoreAudio 입력 장치를 정상 반납해야
    마이크 표시등이 꺼진다(SIGKILL 만 쓰면 표시등이 켜진 채 남을 수 있음). 타임아웃
    시에만 SIGKILL 로 폴백.

    자식이 실제로 죽은 것을 확인했으면 True. 확인하지 못했으면 False — 이때 자식은
    *아직 살아 있고* 장치를 쥐고 있을 수 있다(거둬지지 않은 좀비가 아니다). 호출부는
    이 값을 '마이크가 반납됐다'고 말해도 되는지의 근거로 쓴다.
    """
    if proc is None:
        return True
    _dying.add(proc)   # 보통은 _claim_stop 이 이미 넣어 뒀다 — 재시도 경로를 위해 멱등
    proc.send_signal(signal.SIGINT)
    try:
        proc.wait(timeout=REC_EXIT_TIMEOUT)
    except subprocess.TimeoutExpired:
        proc.kill()
        try:
            proc.wait(timeout=REC_EXIT_TIMEOUT)   # SIGKILL 후 reap
        except subprocess.TimeoutExpired:
            # SIGKILL 을 보내고도 시간 안에 거두지 못했다는 것은 자식이 중단 불가
            # 커널 대기에 걸려 아직 살아 있다는 뜻이다. 여기서 무한정 기다리면 이
            # 함수를 부른 감시 스레드가 그대로 멎어 상한이 사라지므로 포기하고
            # 돌아가되 — 추적 목록에서는 빼지 않는다. 빼 버리면 마이크를 쥔 채로
            # 살아 있는 자식을 아무도 다시 찾지 못한다. 종료 정리가 재시도한다.
            return False
    _dying.discard(proc)
    return True


def _stop_and_transcribe():
    # WAV 는 선점과 같은 임계구역에서 고유 스냅샷으로 떼어 온다. 세 가지를 함께
    # 해결한다: (1) pynput 리스너 콜백 스레드를 즉시 풀어, 전사(최대 timeout 초)
    # 동안 다음 키 입력·녹음이 막히거나 macOS 이벤트 탭이 비활성화되지 않게 한다.
    # (2) 다음 녹음이 같은 WAV 경로를 덮어써 전사 중인 파일을 훼손하는 race 를 막는다.
    # (3) 아래 rec 종료 대기(최대 REC_EXIT_TIMEOUT 초) 동안 새 녹음이 시작돼도
    #     이 세대의 작업이 그 새 파일을 채 가거나 그 길이를 읽지 않는다.
    global _wav_seq
    _wav_seq += 1
    claimed, proc, snapshot = _claim_stop(take_wav=f"{WAV}.{_wav_seq}")
    if not claimed:
        return
    if not _terminate_rec(proc):
        print("  (경고: rec 가 종료를 확인해 주지 않음 — 마이크가 아직 잡혀 있을 수 있음)",
              flush=True)
    if snapshot is None:
        # rec 가 파일을 만들지 못한 경우(장치 점유/권한 오류 등). 조용히 넘기면
        # 사용자는 말을 하고도 아무 반응 없는 화면만 보게 되므로 이유를 남긴다.
        print("  (녹음 파일 없음 — 이번 발화는 버려집니다)", flush=True)
        return

    # 오발화(짧은 brush)는 스레드를 만들기 전에 리스너 스레드에서 바로 거른다
    # — 무의미한 워커가 쌓이지 않게. _wav_duration 은 헤더 청크만 읽어 즉시 반환된다.
    dur = _wav_duration(snapshot)
    if dur < MIN_SEC:
        print(f"  (무시: {dur:.2f}s)", flush=True)
        try:
            os.remove(snapshot)   # 고유 이름이라 다음 녹음이 덮어쓰지 않는다 — 직접 지운다
        except OSError:
            pass
        return

    _transcribe_q.put((snapshot, dur))


def _watchdog():
    """정지 이벤트가 리스너에서 오지 않아도 녹음을 강제 종료하는 독립 스레드.

    리스너 콜백 안에 심는 타이머는 리스너 자체가 멈춰 있으면 함께 죽어 무용하다 —
    이 스레드는 리스너와 완전히 별개로, 자체 폴링만으로 MAX_REC_SEC 도달을 감지한다.
    도달 시 정지 후 폐기(전사하지 않음) — 방치된 녹음을 몇 분 뒤 아무 창에나 붙여
    넣는 것은, 사용자가 자리를 비웠을 때 가장 위험한 동작이라 선택하지 않는다.
    폴링 간격을 짧게(1s) 잡아 상한 도달 후 오래 방치되지 않게 한다.
    """
    global _last_watchdog_error
    while True:
        time.sleep(1.0)   # try 밖 — 어떤 경로로 돌아와도 폴링 간격이 보장된다
        try:
            # 두 값을 한 번만 읽어 지역에 고정한다. 전역을 두 번 읽으면 그 사이에
            # 정상 정지가 _rec_start_ts 를 None 으로 만들 수 있고, 뺄셈이 TypeError
            # 로 터지면서 이 스레드가 죽는다 — 그 순간 상한이 조용히 사라진다.
            rec, started = _recording, _rec_start_ts
            if not rec or started is None:
                continue
            if time.monotonic() - started < MAX_REC_SEC:
                continue
            # expected_ts 로 '방금 관찰한 그 녹음'만 선점한다. take_wav 로 WAV 를
            # 선점과 같은 임계구역에서 떼어 와, 아래 느린 정리가 그 사이 시작된
            # 새 녹음의 파일을 건드리지 못하게 한다 (근거는 _claim_stop 참고).
            claimed, proc, discarded = _claim_stop(expected_ts=started,
                                                   take_wav=f"{WAV}.discard")
            if not claimed:
                continue  # 정상 정지가 먼저 선점했거나 다른 녹음으로 바뀜 — no-op
            stopped = _terminate_rec(proc)
            if discarded is not None:
                try:
                    os.remove(discarded)
                except OSError:
                    pass
            # 파일을 지웠다고 해서 장치가 반납된 것은 아니다 — 종료를 확인하지 못한
            # 경우까지 '정지 완료'라고 말하면, 마이크가 켜진 채인데 끝났다고 믿게 된다.
            print(f"⏱ 최대 녹음 시간({MAX_REC_SEC:.0f}s) 도달 — 정지 후 폐기(전사 생략)"
                  if stopped else
                  f"⏱ 최대 녹음 시간({MAX_REC_SEC:.0f}s) 도달 — 폐기했지만 rec 종료 미확인"
                  " (마이크가 아직 잡혀 있을 수 있음)",
                  flush=True)
            try:
                # timeout 필수 — 알림이 멎으면(Notification Center 지연, GUI 세션
                # 부재 등) 시간 제한 없는 호출은 이 스레드를 영구히 멈춰 세우고,
                # 그 순간부터 상한은 아무 신호 없이 사라진다. 아래 except 는
                # 예외만 잡을 수 있을 뿐 멈춤은 잡지 못한다.
                subprocess.run(
                    ["osascript", "-e",
                     f'display notification "최대 {MAX_REC_SEC:.0f}초 도달, 녹음을 버렸습니다" '
                     'with title "voice-dictation"'],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    timeout=NOTIFY_TIMEOUT,
                )
            except (OSError, subprocess.SubprocessError):
                pass
        except Exception as exc:   # noqa: BLE001
            # 다른 경로가 죽는 것을 잡으라고 있는 스레드가 자기 루프 때문에 죽으면
            # 안 된다. 한 틱을 거르는 편이 감시자를 영영 잃는 것보다 낫다. 다만
            # 조용히 넘기면 안 된다 — 선점에 성공한 뒤 실패한 경우 녹음은 이미
            # 멈췄는데 사용자는 아무 메시지도 받지 못하고, 반복 실패는 아무 흔적
            # 없이 돌기만 한다. 같은 오류로 로그가 넘치지 않게 메시지가 바뀔 때만 남긴다.
            msg = f"{type(exc).__name__}: {exc}"
            if msg != _last_watchdog_error:
                _last_watchdog_error = msg
                print(f"  (감시 스레드 오류 — 감시는 계속함: {msg})", flush=True)
            continue


def _save_debug_sample(wav_path, text, dur):
    """디버그 모드: 전사된 WAV 와 전사 텍스트를 KEEP_DIR 에 타임스탬프로 보존.
    프로덕션은 스냅샷을 지우지만(분석 불가), 디버그는 보존해 음질/전사를 사후 분석한다."""
    if KEEP_DIR is None:   # 호출부가 보장하지만 — 타입 좁힘 + 방어
        return
    ts = time.strftime("%Y%m%d_%H%M%S")
    base = os.path.join(KEEP_DIR, f"dict_{ts}_{_wav_seq}")
    fmt = _read_wav_format(wav_path)
    rate = fmt[0] if fmt else 0
    try:
        shutil.copy(wav_path, base + ".wav")
        with open(base + ".txt", "w") as f:
            f.write(text or "")
        print(f"  [debug] saved {base}.wav ({rate} Hz, {dur:.1f}s) -> {text!r}", flush=True)
    except OSError as exc:
        print(f"  [debug] save failed: {exc}", flush=True)


def _transcribe_worker():
    # 단일 consumer 워커(데몬). 큐에서 순서대로(FIFO) 꺼내 한 번에 하나씩 전사·주입
    # 하므로 발화 순서가 보존되고, 워커 스레드는 프로세스 전체에 정확히 하나만 존재한다.
    # 한 전사의 예외가 워커(=전체 파이프라인)를 죽이지 않도록 폭넓게 잡아 로깅만 한다.
    while True:
        path, dur = _transcribe_q.get()
        try:
            timeout = max(WHISPER_MIN_TIMEOUT, dur * WHISPER_TIMEOUT_FACTOR)
            print(f"  전사 중… ({dur:.1f}s, 타임아웃 {timeout:.0f}s)", flush=True)
            t0 = time.time()
            text = _transcribe(path, timeout)
            dt = time.time() - t0
            if DEBUG and KEEP_DIR:
                _save_debug_sample(path, text, dur)
            if not text:
                print("  (빈 결과)", flush=True)
                continue
            print(f"  ⤷ ({dt:.1f}s) {text}", flush=True)
            if not DEBUG:
                _inject(text)
        except Exception as exc:
            print(f"  (전사 오류 — 건너뜀: {exc})", flush=True)
        finally:
            try:
                os.remove(path)
            except OSError:
                pass


def _read_wav_format(path):
    """WAV `fmt ` 청크에서 (nSamplesPerSec, bytes_per_frame, header_len) 산출.

    파싱 실패 시 None. `fmt ` 청크는 sox 가 녹음 *시작* 시점에 기록하므로,
    SIGINT 중단이 파일 끝의 data 청크 size 필드를 손상시켜도 온전하다(과거
    ffprobe 경로가 깨진 이유가 바로 그 끝부분 size/duration 필드를 믿었기
    때문). 여기서는 손상될 수 있는 data 청크 size 는 읽지 않고, 데이터가
    시작되는 오프셋(header_len)과 실제 포맷만 얻는다 — 길이는 호출부에서
    파일 크기 기준으로 계산한다.

    stdlib `wave` 대신 직접 파싱: `wave` 는 WAVE_FORMAT_EXTENSIBLE 헤더나
    손상된 data size 에서 예외를 던질 수 있는 반면, 여기 필요한 필드(포맷,
    data 오프셋)만 읽는 최소 파서는 그런 입력에도 견고하고 의존성도 없다.
    """
    try:
        with open(path, "rb") as f:
            riff = f.read(12)
            if len(riff) < 12 or riff[0:4] != b"RIFF" or riff[8:12] != b"WAVE":
                return None
            sample_rate = n_channels = bits_per_sample = header_len = None
            while True:
                chunk_hdr = f.read(8)
                if len(chunk_hdr) < 8:
                    break
                chunk_id, chunk_size = struct.unpack("<4sI", chunk_hdr)
                if chunk_id == b"fmt ":
                    fmt = f.read(chunk_size)
                    if len(fmt) < 16:
                        return None
                    # 오프셋 2: nChannels(H), 4: nSamplesPerSec(I), 14: wBitsPerSample(H).
                    # EXTENSIBLE(0xFFFE) 도 이 세 필드 위치는 동일하다.
                    n_channels, sample_rate = struct.unpack("<HI", fmt[2:8])
                    bits_per_sample = struct.unpack("<H", fmt[14:16])[0]
                    if chunk_size & 1:   # 워드 정렬 패딩 바이트
                        f.read(1)
                elif chunk_id == b"data":
                    # 오디오 바이트가 시작되는 오프셋. data 청크 size(손상 가능)는
                    # 읽지 않고 여기서 멈춘다 — 손상된 size 로 전진하지 않게.
                    header_len = f.tell()
                    break
                else:
                    f.seek(chunk_size + (chunk_size & 1), 1)
            if (sample_rate is None or n_channels is None
                    or bits_per_sample is None or header_len is None):
                return None
            bytes_per_frame = (bits_per_sample // 8) * n_channels
            if sample_rate <= 0 or bytes_per_frame <= 0:
                return None
            return sample_rate, bytes_per_frame, header_len
    except OSError:
        return None


def _wav_duration(path):
    """녹음 길이(초)를 파일 크기 + 실제 포맷에서 산출 — 헤더 손상에 면역.

    이전 구현은 ffprobe 로 WAV 헤더의 duration 을 읽었는데, rec(sox) 가
    SIGINT 종료 시 헤더를 finalize 하지 못하면(간헐적) 헤더에 sentinel
    거대값이 남아 실제 수 초짜리 녹음이 수 시간으로 잘못 읽혔다. 그 값이
    MIN_SEC '너무 짧으면 무시' 가드를 통과해 whisper 가 폭주했다.

    길이는 디스크에 실제로 쓰인 바이트 수에서 산출한다(손상되는 끝부분 size
    필드가 아님). 바이트→길이 변환에 필요한 포맷(샘플레이트·프레임 바이트)과
    헤더 길이는 시작 시점에 기록돼 온전한 `fmt ` 청크에서 읽으므로, rec 포맷
    고정이 미반영돼도(예: 장치 기본 32-bit/EXTENSIBLE) 길이가 틀어지지 않는다.
    """
    fmt = _read_wav_format(path)
    if fmt is None:
        return 0.0
    sample_rate, bytes_per_frame, header_len = fmt
    try:
        size = os.path.getsize(path)
    except OSError:
        return 0.0
    data_bytes = max(0, size - header_len)
    return data_bytes / (sample_rate * bytes_per_frame)


def _transcribe(path, timeout):
    # bleed 가드: -sns(비음성 토큰 억제) + -nth 0.4(무음 임계 0.6→0.4 강화). entropy(-et 2.40)·
    # logprob(-lpt -1.00)·temperature fallback 은 기본값으로 이미 on(-nf 미전달).
    # (단발 push-to-talk 라 직전-윈도우 문맥 조건화는 무관 — 이 빌드엔 --no-context 도 없음.)
    cmd = [WHISPER_CLI, "-m", MODEL, "-f", path, "-l", LANG, "-nt", "-np",
           "-sns", "-nth", "0.4"]
    if PROMPT:
        cmd += ["--prompt", PROMPT]
    try:
        out = subprocess.run(
            cmd, capture_output=True, text=True, timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        # 손상 WAV 등으로 전사가 무한정 길어지는 폭주를 차단 — run() 은
        # 타임아웃 시 자식 프로세스를 종료(kill)한다.
        print(f"  (전사 타임아웃 {timeout:.0f}s 초과 — 중단)", flush=True)
        return ""
    return " ".join(out.stdout.split()).strip()


def _warmup():
    """첫 발화의 콜드 스타트(모델 페이지캐시 적재 + Metal 파이프라인 컴파일,
    수십 초까지 가능)를 데몬 기동 시점으로 옮긴다. 마이크를 쓰지 않고 sox -n 으로
    0.5s 저음량 톤 WAV 를 합성해 _transcribe 와 동일 경로로 한 번 돌려 모델·Metal
    캐시를 예열한다. 이후 매 fresh whisper-cli 프로세스가 그 캐시를 재사용하므로
    사용자의 첫 발화가 곧장 정상 속도로 응답한다 — 콜드 콜이 끝날 때까지 후속
    발화가 단일 워커 큐에 쌓였다가 한꺼번에 밀려드는 현상이 사라진다. 워밍업은
    best-effort: 실패해도 데몬 동작에 영향이 없으므로 조용히 넘어간다."""
    warm_wav = os.path.join(tempfile.gettempdir(), "voice_dictation_warmup.wav")
    try:
        # sox -n: 장치(마이크) 없이 합성 입력. rec 와 동일한 16kHz mono s16 포맷의
        # 짧은 톤 — 인코더/디코더 경로를 거쳐 Metal 파이프라인을 데운다.
        subprocess.run(
            ["sox", "-n", "-q", "-b", str(SAMPLE_BYTES * 8), "-e", "signed-integer",
             "-r", str(SAMPLE_RATE), "-c", str(CHANNELS), warm_wav,
             "synth", "0.5", "sine", "440", "vol", "0.02"],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        print("  워밍업 중… (모델·Metal 캐시 예열, 첫 발화 지연 제거)", flush=True)
        t0 = time.time()
        _transcribe(warm_wav, WHISPER_MIN_TIMEOUT)
        print(f"  준비 완료 ({time.time() - t0:.1f}s)", flush=True)
    except Exception as exc:
        print(f"  (워밍업 건너뜀: {exc})", flush=True)
    finally:
        try:
            os.remove(warm_wav)
        except OSError:
            pass


def _inject(text):
    # 기존 클립보드 보존 → 새 텍스트 복사 → Cmd+V → 잠시 후 복원
    old = subprocess.run(["pbpaste", "-pboard", "general"], capture_output=True, text=True).stdout
    subprocess.run(["pbcopy", "-pboard", "general"], input=text, text=True)
    # key code 9 (물리 V 키)로 Cmd+V 합성. keystroke "v" 는 문자 'v'를 현재 입력
    # 소스를 통해 키코드로 번역하는데, 한글 IME 활성 시 'v' 매핑이 없어 키스트로크가
    # 드롭되어 붙여넣기가 실패함. key code 는 물리 키를 직접 지정해 입력 소스에 무관.
    subprocess.run([
        "osascript", "-e",
        'tell application "System Events" to key code 9 using command down',
    ])
    time.sleep(0.3)
    subprocess.run(["pbcopy", "-pboard", "general"], input=old, text=True)


# 콜백에서 예외가 새어 나가면 pynput 리스너가 그대로 정지한다 — 그 순간부터 누름도
# 뗌도 전달되지 않아 받아쓰기가 조용히 죽고, 마침 녹음 중이었다면 정지 이벤트가 영영
# 오지 않는다(이 기능이 생긴 원인 그 상황). 어떤 예외든 여기서 삼키고 로그만 남긴다.
def _guarded(fn, what):
    try:
        fn()
    except Exception as exc:   # noqa: BLE001
        print(f"  ({what} 처리 오류 — 리스너 유지, 건너뜀: {exc})", flush=True)


def _on_press(key):
    if key == TRIGGER:
        _guarded(_start_recording, "누름")


def _on_release(key):
    if key == TRIGGER:
        _guarded(_stop_and_transcribe, "뗌")


def _shutdown_rec():
    """프로세스가 끝날 때 rec 자식을 반드시 정리한다.

    상한을 지키는 것은 감시 스레드인데 그 스레드는 프로세스와 함께 사라진다 —
    데몬이 먼저 끝나면(예외·SIGTERM·Ctrl+C) 남겨진 rec 는 아무도 멈추지 않아
    마이크를 쥔 채 WAV 를 무한정 키운다. 상한이 닿을 수 없는 그 구간을 닫는다.
    SIGKILL 즉사는 여전히 덮지 못한다(핸들러가 실행되지 않음) — 그 경우는
    toggle.sh 가 rec 를 따로 SIGINT 로 거둔다.
    """
    claimed, proc, _ = _claim_stop()
    if claimed:
        _terminate_rec(proc)
    # 선점은 끝났지만 종료는 아직인 자식은 전역에서 이미 사라진 상태다(_claim_stop 이
    # _rec_proc 를 비운다). 그 순간 종료가 끝나면 담당 스레드가 프로세스와 함께
    # 사라지므로, 위 선점만으로는 '정리했다'는 말이 거짓이 된다 — 정리 중 목록에서
    # 직접 찾아 마저 거둔다.
    for dying in list(_dying):
        _terminate_rec(dying)


def _on_term(signum, frame):
    # 기본 SIGTERM 처리는 즉시 종료라 atexit 이 실행되지 않는다 — 정상 종료 경로로
    # 내려보내 위 정리가 돌게 한다(SIGINT 은 이미 KeyboardInterrupt 로 그 경로를 탄다).
    raise SystemExit(128 + signum)


def _acquire_singleton_lock():
    """단일 인스턴스 보장 — 이미 다른 데몬이 락을 쥐고 있으면 즉시 종료.

    advisory flock 은 프로세스 종료/크래시 시 OS 가 자동 해제하므로 stale PID
    파일 문제가 없다. 락 fd 를 전역에 보관해 프로세스 수명 동안 락을 유지하며,
    런처·플러그인 버전·시그니처와 무관하게 중복 기동 자체를 차단한다.
    """
    global _lock_fp
    _lock_fp = open(LOCK, "w")
    try:
        fcntl.flock(_lock_fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        raise SystemExit("이미 실행 중인 voice-dictation 데몬이 있습니다 — 중복 기동 취소.")


def main():
    global DEBUG, KEEP_DIR, WAV, LOCK, TRIGGER
    # 데몬을 띄운 셸의 cwd 를 상속한 채로 살지 않는다. 이 데몬 자신은 모델·WAV·락을
    # 전부 절대경로로 들고 있어 cwd 가 사라져도 멀쩡하지만, cwd 를 물려받는 *자식* 은
    # 그렇지 않다 — whisper-cli 는 기동 시 백엔드 dylib 를 찾느라
    # std::filesystem::current_path() 를 부르고, 삭제된 cwd 에서는 getcwd 가 ENOENT 로
    # 실패해 잡히지 않은 예외로 abort 한다(SIGABRT). 워크트리나 임시 디렉터리 안에서
    # 토글을 눌렀다가 그 디렉터리가 나중에 정리되면, 데몬은 살아 있는데 전사만 매번
    # 죽는 비대칭 상태가 된다. 기동 시점에 사라지지 않는 루트로 한 번 옮겨 두면 이후
    # 모든 자식(rec·whisper-cli·osascript·pbcopy)이 온전한 cwd 를 상속한다 — 자식마다
    # cwd= 를 붙이는 국소 처치와 달리 나중에 추가되는 자식까지 자동으로 덮는다.
    os.chdir("/")
    parser = argparse.ArgumentParser(description="voice-dictation 데몬 (push-to-talk 받아쓰기)")
    parser.add_argument("--debug", action="store_true",
                        help="디버그 하네스: 오른쪽 Command(⌘) 트리거, WAV+전사를 ~/voice-dictation-debug 에 보존, 붙여넣기 생략 (프로덕션 데몬과 공존)")
    args = parser.parse_args()
    if args.debug:
        DEBUG = True
        WAV = os.path.join(tempfile.gettempdir(), "voice_dictation_debug.wav")
        LOCK = os.path.join(tempfile.gettempdir(), "voice_dictation_debug.lock")
        TRIGGER = keyboard.Key.cmd_r
        KEEP_DIR = os.path.expanduser("~/voice-dictation-debug")
        os.makedirs(KEEP_DIR, exist_ok=True)
    _acquire_singleton_lock()
    # 데몬이 어떤 이유로 끝나든 rec 를 남기지 않는다 — 상한을 지키는 감시 스레드는
    # 프로세스와 함께 사라지므로, 프로세스 종료 자체가 상한의 사각지대다.
    atexit.register(_shutdown_rec)
    signal.signal(signal.SIGTERM, _on_term)
    # 이전 비정상 종료(전사 중 프로세스 kill)로 남은 전사 스냅샷 정리. 단일 인스턴스
    # 락 획득 후이므로 다른 인스턴스의 진행 중 스냅샷을 건드리지 않는다.
    for stale in glob.glob(f"{WAV}.*"):
        try:
            os.remove(stale)
        except OSError:
            pass
    if not os.path.exists(MODEL):
        raise SystemExit(f"모델 없음: {MODEL}")
    _key_name = "오른쪽 Command(⌘)" if DEBUG else "오른쪽 Option(⌥)"
    print(f"voice-dictation {'[DEBUG] ' if DEBUG else ''}프로토타입 — {_key_name} 홀드로 받아쓰기. 중지: Ctrl+C")
    print(f"  모델: {os.path.basename(MODEL)} | 언어: {LANG}")
    if DEBUG:
        print(f"  [debug] WAV+전사 보존: {KEEP_DIR} | 붙여넣기 생략", flush=True)
    print("  (기동 직후 백그라운드 워밍업으로 첫 발화 지연을 제거합니다)")
    threading.Thread(target=_transcribe_worker, daemon=True).start()
    # 콜드 스타트 비용을 백그라운드 기동 시점으로 흡수 — 키 리스너는 즉시 활성.
    threading.Thread(target=_warmup, daemon=True).start()
    # 리스너와 무관한 최대 녹음 시간 감시 — 리스너 자체가 죽어도 동작해야 하므로
    # 리스너 콜백에 얹지 않고 별도 스레드로 둔다.
    threading.Thread(target=_watchdog, daemon=True).start()
    with keyboard.Listener(on_press=_on_press, on_release=_on_release) as listener:
        listener.join()


if __name__ == "__main__":
    main()
