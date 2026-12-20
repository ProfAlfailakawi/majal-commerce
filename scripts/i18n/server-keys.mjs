import ts from 'typescript'; import fs from 'node:fs';
const AR=/[\u0600-\u06FF]/; const out=new Set();
for(const f of fs.readdirSync('server').filter(f=>f.endsWith('.ts')&&!f.includes('.test.')&&f!=='pdf-export.ts')){
  const src=fs.readFileSync('server/'+f,'utf8'); if(!AR.test(src)) continue;
  const sf=ts.createSourceFile(f,src,ts.ScriptTarget.Latest,true);
  const v=n=>{
    if((ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n))&&AR.test(n.text)) out.add(n.text);
    else if(ts.isTemplateExpression(n)){ let k=n.head.text; n.templateSpans.forEach((s,i)=>{k+=`{${i}}`+s.literal.text;}); if(AR.test(k)) out.add(k); }
    ts.forEachChild(n,v);};
  v(sf);
}
fs.writeFileSync(process.argv[2],JSON.stringify([...out].sort()));
console.log('server keys',out.size);
