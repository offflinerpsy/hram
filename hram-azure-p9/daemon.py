import os,plistlib,subprocess,pathlib
from base import *
here=pathlib.Path.cwd()
label='org.hram.example.p9.bridge'
dst=pathlib.Path.home()/'Library/LaunchAgents'/(label+'.plist')
a=dict(Label=label,ProgramArguments=[sys.executable,'-u',str(here/'bridge.py')],WorkingDirectory=str(here),StandardOutPath=str(here/'logs/bridge'),StandardErrorPath=str(here/'logs/bridge.err'),RunAtLoad=True,StartCalendarInterval=[{'Minute':m} for m in [8,22,38,52]],ProcessType='Background',LowPriorityIO=True,Umask=63)
if not dst.exists():dst.write_bytes(plistlib.dumps(a))
assert plistlib.loads(dst.read_bytes())==a
subprocess.run(['plutil','-lint',str(dst)],check=True)
s='gui/'+str(os.getuid())
if subprocess.run(['launchctl','print',s+'/'+label],capture_output=True).returncode!=0:subprocess.run(['launchctl','bootstrap',s,str(dst)],check=True)
print('enabled')
