R=state/releases/p7-20261213
export NODE_PATH=/opt/homebrew/lib/node_modules
python3 - <<'PY'
from concurrent.futures import ThreadPoolExecutor
import subprocess,os
from pathlib import Path
r=Path("state/releases/p7-20261213")
def view(w):
 p=r/f"accept-qa-{w}.log"
 with p.open('w') as log:
  res=subprocess.run(['node','tests/p7-accept.cjs','qa',str(w)],stdout=log,stderr=log,timeout=28)
 print(w,res.returncode,' '.join(x for x in p.read_text().splitlines() if 'miss ' in x or 'houses' in x or 'PASS' in x)[:165],flush=True)
with ThreadPoolExecutor(3) as ex: list(ex.map(view,[430,390,360,320,760,761,768,1024,1440]))
print('finished')
PY
