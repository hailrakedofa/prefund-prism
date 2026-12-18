import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const path = (f) => new URL('../'+f, import.meta.url);
const read = (name) => readFile(path(name),'utf8');
const parts=await Promise.all(['src/shell.html','src/style.css','src/core.js','src/app.js'].map(read));
const s=parts[2].trimEnd()+'\n'+parts[3].trimEnd();
const tag = 'sha256-'+createHash('sha256').update(s).digest('base64');
const replacements={'@@CSS@@':parts[1].trimEnd(),'@@SCRIPT_HASH@@':tag,'@@SCRIPT@@':s};
const html=parts[0].replace(/@@(?:CSS|SCRIPT_HASH|SCRIPT)@@/g, k=>replacements[k]);
await writeFile(path('Prefund-Prism.html'),html);
const C=require('../src/core.js');
const f=C.demoRPC();
for(const [name,data] of Object.entries(f)) {
  await writeFile(path('fixtures/demo-'+name+'.json'),JSON.stringify({jsonrpc:'2.0',id:1,result:data},null,2)+'\n');
}

