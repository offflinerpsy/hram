from base import *
import plistlib
file,name=sys.argv[1:3]
here=pathlib.Path.cwd()
label='org.hram.example.p9.'+name
dest=here/'state'/(name+'.plist')
dest.write_bytes(plistlib.dumps(dict(Label=label,ProgramArguments=[sys.executable,'-u',str(here/file)]+sys.argv[3:],WorkingDirectory=str(here),StandardOutPath=str(here/'logs'/name),StandardErrorPath=str(here/'logs'/(name+'.err')),RunAtLoad=True,KeepAlive=False,Umask=63,ProcessType='Background')))
subprocess.run(['launchctl','bootstrap','gui/'+str(os.getuid()),str(dest)],check=True)
