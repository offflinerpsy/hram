"""Compare the live two-node display to the underlying, numeric minute buckets."""
import json
import math
from pathlib import Path
import time
from urllib.request import urlopen


def vector(row, i):
    n, x, y = row[i:i + 3]
    assert n >= 30 and math.hypot(x, y) <= n + 1e-5
    return complex(x, y) / n


def check(local, remote, api):
    network = api['network']
    assert network['linked'] and network['reason'] == 'ready'
    assert local['site'] == 1 and remote['data']['site'] == 2
    assert network['clockBound'] == remote['errorMs'] <= 350
    phase = network['phase']
    end = phase['end']
    assert phase['period'] == 4 and end % 20000 == 0
    rows = []
    for node, name in [(local, 'mac'), (remote['data'], 'linux')]:
        assert node['started'] <= end - 60000 and node['at'] >= end
        assert node['at'] == network[name]['at']
        assert sum(node['weights']) == 7500
        assert sum(node['focus']) == node['money'] <= node['rate']
        rows.append(next(w for w in node['windows'] if w[0] == end))
    a, b = rows
    result = dict(end=end, clockMs=network['clockBound'])
    for name, i in [('aligned', 1), ('control', 4)]:
        x, y = vector(a, i), vector(b, i)
        # Independent representation using the Hermitian product.
        cross = (x * y.conjugate()).real
        strength = math.sqrt(max(0., abs(x)**2 + abs(y)**2 + 2 * cross)) / 2
        values = dict(mac=abs(x), linux=abs(y), cross=cross, strength=strength)
        assert phase[name]['events'] == a[i] + b[i]
        for key, value in values.items():
            assert abs(value - phase[name][key]) <= .000050001, (name, key)
        result[name] = dict(events=a[i]+b[i], macCount=a[i], linuxCount=b[i],
                            **{k: round(v, 6) for k, v in values.items()})
    return result


def live():
    state = Path(__file__).resolve().parents[1] / 'state'
    for _ in range(5):
        mac = json.loads((state / 'pulse.json').read_bytes())
        other = json.loads((state / 'remote.json').read_bytes())
        with urlopen('http://127.0.0.1:7788/api/swarm', timeout=3) as r:
            api = json.load(r)
        net = api['network']
        if (net['mac'].get('at') == mac['at'] and
                net['linux'].get('at') == other['data']['at'] and
                net.get('received') == other['at']):
            return check(mac, other, api)
        time.sleep(.15)  # A publisher crossed the read boundary.
    raise AssertionError('no matching live pair')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('requires Python assertions')
    print(json.dumps(live()))
