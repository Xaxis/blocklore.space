"""Plays the other program on the shared machine for the lab's port recipe (features/security.md):
watches the lab's output file (argv[1]) and, once the lab prints "lab: test ports from N", takes
node 1's p2p port of the test with port seed 0 and node 1's RPC port, on both loopbacks, of the
test with seed 1, so each fails at once with bitcoind's own bind errors (holding RPC on one
loopback only makes the framework wait 40 minutes on the other program). Holds them until killed."""

import re
import socket
import sys
import time

log = sys.argv[1]
deadline = time.time() + 4 * 3600
base = None
while time.time() < deadline and base is None:
    try:
        text = open(log, encoding="utf8", errors="replace").read()
    except FileNotFoundError:
        text = ""
    m = re.search(r"lab: test ports from (\d+)", text)
    if m:
        base = int(m.group(1))
    else:
        time.sleep(0.02)
if base is None:
    sys.exit("no port base seen")

held = []


def take(family, addr, port):
    s = socket.socket(family, socket.SOCK_STREAM)
    s.bind((addr, port))
    s.listen()
    held.append(s)
    print(f"thief: holding {addr} port {port}", flush=True)


take(socket.AF_INET, "127.0.0.1", base + 1)
try:
    take(socket.AF_INET6, "::1", base + 5013)
    take(socket.AF_INET, "127.0.0.1", base + 5013)
except OSError as e:
    print(f"thief: no ::1 ({e}); taking seed 1's p2p port instead", flush=True)
    take(socket.AF_INET, "127.0.0.1", base + 13)
while time.time() < deadline:
    time.sleep(1)
