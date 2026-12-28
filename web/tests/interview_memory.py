"""Sample Chromium memory while any local benchmark runs (Linux, psutil).

CHROMIUM=/path/to/chromium python3 web/tests/interview_memory.py -- \
  python3 web/tests/interview_long.py movie.webm [speech-dir]

Only descendants of the launched benchmark are counted. PSS apportions shared
pages. Summing RSS counts them more than once. CLI peaks include startup. To
measure growth from an already-open tab, call chromium_mib() at the desired
checkpoints in the benchmark or start the sampler after opening the file.
"""
import argparse
import json
import subprocess
import time

import psutil


def chromium_mib(root=None):
    """Return (RSS, PSS) in MiB for Chromium descendants of root or this process."""
    root = root or psutil.Process()
    rss = pss = 0
    try:
        processes = root.children(recursive=True)
    except psutil.NoSuchProcess:
        return 0, 0
    for process in processes:
        try:
            if not process.name().lower().startswith(('chrome', 'chromium', 'headless_shell')):
                continue
            info = process.memory_full_info()
            rss += info.rss
            pss += info.pss
        except psutil.NoSuchProcess:
            continue  # A worker or renderer exited during measurement.
    return rss / 2**20, pss / 2**20


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--interval', type=float, default=0.2,
                        help='Seconds to wait between samples')
    parser.add_argument('command', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command
    if command and command[0] == '--':
        command = command[1:]
    if not command or not 0.01 <= args.interval <= 60:
        parser.error('Supply a benchmark command after -- and an interval from .01 to 60 s.')
    started = time.monotonic()
    samples = 0
    peak_rss = peak_pss = 0
    with subprocess.Popen(command) as process:
        root = psutil.Process(process.pid)
        while process.poll() is None:
            rss, pss = chromium_mib(root)
            if rss:
                peak_rss = max(peak_rss, rss)
                peak_pss = max(peak_pss, pss)
                samples += 1
            time.sleep(args.interval)
    report = {
        'chromium_samples': samples, 'sample_wait_s': args.interval,
        'elapsed_s': round(time.monotonic() - started, 3),
        'peak_rss_mib': round(peak_rss, 2) if samples else None,
        'peak_pss_mib': round(peak_pss, 2) if samples else None,
        'exit_code': process.returncode
    }
    print(json.dumps(report), flush=True)
    raise SystemExit(process.returncode or (0 if samples else 1))


if __name__ == '__main__':
    main()
