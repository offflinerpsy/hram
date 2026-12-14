import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const copy=(from,to)=>{
 const dest=path.join(root,to);
 if(fs.existsSync(dest))return;
 fs.mkdirSync(path.dirname(dest),{recursive:true});
 fs.copyFileSync(path.join(root,from),dest);
};
copy('examples/liturgy.json','electronic-church/liturgy.json');
copy('examples/personal-practices.json','electronic-church/personal-practices.json');
copy('examples/spells/demo.json','molba/data/spells/demo.json');
copy('examples/people.json','molba/data/people.json');
for(const dir of ['electronic-church/state','molba/state','hram-azure-p9/state','hram-azure-p9/logs','hram-azure-p9/player','hram-azure-p9/evening/state','hram-azure-p9/evening/logs'])fs.mkdirSync(path.join(root,dir),{recursive:true});
console.log('Hram examples ready. Existing personal configuration was preserved.');
