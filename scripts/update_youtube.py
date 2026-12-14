#!/usr/bin/env python3
"""热度榜的算分和排名（rerank 由本机每天的 views.py 调用）。

2026-12-14 起播放量改成官方正片总和，由本机 totals.py 算，榜单里不再有 youtube_video，
所以下面按单支视频更新的 main() 已经用不上了，留着备查。

读 ranking.json，用 YouTube Data API 查每部剧 youtube_video 的播放量，
重算 youtube_score 和 total，重新排名。CLIFF / MDL 分项保持不动。
需要环境变量 YT_API_KEY。不改 data.json。
"""
import json, math, os, sys, urllib.parse, urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'ranking.json')


def yt_score(views):
    return round(10 * math.log10(views)) if views and views > 0 else 0


def mdl_points(b):
    m = b.get('mdl') or {}
    return m.get('points') or 0


def fetch_views(ids, key):
    out = {}
    for i in range(0, len(ids), 50):
        q = urllib.parse.urlencode({'part': 'statistics', 'id': ','.join(ids[i:i + 50]), 'key': key})
        with urllib.request.urlopen('https://www.googleapis.com/youtube/v3/videos?' + q, timeout=30) as r:
            data = json.load(r)
        for it in data.get('items', []):
            vc = it.get('statistics', {}).get('viewCount')
            if vc is not None:
                out[it['id']] = int(vc)
    return out


def rerank(board):
    for b in board:
        b['youtube_score'] = yt_score(b.get('youtube_views'))
        t = b['youtube_score'] + (b.get('cliff_score') or 0) + (b.get('novela_score') or 0) + mdl_points(b)
        b['total'] = int(t) if float(t).is_integer() else round(t, 1)
    board.sort(key=lambda b: (-b['total'], -(b.get('youtube_views') or 0), b['rank']))  # 同分看总播放量
    for n, b in enumerate(board, 1):
        b['rank'] = n


def main():
    key = os.environ.get('YT_API_KEY', '').strip()
    if not key:
        print('没有 YT_API_KEY，跳过。')
        return 0
    rk = json.load(open(PATH, encoding='utf-8'))
    board = rk['board']
    ids = sorted({b['youtube_video'] for b in board if b.get('youtube_video')})
    views = fetch_views(ids, key)
    changed = 0
    for b in board:
        vid = b.get('youtube_video')
        if not vid:
            continue
        new = views.get(vid)
        if new is None:
            print(f"⚠ {b['title_zh']}：视频 {vid} 查不到（可能被删或设为私密），保留旧数。")
            continue
        old = b.get('youtube_views')
        if old and new < old * 0.95:
            print(f"⚠ {b['title_zh']}：{vid} 播放量 {new} 比原来 {old} 少很多，可能不是同一支视频，保留旧数。")
            continue
        if new != old:
            b['youtube_views'] = new
            changed += 1
    rerank(board)
    today = datetime.now(ZoneInfo('America/New_York')).strftime('%Y-%m-%d')
    rk['youtube_checked'] = today
    with open(PATH, 'w', encoding='utf-8') as f:
        json.dump(rk, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print(f'查了 {len(ids)} 支视频，{changed} 部播放量有变化。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
