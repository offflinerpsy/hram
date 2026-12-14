.venv/bin/python -B - <<'PY'
import sys,os
sys.path.insert(0,'tools')
exec(open('tools/p7_verify.py').read())
s['ui']=raw['ui'].decode()
for k in ('memory','p4','swarm','state','p5','personal'):s[k]['snapshotAt']=min(stamps)
s['memory']['sync']=dict(mode='cloud',at=min(stamps),cloudAt=last)
en=dict(os.environ,NODE_PATH='/opt/homebrew/lib/node_modules')
c=subprocess.run(['node','tests/p7-cloudcheck.cjs','cloud','390'],env=en,input=json.dumps(s),capture_output=True,text=True,timeout=12)
(r/'cloudcheck.log').write_text(c.stdout+c.stderr)
print((c.stdout+c.stderr)[-590:])
sys.exit(c.returncode)
PY
