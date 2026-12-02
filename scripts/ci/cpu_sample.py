# 임시 진단(#421): 1초마다 /proc을 훑어 프로세스 종류별 CPU 초를 모은다. 끝나면(SIGTERM) 표를 찍는다.
import os, signal, sys, time, collections

tick = os.sysconf("SC_CLK_TCK")
last = {}
tot = collections.Counter()
cnt = collections.Counter()
stop = False

def kind(pid, comm):
    try:
        cmd = open(f"/proc/{pid}/cmdline", "rb").read().replace(b"\0", b" ").decode(errors="ignore")
    except OSError:
        return comm
    if "chrom" in comm or "headless_shell" in cmd or "chrome" in cmd:
        for t in ("renderer", "gpu-process", "utility", "zygote"):
            if f"--type={t}" in cmd:
                return "chromium-" + t
        return "chromium-browser"
    if "uvicorn" in cmd or "manage.py" in cmd or comm.startswith("python"):
        return "python"
    if "vite" in cmd:
        return "node-vite"
    if "playwright" in cmd and "test" in cmd:
        return "node-playwright-" + ("worker" if "worker" in cmd or "--workerIndex" in cmd else "runner")
    if comm.startswith("node"):
        return "node-other"
    if comm.startswith("postgres") or comm.startswith("redis"):
        return comm
    return comm

def handler(*_):
    global stop
    stop = True

signal.signal(signal.SIGTERM, handler)
signal.signal(signal.SIGINT, handler)
while not stop:
    for pid in [p for p in os.listdir("/proc") if p.isdigit()]:
        try:
            s = open(f"/proc/{pid}/stat").read()
            comm = s[s.index("(") + 1 : s.rindex(")")]
            f = s[s.rindex(")") + 2 :].split()
            t = int(f[11]) + int(f[12])
        except (OSError, ValueError):
            continue
        prev = last.get(pid)
        last[pid] = t
        if prev is None:
            k = kind(pid, comm)
            cnt[k] += 1
            tot[k] += t / tick
            continue
        if t > prev:
            tot[kind(pid, comm)] += (t - prev) / tick
    time.sleep(1)
print("CPU 초(1초 표본, 종류별):", flush=True)
for k, v in tot.most_common(14):
    print(f"{v:8.1f}s  {cnt[k]:5d} procs  {k}", flush=True)
print(f"합 {sum(tot.values()):.1f}s", flush=True)
