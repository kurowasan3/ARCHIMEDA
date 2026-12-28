"""問題の原稿（content/source/*.py）を書くための小さな道具。

F('S-BEA')  … 以後の問題の分野（ID の頭）を決める
P(難易度, 目安の分, 頻出度, テーマ, タグ, 主な解法, 補助の解法, 問題文, 答え, 入力用の答え, ヒント, 解説, 検算, lab=実験室, created=作った日)
検算：入力用の答えの欄と同じ順に、解説とは別の形で書いた答え（数値は Python で計算し、文字式は別の形の式）。
      tools/build_content.py と tests/content_check.mjs が、アプリの採点で正解になることを確かめる。
"""
from math import acos, asin, atan, ceil, cos, exp, floor, log, log2, log10, pi, sin, sqrt, tan, tanh  # noqa: F401  原稿の検算で使う

PROBLEMS = []
_cur = {'p': None, 'n': 0}


def rad(deg):
    return deg * pi / 180


def F(prefix):
    _cur['p'], _cur['n'] = prefix, 0


def P(level, minutes, value, theme, tags, main, support, q, a, spec, key, sol, check, lab=None, created='2026-12-21'):
    _cur['n'] += 1
    PROBLEMS.append(dict(id=f"{_cur['p']}-{_cur['n']:03d}", prefix=_cur['p'], level=level, minutes=minutes, value=value, theme=theme, tags=tags,
                         main=main, support=support, q=q, a=a, spec=spec, key=key, sol=sol, check=check, lab=lab, created=created))
