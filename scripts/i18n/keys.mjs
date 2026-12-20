import ts from 'typescript'; import fs from 'node:fs'; import path from 'node:path';
const AR=/[\u0600-\u06FF]/; const files=[]; 
const walk=d=>{for(const f of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,f.name); if(f.isDirectory()) walk(p); else if(/\.tsx?$/.test(f.name)&&!/\.test\./.test(f.name)) files.push(p);}};
for(const d of process.argv.slice(3)) walk(d);
const keys=new Set(), left={};
for(const f of files){ const src=fs.readFileSync(f,'utf8'); if(!AR.test(src)) continue;
  const sf=ts.createSourceFile(f,src,ts.ScriptTarget.Latest,true,f.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  const v=n=>{
    if(ts.isCallExpression(n)&&ts.isIdentifier(n.expression)&&(n.expression.text==='tr')&&n.arguments[0]&&(ts.isStringLiteral(n.arguments[0])||ts.isNoSubstitutionTemplateLiteral(n.arguments[0]))){ keys.add(n.arguments[0].text); n.arguments.slice(1).forEach(v); return; }
    if(ts.isJsxText(n)&&AR.test(n.text)){(left[f]??=[]).push(n.text.trim().slice(0,50));}
    else if((ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n))&&AR.test(n.text)){(left[f]??=[]).push(n.text.slice(0,50));}
    else if(ts.isTemplateExpression(n)&&[n.head.text,...n.templateSpans.map(s=>s.literal.text)].some(p=>AR.test(p))){(left[f]??=[]).push('`'+n.head.text.slice(0,40));}
    ts.forEachChild(n,v);};
  v(sf);}
fs.writeFileSync(process.argv[2],JSON.stringify([...keys].sort(),null,0));
console.log('keys',keys.size);
let n=0; for(const [f,a] of Object.entries(left)){n+=a.length;} console.log('unwrapped',n,'in',Object.keys(left).length,'files');
if(process.env.SHOW) for(const [f,a] of Object.entries(left)) console.log(f,a.length, a.slice(0,3).join(' | '));
