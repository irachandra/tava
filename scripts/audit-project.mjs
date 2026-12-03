import {existsSync,readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {ESLint} from 'eslint';

// Framework conventions and externally invoked Sites tooling are real entry
// points, even though no application module imports them.
const roots=[
 'app/layout.tsx','app/page.tsx','app/api/tidy/[[...path]]/route.ts',
 'worker/index.ts','vite.config.ts','drizzle.config.ts','eslint.config.mjs',
 'cloudflare-env.d.ts','db/schema.ts','public/app.js','public/sw.js',
 'scripts/install-ci.sh','scripts/build-verified.sh','scripts/sites-env.sh',
 'scripts/install-pnpm.sh','scripts/pnpm-install.mjs',
];
const pkg=JSON.parse(readFileSync('package.json','utf8'));
for(const command of Object.values(pkg.scripts))for(const match of command.matchAll(/\b(scripts\/[\w./-]+\.(?:mjs|sh))\b/g))roots.push(match[1]);
for(const file of readdirSync('tests').filter(f=>f.endsWith('.mjs')))roots.push('tests/'+file);
const skip=new Set(['chef-app','node_modules','dist','.git','.vinext','.wrangler','.sites-runtime','.next','drizzle','next-env.d.ts']);
const files=[];
function walk(dir){for(const item of readdirSync(dir,{withFileTypes:true})){if(skip.has(item.name))continue;const file=path.posix.join(dir,item.name);if(item.isDirectory())walk(file);else if(/\.(?:mjs|js|mts|ts|tsx|sh)$/.test(file))files.push(file.replace(/^\.\//,''));}}
walk('.');
const graph=new Map(),exports=new Map(),consumed=new Map(),packages=new Set(),issues=[];
const consume=(file,name)=>{if(!consumed.has(file))consumed.set(file,new Set());consumed.get(file).add(name);};
function resolve(file,specifier){
 const base=path.posix.normalize(path.posix.join(path.posix.dirname(file),specifier.replace(/^\//,'')));
 return [base,base+'.ts',base+'.tsx',base+'.mjs',base+'.js',base.replace(/\.mjs$/,'.mts')].find(p=>files.includes(p)||(p.endsWith('.json')&&existsSync(p)));
}
for(const file of files){
 graph.set(file,[]);exports.set(file,[]);if(file.endsWith('.sh'))continue;
 const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
 function reference(specifier,node){
  if(specifier.startsWith('.')||specifier.startsWith('/')){
   const target=specifier.startsWith('/')&&file.startsWith('public/')?resolve(file,'./'+specifier.slice(1)):resolve(file,specifier);
   if(target){graph.get(file).push(target);
    if(ts.isImportDeclaration(node)){
     if(node.importClause?.name)consume(target,'default');
     const bindings=node.importClause?.namedBindings;
     if(bindings&&ts.isNamedImports(bindings))for(const element of bindings.elements)consume(target,(element.propertyName||element.name).text);
     else if(bindings)consume(target,'*');
    }else consume(target,'*');
   }else if(!specifier.includes('node_modules'))issues.push(`Missing import: ${file} → ${specifier}`);
  }else if(!specifier.startsWith('node:')&&!specifier.startsWith('cloudflare:'))packages.add(specifier.startsWith('@')?specifier.split('/').slice(0,2).join('/'):specifier.split('/')[0]);
 }
 function visit(node){
  if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier))reference(node.moduleSpecifier.text,node);
  if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments[0]&&ts.isStringLiteral(node.arguments[0]))reference(node.arguments[0].text,node);
  if(ts.canHaveModifiers(node)&&ts.getModifiers(node)?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)){
   if(ts.isFunctionDeclaration(node)&&node.name)exports.get(file).push(node.name.text);
   if(ts.isVariableStatement(node))for(const d of node.declarationList.declarations)if(ts.isIdentifier(d.name))exports.get(file).push(d.name.text);
  }
  ts.forEachChild(node,visit);
 }
 visit(source);
}
const reached=new Set();function reach(file){if(reached.has(file))return;reached.add(file);for(const dependency of graph.get(file)||[])reach(dependency);}
roots.forEach(reach);
for(const file of files)if(!reached.has(file))issues.push('Unreachable source file: '+file);
for(const [file,names] of exports){
 if(!/^(public\/|lib\/tidy\/|lib\/catalog|app\/chatgpt-auth)/.test(file))continue;
 const used=consumed.get(file)||new Set();
 for(const name of names)if(!used.has(name)&&!used.has('*'))issues.push(`Unneeded export: ${file} → ${name} (make local if used internally)`);
}
// These packages are required framework peers or configured TypeScript types.
const frameworkPackages=new Set(['react','react-dom','react-server-dom-webpack','@vitejs/plugin-react','@vitejs/plugin-rsc','@cloudflare/workers-types','@types/node','@types/react','@types/react-dom','wrangler']);
for(const name of Object.keys({...pkg.dependencies,...pkg.devDependencies}))if(!packages.has(name)&&!frameworkPackages.has(name))issues.push('Unused direct dependency: '+name);
const publicFiles=readdirSync('public');
const sourceText=publicFiles.filter(f=>/\.(mjs|js|html|webmanifest)$/.test(f)).map(f=>readFileSync('public/'+f,'utf8')).join('\n');
for(const file of publicFiles.filter(f=>!f.endsWith('.mjs')&&!f.endsWith('.js'))){if(!sourceText.includes(file))issues.push('Unreferenced public asset: public/'+file);}
for(const file of ['public/index.html','public/manifest.webmanifest','app/layout.tsx']){
 const text=readFileSync(file,'utf8');
 for(const match of text.matchAll(/["']\/(?!api\/|signin|signout)([^"'?#]+\.(?:svg|png|css|js|webmanifest))["']/g))if(!existsSync('public/'+match[1]))issues.push(`Missing asset: ${file} → /${match[1]}`);
}
const lint=new ESLint();const results=await lint.lintFiles(['public','scripts/check-app.mjs','scripts/audit-project.mjs']);
const formatter=await lint.loadFormatter('stylish');const report=formatter.format(results);if(report)process.stdout.write(report);
for(const issue of issues)process.stderr.write(issue+'\n');
if(issues.length||results.some(r=>r.errorCount||r.warningCount))process.exitCode=1;
else process.stdout.write(`Dead-code audit passed: ${files.length} source/tooling files reachable; no unused application exports, imports, direct dependencies, or unreferenced public assets found.\n`);
