# NN の重み（net_*.json）を、Rust が読む文字のファイルにする（2026-11-21）
#   python3 checks/nn/export_net.py net_v2c.json net_v2c.txt
import json, sys
n = json.load(open(sys.argv[1])); nf, h1, h2, _ = n['arch']
with open(sys.argv[2], 'w') as f:
    f.write(f"NNV1 {nf} {h1} {h2} {n['K']}\n")
    for row in n['W1']: f.write(' '.join(repr(float(x)) for x in row) + '\n')
    f.write(' '.join(repr(float(x)) for x in n['b1']) + '\n')
    for row in n['W2']: f.write(' '.join(repr(float(x)) for x in row) + '\n')
    f.write(' '.join(repr(float(x)) for x in n['b2']) + '\n')
    f.write(' '.join(repr(float(x)) for x in n['W3']) + '\n')
    f.write(repr(float(n['b3'])) + '\n')
