"""로그인 무차별 대입 제한(v2 명세 2.4). 기록은 프로세스 메모리에만 둔다.

- 같은 IP: 10분 동안 10회 실패하면 막는다.
- 전체: 1시간 동안 100회 실패하면 모든 새 로그인을 막는다.
IP 헤더는 꾸밀 수 있어 전체 제한이 실제 방어선이다.
"""

import math
import threading
import time
from collections import OrderedDict, deque

IP_LIMIT = 10
IP_WINDOW_SECONDS = 10 * 60
GLOBAL_LIMIT = 100
GLOBAL_WINDOW_SECONDS = 60 * 60
MAX_TRACKED_IPS = 1000


class LoginGuard:
    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._lock = threading.Lock()
        self._by_ip: "OrderedDict[str, deque[float]]" = OrderedDict()
        self._all: deque[float] = deque()

    def reset(self) -> None:
        with self._lock:
            self._by_ip.clear()
            self._all.clear()

    def _wait(self, ip: str, now: float) -> int | None:
        """잠금을 쥔 채로 부른다. 지난 기록을 버리고, 막혔으면 기다릴 초를 돌려준다."""
        while self._all and now - self._all[0] >= GLOBAL_WINDOW_SECONDS:
            self._all.popleft()
        fails = self._by_ip.get(ip)
        if fails is not None:
            while fails and now - fails[0] >= IP_WINDOW_SECONDS:
                fails.popleft()

        waits = []
        if len(self._all) >= GLOBAL_LIMIT:
            waits.append(self._all[0] + GLOBAL_WINDOW_SECONDS - now)
        if fails is not None and len(fails) >= IP_LIMIT:
            waits.append(fails[0] + IP_WINDOW_SECONDS - now)
        return max(1, math.ceil(max(waits))) if waits else None

    def wait(self, ip: str) -> int | None:
        """세지 않고 막혔는지만 본다. 막혔으면 기다릴 초."""
        with self._lock:
            return self._wait(ip, self._clock())

    def attempt(self, ip: str, passcode_ok: bool, *, forget: bool = True) -> int | None:
        """시도 하나를 처리한다. 막혔으면 기다릴 초를, 아니면 None을 돌려준다.

        확인과 기록을 한 잠금 안에서 해야 동시에 쏟아지는 요청이 상한을 넘지 못한다.
        `forget`이 거짓이면 맞았어도 그 IP의 실패 기록을 지우지 않는다.
        """
        with self._lock:
            now = self._clock()
            blocked = self._wait(ip, now)
            if blocked is not None:
                return blocked

            if passcode_ok:
                if forget:
                    self._by_ip.pop(ip, None)
                return None

            self._all.append(now)
            fails = self._by_ip.get(ip)
            if fails is None:
                fails = self._by_ip[ip] = deque()
            fails.append(now)
            self._by_ip.move_to_end(ip)
            while len(self._by_ip) > MAX_TRACKED_IPS:
                self._by_ip.popitem(last=False)
            return None


guard = LoginGuard()
