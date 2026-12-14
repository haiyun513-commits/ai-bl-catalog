# 每周资料更新说明（给自动更新的 Claude 看）

目标：像豆瓣/IMDb 一样，每部剧有海报、评分、类型和标签。每周查一次，把改动做成待确认的 PR，**不要直接推 main**。

## 数据格式（data.json → items[]）
- `ratings`：评分列表，每条 `{source, score, scale, votes, url, checked}`。
  - `source` 例：`MyDramaList`、`豆瓣`、`IMDb`。`score` 查不到写 `null`（表示“已收录，暂无评分”）。`checked` 写查询日期。
  - `原表观众评分` 是旧数据，来源待确认，不要改也不要删。
- `my_rating`：大宝自己的评分（10 分制），**只能由大宝给出，自动更新绝不填写**。
- `genres`：类型，从这些里选：都市、奇幻、科幻、古装、动作、犯罪、悬疑、惊悚、校园、职场、演艺圈、体育、喜剧。
- `tags`：设定/梗，例：替身、向导哨兵、同居、初恋重逢、执着、对手。不要放类型词或“连载/完结”这种状态词。
- `aired`：首播日期 `YYYY-MM-DD`。
- 新剧需要海报：存到 `covers/NN-slug.jpg`，`image` 和 `thumbnail` 都指向它。只用官方 YouTube 缩略图或官方公开图。

## 每周要做的事
1. 已有剧：查 MyDramaList（标签「Fully AI-Generated Content」的列表：https://mydramalist.com/search?adv=titles&th=31692 ）、豆瓣、IMDb 有没有新收录或分数变化，更新 `ratings`。
2. 标签单薄的剧：看官方 YouTube 频道或 X 的简介补 `genres`、`tags`、`description`。
3. 新剧：找新上线的韩国/欧洲 AI 生成 BL 短剧（MDL 上述列表、各制作方频道），按现有格式加进来，`id` 接着最大值往下编。
4. **铁律：查不到就留空，绝不编造分数、人数、日期。** 每个分数都要有来源链接。
5. 本地跑 `python3 -m http.server` 打开首页和详情页确认没有报错。
6. 开 PR 到 main，用中文写清楚：新增了哪几部、哪些分数变了（旧→新）、补了哪些标签、哪些没查到。没有任何变化就不开 PR。

## 热度榜（ranking.json）
- **每天北京时间 18:30 自动更新**（大宝的 Mac 上跑）：YouTube 总播放量（官方频道里这部剧的正片全加起来，单集、番外、全集合辑都算，预告、花絮、歌、短视频不算）、CLIFF 今日 / 本周前十、NovelaPlay 近期热门 / 本周最佳（只在 BL 里排）。2026-12-14 大宝定的算法，写在 ranking.json 的 `recipe`。没更新到的剧会列在 `source_note` 里。
- **MDL 评分每周人工巡逻**：提示词在项目文件 `ai-bl-catalog/热度榜巡逻提示词.md`，交回的 JSON 按里面的「合并说明」写进 ranking.json，用 `rerank()` 重算，开 PR 给大宝确认后再合并。
- 改了 rank.js 或 style.css，要把各 html 里的 `?v=` 版本号一起改掉，不然浏览器会用旧缓存。
