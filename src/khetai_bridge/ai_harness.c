// Third-party notice: the iterative-deepening loop in main() follows the move() function of
// ext/khetai/khetai.c in khetai (https://github.com/jkugs/khetai, commit 61a522f), so that khetai chooses
// its moves exactly as in its own entry point. khetai is distributed under the MIT License:
//   Copyright (c) 2022 jkugs. Permission is hereby granted, free of charge, to any person obtaining a copy of
//   this software and associated documentation files (the "Software"), to deal in the Software without
//   restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute,
//   sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to
//   do so, subject to the following conditions: The above copyright notice and this permission notice shall be
//   included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT
//   WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
// khetai（jkugs/khetai、MIT）を対戦相手として動かすための入り口（2026-11-17）
// khetaiのコードはこのリポジトリに入れない。手元に clone して、KHETAI_LIB にその khetai_lib.c の場所を渡して作る：
//   gcc -O2 -w -DKHETAI_LIB='"<clone>/ext/khetai/khetai_lib.c"' -o khetai_ai ai_harness.c
// 入力（1 行 1 局面）：<手番 0=銀 1=赤> <乱数の種> <最大の秒数> <最大の深さ> <80 マス（khetai の書き方、空きは -->
// 出力（1 行）：<始めのマス 0..79> <終わりのマス 0..79> <回転 0/1/-1> <読み切った深さ> <かかったミリ秒>
// khetaiの Ruby の入り口と同じく、深さを 1 つずつ増やして、時間内に読み切った最後の深さの手を使う。
// 違い：乱数の種を外から渡す（khetaiの評価には ±25 の乱数が入るので、種を決めて同じ局面なら同じ手になりやすくする）。
// -DKHETAI_MS を付けて作ると（2026-11-19）：khetaiの時計（time()、1 秒きざみ）を、ミリ秒の時計に差し替える。
//   khetaiは「始めてから max_time 秒たったか」を、秒の数字が変わったかで見るので、1 秒の設定でも、考え始めた時刻によって 0〜1 秒になる。
//   ミリ秒の時計にすると、ちょうど max_time 秒（小数も書ける。例 0.5）まで考える。読み方は 1 行も変えない（時計だけ）。付けなければ前と同じ。
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <time.h>
static long now_ms(void){ struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec*1000L + t.tv_nsec/1000000L; }
#ifdef KHETAI_MS
#define time(x) ((time_t)now_ms())
#endif
#include KHETAI_LIB
static int to80(int i){ return ((i/12)-1)*10 + ((i%12)-1); }
int main(void){
  char line[4000]; static char buf[120][4]; char *cells[120];
  while (fgets(line, sizeof line, stdin)) {
    char *tok = strtok(line, " \n"); if (!tok) continue;
    int player = atoi(tok);
    unsigned seed = (unsigned)strtoul(strtok(NULL, " \n"), NULL, 10);
#ifdef KHETAI_MS
    int max_time = (int)(atof(strtok(NULL, " \n")) * 1000 + 0.5);
#else
    int max_time = atoi(strtok(NULL, " \n"));
#endif
    int max_depth = atoi(strtok(NULL, " \n"));
    for (int i = 0; i < 120; i++) { strcpy(buf[i], "--"); cells[i] = buf[i]; }
    for (int k = 0; k < 80; k++) { tok = strtok(NULL, " \n"); strncpy(buf[13 + (k % 10) + (k / 10) * 12], tok, 3); }
    srand(seed);
    reset_undo(); init_zobrist(); setup_board(cells);
    long t0 = now_ms(); time_t start = time(NULL);
    set_time_parameters(max_time, start);
    int depth = 1, done = 0; Move best = (Move)0, cur = (Move)0;
    while ((time(NULL) - start < max_time) && depth <= max_depth) { best = cur; cur = alphabeta_root(depth, player); if (cur) done = depth; depth++; }
    if (!best) best = cur;   // 深さ 1 しか読めなかったとき
    printf("%d %d %d %d %ld\n", to80(get_start(best)), to80(get_end(best)), get_rotation(best), done - 1, now_ms() - t0);
    fflush(stdout);
  }
  return 0;
}
