#!/bin/sh
set -e
node --experimental-strip-types tools/export.ts
g++ -O3 -march=native -ffast-math -std=c++17 -pthread baker/bake.cpp -o baker/bake
for m in depot harbor town desert bunker snow; do echo "bake $m"; ./baker/bake $m 64 >/dev/null 2>&1; echo "done $m"; done
