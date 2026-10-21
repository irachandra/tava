import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
for(const file of readdirSync('public').filter(file=>/\.(js|mjs)$/.test(file))){
 const result=spawnSync(process.execPath,['--check','public/'+file],{stdio:'inherit'});
 if(result.status!==0)process.exit(result.status??1);
}
for(const args of [['scripts/audit-project.mjs'],['node_modules/typescript/bin/tsc','--noEmit']]){
 const result=spawnSync(process.execPath,args,{stdio:'inherit'});
 if(result.status!==0)process.exit(result.status??1);
}
process.stdout.write('Application syntax and TypeScript checks passed.\n');
