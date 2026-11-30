#!/usr/bin/env python3
"""Client for e2e.sh section E: keep-alive connections and in-flight requests during a gateway update.

CONNS keep-alive connections each send REQS requests (default 10 x 10 = 100), pausing between
requests. A failed request is not retried, so the effect on a plain client shows; the next request
opens a new connection. One line per request:
  start end conn req result status server seconds conn(new|reused) detail
result:
  ok            2xx/3xx response
  cut-idle      the connection had been closed while idle: the error came as soon as the request was sent
  cut-inflight  the connection was closed while the response was awaited
  timeout       no response within --timeout
  error         4xx/5xx, or another network error
detail "Connection: close": the response asked the client to close the connection after it.
The last line is a summary for e2e.sh:
  SUMMARY ok=N cut_idle=N cut_inflight=N timeout=N error=N close_after_response=N
Only the Python standard library is used.
"""
import argparse, http.client, socket, threading, time
from datetime import datetime

UA = "Mozilla/5.0 (e2e-inflight) Edge/131.0"
lock = threading.Lock()
rows = []


def ts():
    return datetime.now().strftime("%H:%M:%S.%f")[:-3]


def worker(i, a):
    conn, fresh = None, True
    for j in range(a.reqs):
        if conn is None:
            conn, fresh = http.client.HTTPConnection(a.host, a.port, timeout=a.timeout), True
        start, t0 = ts(), time.monotonic()
        result, status, srv, detail = "ok", "-", "-", ""
        try:
            # Accept: curl always sends one; without it the WAF (managed rules) answers 403.
            conn.request("GET", a.path, headers={"User-Agent": UA, "Accept": "*/*"})
            r = conn.getresponse(); r.read()
            status, srv = r.status, r.getheader("x-backend-srv", "-")
            if r.status >= 400:
                result = "error"
            if (r.getheader("connection") or "").lower() == "close":
                detail = "Connection: close"; conn.close(); conn = None
        except (http.client.RemoteDisconnected, ConnectionResetError, BrokenPipeError,
                http.client.BadStatusLine, http.client.IncompleteRead) as e:
            result = "cut-idle" if time.monotonic() - t0 < 0.1 else "cut-inflight"
            detail = type(e).__name__; conn.close(); conn = None
        except (socket.timeout, TimeoutError) as e:
            result, detail = "timeout", type(e).__name__; conn.close(); conn = None
        except OSError as e:
            result, detail = "error", f"{type(e).__name__}: {e}"; conn.close(); conn = None
        row = (f"{start} {ts()} c{i:02d} r{j:02d} {result:12} {status!s:>3} {srv:16} "
               f"{time.monotonic() - t0:5.2f} {'new' if fresh else 'reused':6} {detail}")
        fresh = False
        with lock:
            rows.append((result, detail, row)); print(row, flush=True)
        time.sleep(a.pause)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--host", required=True)
    p.add_argument("--port", type=int, default=8080)
    p.add_argument("--path", default="/app/home")
    p.add_argument("--conns", type=int, default=10)
    p.add_argument("--reqs", type=int, default=10)
    p.add_argument("--pause", type=float, default=1.5, help="seconds between requests on a connection")
    p.add_argument("--timeout", type=float, default=15)
    a = p.parse_args()
    th = [threading.Thread(target=worker, args=(i, a)) for i in range(a.conns)]
    for t in th:
        t.start()
    for t in th:
        t.join()
    n = {k: 0 for k in ("ok", "cut-idle", "cut-inflight", "timeout", "error")}
    for result, _, _ in rows:
        n[result] += 1
    closes = sum(1 for result, detail, _ in rows if result == "ok" and detail == "Connection: close")
    print(f"SUMMARY ok={n['ok']} cut_idle={n['cut-idle']} cut_inflight={n['cut-inflight']} "
          f"timeout={n['timeout']} error={n['error']} close_after_response={closes}", flush=True)


if __name__ == "__main__":
    main()
