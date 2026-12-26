import './setup.mjs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const env={...process.env,HRAM_OFFLINE:'1'};
function run(bin,args,cwd=root){
 const r=spawnSync(bin,args,{cwd,env,stdio:'inherit'});
 if(r.status!==0)process.exit(r.status??1);
}
run(process.execPath,['--test',
 'molba/tests/individual-rhythm.test.mjs',
 'molba/tests/gratitude.test.mjs','molba/tests/city.test.mjs','molba/tests/pulse.test.mjs',
 'molba/tests/learning.test.mjs','molba/tests/audit.test.mjs',
 'molba/tests/p4-api.test.mjs','molba/tests/personal-api.test.mjs',
 'molba/tests/worker6.test.mjs','molba/deploy/cloudflare/personal/test.mjs',
 'dungeon/shift/studio/city-door.test.mjs',
 'molba/deploy/cloudflare/p4/test.mjs',
 'molba/deploy/cloudflare/p5/editor.test.mjs',
 'molba/deploy/cloudflare/p5/scholar.test.mjs',
 'molba/deploy/cloudflare/p8/editor.test.mjs',
 'dungeon/shift/studio/temple-origin.test.mjs',
 'dungeon/shift/studio/project-round.test.mjs',
 'dungeon/shift/studio/azure-window.test.mjs']);
env.HRAM_TEST_FOCUS='1';
run(process.execPath,['--test','molba/tests/worker6.test.mjs']);
delete env.HRAM_TEST_FOCUS;
run(env.PYTHON||'python3',['-m','unittest','discover','-s','tests','-p','test_personal.py','-k','Schema'],path.join(root,'molba'));
for(const name of ['test_feedback.py','test_growth.py','test_engine_scale.py','test_audit*.py','test_gratitude.py','test_observation.py']){
 run(env.PYTHON||'python3',['-m','unittest','discover','-s','molba/tests','-p',name]);
}
run(env.PYTHON||'python3',['test_local.py'],path.join(root,'hram-azure-p9/evening'));
run(process.execPath,['scripts/build-gratitude.mjs','--check']);
run(process.execPath,['scripts/smoke.mjs']);
run(process.execPath,['dungeon/shift/build.mjs','--check']);
run(process.execPath,['dungeon/shift/playtest.cjs']);
run(process.execPath,['dungeon/shift/studio-qa.cjs']);
run(env.PYTHON||'python3',['dungeon/shift/studio/city_preflight.py']);
