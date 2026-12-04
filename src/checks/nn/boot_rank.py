# 順番の物差しの差を、1,000 局面を選び直すブートストラップで調べる（2026-11-26）。
# 入力は ../runs_local/rank/ の ref4.jsonl（深さ 4 の点数）と nn_<名前>.jsonl（見立て）。
import json,random,sys,os
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','runs_local','rank')
ref=[json.loads(l) for l in open(os.path.join(R,'ref4.jsonl'))]
def per(f):
    nn=[json.loads(l) for l in open(f)]; out=[]
    for r,v in zip(ref,nn):
        ok=[j for j,x in enumerate(r) if x is not None]
        if len(ok)<2: out.append((0,0)); continue
        c=n=0
        for a in range(len(ok)):
            for b in range(a+1,len(ok)):
                dr=r[ok[a]]-r[ok[b]]
                if abs(dr)<30: continue
                n+=1; dv=v[ok[a]]-v[ok[b]]
                c+= 0.5 if dv==0 else (1 if (dv>0)==(dr>0) else 0)
        out.append((c,n))
    return out
names=['g2q16','c3q16','t25q16','t50q16','g3q16','g4q16','g4q32']
P={k:per(os.path.join(R,f'nn_{k}.jsonl')) for k in names}
N=len(ref); random.seed(1)
def diff(a,b,idx): 
    ca=sum(P[a][i][0] for i in idx); cb=sum(P[b][i][0] for i in idx); n=sum(P[a][i][1] for i in idx); return (ca-cb)/n
for a,b in [('g3q16','g2q16'),('c3q16','g2q16'),('t25q16','g2q16'),('t50q16','g2q16'),('g4q16','g3q16'),('g4q32','g3q16')]:
    d0=diff(a,b,range(N)); bs=sorted(diff(a,b,[random.randrange(N) for _ in range(N)]) for _ in range(1000))
    print(a,'-',b, round(d0,4), [round(bs[25],4), round(bs[974],4)])
