import ts from 'typescript'; import fs from 'node:fs'; import { execSync } from 'node:child_process';
const AR=/[\u0600-\u06FF]/;
const files=execSync("git diff --name-only origin/main -- src | grep -E '\\.tsx$'",{encoding:'utf8'}).split('\n').filter(Boolean);
let fixed=0;
for(const f of files){
  let orig; try{ orig=execSync(`git show origin/main:${f}`,{encoding:'utf8',maxBuffer:1e8}); }catch{continue;}
  const so=ts.createSourceFile(f,orig,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const q=new Map();
  const vo=n=>{ if(ts.isJsxText(n)&&AR.test(n.text)&&!/&\w+;|&#/.test(n.text)){ const t=n.text; const lead=t.match(/^\s*/)[0], trail=t.match(/\s*$/)[0]; const core=t.trim().replace(/\s*\r?\n\s*/g,' '); if(core&&!core.includes('{')&&!core.includes('}')){ const a=q.get(core)??[]; a.push([lead&&!lead.includes('\n'),trail&&!trail.includes('\n')]); q.set(core,a);} } ts.forEachChild(n,vo); };
  vo(so);
  let src=fs.readFileSync(f,'utf8');
  const sn=ts.createSourceFile(f,src,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const ins=[];
  const vn=n=>{
    if(ts.isJsxExpression(n)&&n.expression&&ts.isCallExpression(n.expression)&&ts.isIdentifier(n.expression.expression)&&n.expression.expression.text==='tr'&&ts.isJsxElement(n.parent)||ts.isJsxExpression(n)&&n.expression&&ts.isCallExpression(n.expression)&&n.expression.expression.getText()==='tr'&&ts.isJsxFragment(n.parent)){
      const a=n.expression.arguments[0]; if(a&&ts.isStringLiteral(a)){ const list=q.get(a.text); if(list&&list.length){ const [l,t]=list.shift(); const s=n.getStart(sn), e=n.end;
        if(l&&!/\s/.test(src[s-1]??'x')) ins.push(s);
        if(t&&!/\s/.test(src[e]??'x')) ins.push(e); } }
    }
    ts.forEachChild(n,vn); };
  vn(sn);
  if(!ins.length) continue;
  ins.sort((a,b)=>b-a); for(const i of ins){ src=src.slice(0,i)+' '+src.slice(i); fixed++; }
  fs.writeFileSync(f,src);
}
console.log('spaces restored',fixed);
