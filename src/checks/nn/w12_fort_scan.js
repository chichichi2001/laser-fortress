// 対局の棋譜で、それぞれの側について「要塞（ファラオにつながる 5 駒以上の固まりで、相手のどの 1 手でも取られない、直した判定）」が
// 20 手目以降に攻める側の手番で何回続いたかを数える（2026-11-29 に W12 の自己対局のために書き、2026-12-02 の役割で分ける対局にも使った）。
// 判定は select_adv.js（cluster・narrow・mat）と同じ。node w12_fort_scan.js <out.jsonl> <games.jsonl（writer・setup・idx・moves・plies・winner）>
const fs=require('fs');
const R=require('path').join(__dirname,'..','..')+'/';
const K=require(R+'engine.js'); const {tOf,pOf,W,H}=K;
const mt=x=>`${x.from},${x.to},${x.rot==='flip'?'f':x.rot},${x.swap?1:0}`;
const MIN_SIZE=5, TURNS=10, FROM_PLY=20, MIN_ADV=1;
function cluster(g,p){let king=-1;for(let q=0;q<80;q++){const c=g.b[q];if(c&&pOf(c)===p&&tOf(c)===4)king=q;}if(king<0)return new Set();const seen=new Set([king]),st=[king];while(st.length){const q=st.pop(),r=(q/W)|0,c=q%W;for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){if(!dr&&!dc)continue;const rr=r+dr,cc=c+dc;if(rr<0||rr>=H||cc<0||cc>=W)continue;const x=rr*W+cc,cell=g.b[x];if(!cell||pOf(cell)!==p||seen.has(x))continue;seen.add(x);st.push(x);}}return seen;}
function narrow(g,p,cl){for(const m of g.moves()){g.make(m);const r=g.hist[g.hist.length-1];const pre=x=>(m.swap&&x===m.from)?m.to:(m.swap&&x===m.to)?m.from:x;const hit=r.cap>=0&&pOf(r.capCell)===p&&cl.has(pre(r.cap));g.unmake();if(hit)return false;}return true;}
function mat(g,p){let n=0;for(const c of g.b)if(c&&pOf(c)===p&&(tOf(c)===1||tOf(c)===3))n++;return n;}

const [outf,gamesf]=process.argv.slice(2);
const L=fs.readFileSync(gamesf,'utf8').trim().split('\n');
const out=[];
for(const l of L){const rec=JSON.parse(l);const mv=rec.moves.trim().split(/\s+/);const setup=rec.setup;
  const g=new K.Game(setup==='classic'?undefined:setup);const seq=[[],[]];
  for(let i=0;i<mv.length;i++){if(g.winner>=0)break;
    if(i>=FROM_PLY&&i<mv.length-1){const p=1-g.turn,cl=cluster(g,p);const f=cl.size>=MIN_SIZE&&narrow(g,p,cl);seq[p].push({i,f,adv:mat(g,1-p)-mat(g,p)});}
    const m=g.moves().find(x=>mt(x)===mv[i]);if(!m){console.error('bad move',rec.writer,rec.setup,rec.idx,i);break;}g.make(m);}
  const o={writer:rec.writer,setup,idx:rec.idx,plies:rec.plies,winner:rec.winner,depth:rec.depth,sides:[]};
  for(const p of [0,1]){const s=seq[p];let best=0,bestAdv=null,cur=0,first10=null;
    for(let k=0;k<s.length;k++){if(s[k].f){cur++; if(cur>best){best=cur;bestAdv=s[k-cur+1].adv;} if(cur===TURNS&&first10===null)first10={ply:s[k-cur+1].i,adv:s[k-cur+1].adv};}else cur=0;}
    o.sides.push({longest:best,advAtLongest:bestAdv,first10});}
  out.push(o);}
fs.writeFileSync(outf,out.map(x=>JSON.stringify(x)).join('\n')+'\n');
