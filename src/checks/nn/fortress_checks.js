// Checks on the fortress selection rule: init = does the initial position meet it, share = share of ordinary positions that meet it, mat = attacker material edge in the selected positions
const path=require('path'),fs=require('fs');
const R='../../';
const K=require(R+'engine.js'); const {tOf,pOf,W,H}=K;
const mt=x=>`${x.from},${x.to},${x.rot==='flip'?'f':x.rot},${x.swap?1:0}`;
function cluster(g,p){let king=-1;for(let q=0;q<80;q++){const c=g.b[q];if(c&&pOf(c)===p&&tOf(c)===4)king=q;}if(king<0)return new Set();const seen=new Set([king]),st=[king];while(st.length){const q=st.pop(),r=(q/W)|0,c=q%W;for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){if(!dr&&!dc)continue;const rr=r+dr,cc=c+dc;if(rr<0||rr>=H||cc<0||cc>=W)continue;const x=rr*W+cc,cell=g.b[x];if(!cell||pOf(cell)!==p||seen.has(x))continue;seen.add(x);st.push(x);}}return seen;}
function narrow(g,p,cl){for(const m of g.moves()){g.make(m);const r=g.hist[g.hist.length-1];const pre=x=>(m.swap&&x===m.from)?m.to:(m.swap&&x===m.to)?m.from:x;const hit=r.cap>=0&&pOf(r.capCell)===p&&cl.has(pre(r.cap));g.unmake();if(hit)return false;}return true;}
function mat(g,p){let n=0;for(const c of g.b)if(c&&pOf(c)===p&&(tOf(c)===1||tOf(c)===3))n++;return n;}
const mode=process.argv[2];
if(mode==='init'){
  for(const s of ['classic','imhotep','dynasty']){const g=new K.Game(s==='classic'?undefined:s);
    for(let ply=0;ply<2;ply++){const p=1-g.turn,cl=cluster(g,p);console.log(s,'ply',ply,'defender',p,'size',cl.size,'narrow',cl.size>=3&&narrow(g,p,cl));
      const m=g.moves()[0];g.make(m);} }
}
if(mode==='share'){
  for(const s of ['classic','imhotep','dynasty']){
    const L=fs.readFileSync('../runs/mate_'+s+'.games.jsonl','utf8').trim().split('\n');let tot=0,hit3=0,hit5=0,games=0;
    for(const l of L.slice(0,+process.argv[3]||200)){const rec=JSON.parse(l);if(!rec.moves)continue;const mv=rec.moves.trim().split(/\s+/);const g=new K.Game(s==='classic'?undefined:s);games++;
      for(let i=0;i<mv.length;i++){if(g.winner>=0)break;if(i>=20){const p=1-g.turn,cl=cluster(g,p);tot++;if(cl.size>=3&&narrow(g,p,cl)){hit3++;if(cl.size>=5)hit5++;}}
        const m=g.moves().find(x=>mt(x)===mv[i]);if(!m)break;g.make(m);}}
    console.log(s,'games',games,'positions',tot,'narrow>=3',(100*hit3/tot).toFixed(1)+'%','narrow>=5',(100*hit5/tot).toFixed(1)+'%');}
}
if(mode==='mat'){
  const valid=new Set(JSON.parse(fs.readFileSync('../runs_local/buhen_valid.json')).ok);
  const by={};
  for(const l of fs.readFileSync(R+'checks/nn/data/buhen_positions.jsonl','utf8').trim().split('\n')){const e=JSON.parse(l);if(e.tier!=='hito'&&!valid.has(e.pi))continue;
    const g=new K.Game(e.setup==='classic'?undefined:e.setup);let ok=true;for(const s of e.moves){const m=g.moves().find(x=>mt(x)===s);if(!m){ok=false;break;}g.make(m);}if(!ok)continue;
    const att=g.turn,def=1-att,d=mat(g,att)-mat(g,def);(by[e.tier]=by[e.tier]||[]).push(d);}
  for(const[t,a]of Object.entries(by)){a.sort((x,y)=>x-y);const mean=a.reduce((x,y)=>x+y,0)/a.length;console.log(t,'n',a.length,'mean',mean.toFixed(2),'median',a[a.length>>1],'ahead',a.filter(x=>x>0).length,'even',a.filter(x=>x===0).length,'behind',a.filter(x=>x<0).length);}
}
