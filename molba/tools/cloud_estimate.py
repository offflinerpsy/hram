"""Offline sizing for a minute of anonymous numerical scheduling. No network."""
import json
import statistics
import sys


def estimate(voices, cpu_ms, days=31):
    """List rates after included volume. Counts are deliberately conservative."""
    if type(voices) is not int or not 0 < voices <= 1_000_000 or not 0 < cpu_ms <= 30000:
        raise ValueError("outside the modelled range")
    if type(days) is not int or not 1 <= days <= 31:
        raise ValueError("invalid billing period")
    ticks = days * 1440
    # One D1 checkpoint UPDATE by primary key, one worker read, one matched
    # row and up to two direct reads from devices. No per-agent requests.
    usd = dict(requests=ticks * .30 / 1e6, cpu=ticks * cpu_ms * .02 / 1e6,
               reads=ticks * 4 * .001 / 1e6, writes=ticks / 1e6, storage=.001 * .75)
    return dict(voices=voices, decisions_min=voices * 33 // 10, ticks=ticks,
                cpu_ms=cpu_ms, days=days, cost=round(sum(usd.values()), 6), components=usd)


def report(lines):
    budgets = {1000: 25, 10000: 50, 100000: 100, 1000000: 250}
    result = []
    for line in lines:
        data = json.loads(line)
        n = data["voices"]
        samples = data["samples"]
        if len(samples) < 5 or any(item["n"] != n * 33 // 10 for item in samples):
            raise ValueError("incorrect sample size or simulation rate")
        cpu = [item["ms"] for item in samples]
        result.append(dict(estimate(n, budgets[n]), median=statistics.median(cpu),
                           peak=max(cpu), runtime=data['v8']))
    if sorted(item['voices'] for item in result) != sorted(budgets):
        raise ValueError("incomplete run")
    return result


if __name__ == '__main__':
    print(json.dumps(report(sys.stdin), indent=2))
