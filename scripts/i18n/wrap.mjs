// One-off codemod: wraps user-visible Arabic literals in tr(). Run: node scripts/i18n/wrap.mjs <file...>
import ts from 'typescript'; import fs from 'node:fs'; import path from 'node:path';
const AR=/[\u0600-\u06FF]/;
const SKIP_ATTR=new Set(['className','id','key','name','type','role','htmlFor','style','href','to','value','data-testid','data-tab','data-tone','variant','tone','size','kind','target','rel','dir','lang','autoComplete','inputMode','pattern','accept','method','action','src','alt-id','icon','color']);
const SKIP_CALL=/^(?:\w+\.)?(includes|startsWith|endsWith|indexOf|lastIndexOf|match|test|replace|replaceAll|split|localeCompare|normalize|querySelector|querySelectorAll|getItem|setItem|removeItem|getAttribute|setAttribute|addEventListener|createElement|log|warn|debug|require|fetch|apiFetch|has|get|set|add|delete|push_key|toLocaleDateString|toLocaleString|toLocaleTimeString|Intl)$/;
const q=s=>"'"+s.replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\r?\n/g,'\\n')+"'";
function relImport(file){ let r=path.relative(path.dirname(file),'src/i18n').replace(/\\/g,'/'); if(!r.startsWith('.')) r='./'+r; return r; }
let changedFiles=0, total=0;
for(const file of process.argv.slice(2)){
  if(/\.test\./.test(file)||file.includes('/i18n/')||file.endsWith('/data/catalog.ts')) continue;
  let src=fs.readFileSync(file,'utf8'); if(!AR.test(src)) continue;
  const sf=ts.createSourceFile(file,src,ts.ScriptTarget.Latest,true,file.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  const edits=[]; // {start,end,text}
  const inTypeCtx=n=>{ for(let p=n.parent;p;p=p.parent){ if(ts.isTypeNode(p)||ts.isTypeAliasDeclaration(p)||ts.isInterfaceDeclaration(p)) return true; } return false; };
  const callName=c=>{ const e=c.expression; if(ts.isIdentifier(e)) return e.text; if(ts.isPropertyAccessExpression(e)) return e.name.text; return ''; };
  const skipLiteral=n=>{
    const p=n.parent;
    if(inTypeCtx(n)) return true;
    if(ts.isImportDeclaration(p)||ts.isExportDeclaration(p)||ts.isCaseClause(p)||ts.isEnumMember(p)||ts.isComputedPropertyName(p)||ts.isLiteralTypeNode(p)) return true;
    if(ts.isPropertyAssignment(p)&&p.name===n) return true;
    if(ts.isElementAccessExpression(p)&&p.argumentExpression===n) return true;
    if(ts.isBinaryExpression(p)&&['===','!==','==','!='].includes(p.operatorToken.getText())) return true;
    if(ts.isCallExpression(p)&&p.arguments.includes(n)){ const nm=callName(p); if(nm==='tr'||nm==='trServer'||SKIP_CALL.test(nm)) return true; }
    if(ts.isNewExpression(p)&&p.expression.getText()==='RegExp') return true;
    if(ts.isTaggedTemplateExpression(p)) return true;
    if(ts.isJsxAttribute(p)&&SKIP_ATTR.has(p.name.getText())) return true;
    if(ts.isShorthandPropertyAssignment(p)) return true;
    if(ts.isAsExpression(p)&&p.type.getText()==='const'&&false) return true;
    return false;
  };
  const covered=[]; const overlaps=(s,e)=>covered.some(([a,b])=>s<b&&e>a);
  const add=(s,e,t)=>{ if(overlaps(s,e)) return false; covered.push([s,e]); edits.push({start:s,end:e,text:t}); return true; };
  const visit=n=>{
    if(ts.isJsxText(n)&&AR.test(n.text)&&!/&\w+;|&#/.test(n.text)){
      const raw=n.getText(sf); const lead=raw.match(/^\s*/)[0], trail=raw.match(/\s*$/)[0];
      const core=raw.trim().replace(/\s*\r?\n\s*/g,' ');
      if(core&&!core.includes('{')&&!core.includes('}')) { const e={s:n.getStart(sf,true)}; add(n.pos,n.end,`${lead}{tr(${q(core)})}${trail}`.replace(/^\s*\r?\n\s*/,m=>m)); }
      return;
    }
    if((ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n))&&AR.test(n.text)&&!skipLiteral(n)){
      const inAttr=ts.isJsxAttribute(n.parent);
      const call=`tr(${q(n.text)})`;
      if(add(n.getStart(sf),n.end,inAttr?`{${call}}`:call)) total++;
      return;
    }
    if(ts.isTemplateExpression(n)){
      const parts=[n.head.text,...n.templateSpans.map(s=>s.literal.text)];
      if(parts.some(p=>AR.test(p))&&!inTypeCtx(n)&&!(ts.isTaggedTemplateExpression(n.parent))&&!(ts.isCallExpression(n.parent)&&SKIP_CALL.test(callName(n.parent)))&&!(ts.isCallExpression(n.parent)&&['tr','trServer'].includes(callName(n.parent)))){
        let key=n.head.text; const args=[];
        n.templateSpans.forEach((s,i)=>{ key+=`{${i}}`+s.literal.text; args.push(s.expression.getText(sf)); });
        const inAttr=ts.isJsxAttribute(n.parent);
        const call=`tr(${q(key)}${args.map(a=>', '+a).join('')})`;
        if(add(n.getStart(sf),n.end,inAttr?`{${call}}`:call)) total++;
        return; // inner pass handles nested literals on the next iteration
      }
    }
    ts.forEachChild(n,visit);
  };
  visit(sf);
  // template parts: a JSX attr whose initializer is a JsxExpression holding a template is not a bare literal, fine.
  if(!edits.length) continue;
  edits.sort((a,b)=>b.start-a.start);
  for(const e of edits) src=src.slice(0,e.start)+e.text+src.slice(e.end);
  if(!/from ['"][^'"]*\/i18n['"]/.test(src)){
    const imp=`import { tr } from '${relImport(file)}';\n`;
    // after the last top-level import
    const sf2=ts.createSourceFile(file,src,ts.ScriptTarget.Latest,true,file.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
    let last=0; sf2.statements.forEach(s=>{ if(ts.isImportDeclaration(s)) last=s.end; });
    src=last?src.slice(0,last)+'\n'+imp.trimEnd()+src.slice(last):imp+src;
  }
  fs.writeFileSync(file,src); changedFiles++;
}
console.log('files changed',changedFiles,'literals',total);
