// 対照（2026-11-27）：攻める側が駒で有利で、守る側のファラオにつながる 5 駒以上の固まりが今は当てられないが、10 ターンは続かなかった局面（要塞の局面と同じ対局から）
// node select_ctl.js <out.jsonl> <setup> <games.jsonl> [start] [end]
const fs=require('fs');
const R=require('path').join(__dirname,'..','..')+'/';
const K=require(R+'engine.js'); const {tOf,pOf,W,H}=K;
const mt=x=>`${x.from},${x.to},${x.rot==='flip'?'f':x.rot},${x.swap?1:0}`;
const MIN_SIZE=5, TURNS=10, FROM_PLY=20, MIN_ADV=1;
function cluster(g,p){let king=-1;for(let q=0;q<80;q++){const c=g.b[q];if(c&&pOf(c)===p&&tOf(c)===4)king=q;}if(king<0)return new Set();const seen=new Set([king]),st=[king];while(st.length){const q=st.pop(),r=(q/W)|0,c=q%W;for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){if(!dr&&!dc)continue;const rr=r+dr,cc=c+dc;if(rr<0||rr>=H||cc<0||cc>=W)continue;const x=rr*W+cc,cell=g.b[x];if(!cell||pOf(cell)!==p||seen.has(x))continue;seen.add(x);st.push(x);}}return seen;}
function narrow(g,p,cl){for(const m of g.moves()){g.make(m);const r=g.hist[g.hist.length-1];const pre=x=>(m.swap&&x===m.from)?m.to:(m.swap&&x===m.to)?m.from:x;const hit=r.cap>=0&&pOf(r.capCell)===p&&cl.has(pre(r.cap));g.unmake();if(hit)return false;}return true;}
function mat(g,p){let n=0;for(const c of g.b)if(c&&pOf(c)===p&&(tOf(c)===1||tOf(c)===3))n++;return n;}
const [outf,setup,gamesf,a,b]=process.argv.slice(2);
const L=fs.readFileSync(gamesf,'utf8').trim().split('\n').slice(+a||0,b?+b:undefined);
const out=[];
for(const l of L){const rec=JSON.parse(l);if(!rec.moves)continue;const mv=rec.moves.trim().split(/\s+/);
  const g=new K.Game(setup==='classic'?undefined:setup);const seq=[[],[]];
  for(let i=0;i<mv.length;i++){if(g.winner>=0)break;
    if(i>=FROM_PLY&&i<mv.length-1){const p=1-g.turn,cl=cluster(g,p);const f=cl.size>=MIN_SIZE&&narrow(g,p,cl);seq[p].push({i,f,size:cl.size,adv:mat(g,1-p)-mat(g,p)});}
    const m=g.moves().find(x=>mt(x)===mv[i]);if(!m)break;g.make(m);}
  for(const p of [0,1]){const s=seq[p];
    for(let k=0;k+TURNS<=s.length;k++){if(s[k].adv<MIN_ADV||!s[k].f)continue;let ok=false;for(let j=0;j<TURNS;j++)if(!s[k+j].f){ok=true;break;}
      if(ok){let run=0;while(k+run<s.length&&s[k+run].f)run++;out.push({src:gamesf.split('/').pop()+'#'+rec.i,setup,moves:mv.slice(0,s[k].i),def:p,size:s[k].size,adv:s[k].adv,ply:s[k].i,held:run});break;}}}
}
fs.writeFileSync(outf,out.map(x=>JSON.stringify(x)).join('\n')+(out.length?'\n':''));
console.error(setup,'games',L.length,'selected',out.length);
