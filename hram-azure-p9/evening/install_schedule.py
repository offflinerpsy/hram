import os,sys,plistlib,pathlib,subprocess
from pathlib import Path
home=Path.home();directory=Path(__file__).resolve().parent
engine=Path(sys.executable)
if sys.platform!='darwin':raise SystemExit('Use the documented cron schedule on Linux.')
assert engine.is_file()
mode=sys.argv[1];assert mode in ('scheduled','probe','preview')
label='org.hram.example.evening'+('' if mode=='scheduled' else '.'+mode)
out=(home/'Library/LaunchAgents' if mode=='scheduled' else directory/'state')/(label+'.plist')
obj=dict(Label=label,WorkingDirectory=str(directory),ProgramArguments=[str(engine),'-u',str(directory/'send.py'),'--'+mode],StandardOutPath=str(directory/'logs'/(mode+'.log')),StandardErrorPath=str(directory/'logs'/(mode+'.err')),LowPriorityIO=True,ProcessType='Background',EnvironmentVariables=dict(PATH='/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',LANG='en_US.UTF-8',TZ='Europe/Minsk'),Umask=63)
if mode=='scheduled':obj['StartCalendarInterval']=[dict(Hour=0,Minute=j) for j in (0,3,10,20)]
else:obj['RunAtLoad']=True
if not out.exists():out.write_bytes(plistlib.dumps(obj))
assert obj==plistlib.loads(out.read_bytes())
subprocess.run(['plutil','-lint',str(out)],check=True)
ctx='gui/'+str(os.getuid())
if subprocess.run(['launchctl','print',ctx+'/'+label],capture_output=True).returncode!=0:subprocess.run(['launchctl','bootstrap',ctx,str(out)],check=True)
