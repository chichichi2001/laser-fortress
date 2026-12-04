const fs=require('fs');
const R=require('path').join(__dirname,'..','..')+'/';
const K=require(R+'engine.js'); const {tOf,pOf,W,H}=K;
const mt=x=>`${x.from},${x.to},${x.rot==='flip'?'f':x.rot},${x.swap?1:0}`;
const MIN_SIZE=5, TURNS=10, FROM_PLY=20, MIN_ADV=1;
function cluster(g,p){let king=-1;for(let q=0;q<80;q++){const c=g.b[q];if(c&&pOf(c)===p&&tOf(c)===4)king=q;}if(king<0)return new Set();const seen=new Set([king]),st=[king];while(st.length){const q=st.pop(),r=(q/W)|0,c=q%W;for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){if(!dr&&!dc)continue;const rr=r+dr,cc=c+dc;if(rr<0||rr>=H||cc<0||cc>=W)continue;const x=rr*W+cc,cell=g.b[x];if(!cell||pOf(cell)!==p||seen.has(x))continue;seen.add(x);st.push(x);}}return seen;}
function narrow(g,p,cl){for(const m of g.moves()){g.make(m);const r=g.hist[g.hist.length-1];const pre=x=>(m.swap&&x===m.from)?m.to:(m.swap&&x===m.to)?m.from:x;const hit=r.cap>=0&&pOf(r.capCell)===p&&cl.has(pre(r.cap));g.unmake();if(hit)return false;}return true;}
function mat(g,p){let n=0;for(const c of g.b)if(c&&pOf(c)===p&&(tOf(c)===1||tOf(c)===3))n++;return n;}

// Fable（Max）の 3 回目の査読の W1・W4 を自分で確かめる（2026-12-02、査読のあとに足した確かめ。select_adv.js の cluster・narrow・mat を使う）。
// node check_w1w4.js w1 <positions.jsonl> <runs...>
//   1 行に 1 局：hit＝攻める側の光が、その手の直前に守る側のファラオにつながっていた駒を初めて取った手（cont の 0 始まりの番号、80 手以内、なければ −1）。
//   bk＝はじめの固まりが崩れた手（buhen_play.js の brokenAt、1 始まり）について、by（att／def）と inG（取られた駒がその手の直前にファラオにつながっていたか）。
// node check_w1w4.js w4 <out.jsonl> <games.jsonl>
//   w12_fort_scan.js と同じ形で、ファラオにつながる 5 駒以上の固まりが（当てられるかを問わず）20 手目から 10 ターン続いたか。出力は xplay_table.py にそのまま渡せる。
const mode=process.argv[2];
const toks=c=>Array.isArray(c)?c:String(c).trim().split(/\s+/).filter(x=>x);
if(mode==='w1'){
  const pos={};for(const l of fs.readFileSync(process.argv[3],'utf8').trim().split('\n')){const p=JSON.parse(l);pos[p.pi]=p;}
  const out=[];
  for(const f of process.argv.slice(4))for(const l of fs.readFileSync(f,'utf8').trim().split('\n')){const r=JSON.parse(l);const p=pos[r.pi];if(!p)continue;
    const g=new K.Game(p.setup==='classic'?undefined:p.setup);for(const t of p.moves){const m=g.moves().find(x=>mt(x)===t);g.make(m);}
    const d=p.def;let hit=-1,bk=null;const cont=toks(r.cont);
    for(let i=0;i<cont.length&&i<80;i++){if(g.winner>=0)break;const m=g.moves().find(x=>mt(x)===cont[i]);if(!m){console.error('bad',f,r.pi,i);break;}
      const att=g.turn!==d;const cl=att?cluster(g,d):null;g.make(m);
      if(i===r.brokenAt-1&&r.broken){const h=g.hist[g.hist.length-1];if(!(h.cap>=0&&pOf(h.capCell)===d))console.error('brokenAt mismatch',f,r.pi,i);const pre=x=>(m.swap&&x===m.from)?m.to:(m.swap&&x===m.to)?m.from:x;bk={by:r.brokenBy,inG:!!(cl&&h.cap>=0&&cl.has(pre(h.cap)))};}
      if(att){const h=g.hist[g.hist.length-1];const pre=x=>(m.swap&&x===m.from)?m.to:(m.swap&&x===m.to)?m.from:x;if(hit<0&&h.cap>=0&&pOf(h.capCell)===d&&cl.has(pre(h.cap)))hit=i;}}
    out.push({f:f.split('/').pop(),pi:r.pi,att:r.att,hit,broken:r.broken,bk});}
  process.stdout.write(out.map(x=>JSON.stringify(x)).join('\n')+'\n');
}else{
  const [outf,gamesf]=process.argv.slice(3);const out=[];
  for(const l of fs.readFileSync(gamesf,'utf8').trim().split('\n')){const rec=JSON.parse(l);const mv=rec.moves.trim().split(/\s+/);
    const g=new K.Game(rec.setup==='classic'?undefined:rec.setup);const seq=[[],[]];
    for(let i=0;i<mv.length;i++){if(g.winner>=0)break;if(i>=FROM_PLY&&i<mv.length-1){const p=1-g.turn;seq[p].push(cluster(g,p).size>=MIN_SIZE);}
      const m=g.moves().find(x=>mt(x)===mv[i]);if(!m)break;g.make(m);}
    const o={writer:rec.writer,setup:rec.setup,idx:rec.idx,sides:[]};
    for(const p of [0,1]){let c=0,ok=false;for(const v of seq[p]){c=v?c+1:0;if(c>=TURNS){ok=true;break;}}o.sides.push({first10:ok});}
    out.push(o);}
  fs.writeFileSync(outf,out.map(x=>JSON.stringify(x)).join('\n')+'\n');
}
