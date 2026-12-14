import './setup.mjs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const server=fileURLToPath(new URL('../electronic-church/server.mjs',import.meta.url));
const child=spawn(process.execPath,[server],{
 stdio:'inherit',
 env:{...process.env,HRAM_OFFLINE:process.env.HRAM_OFFLINE??'1',CHURCH_HOST:process.env.CHURCH_HOST??'127.0.0.1'}
});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
child.on('exit',code=>process.exit(code??0));
