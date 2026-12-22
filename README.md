# 喵爪剧库

AI BL 韩欧目录。
韩国与欧洲 AI 制作 BL 短剧的目录站：https://aibl.catpaw.cc

- 全部剧集：海报、简介、类型、标签、官方观看链接，可以搜索和筛选
- 追更日历：哪天更哪部，官方档期和按节奏推算的分开标
- 热度榜：综合播放量、平台榜单和评分
- 片单：自己排、收藏别人的，一键生成分享图
- 打分、短评、长影评、收藏 / 看过，登录后可以提交新剧

## 文件

纯静态页面，没有打包步骤，推到 `main` 自动发布。

- `data.json` 剧集资料，`schedule.json` 更新档期，`ranking.json` 热度榜
- `covers/` 海报，来自官方公开图片
- `assets/fonts/` 字体和各自的授权文件，`assets/vendor/` 第三方小工具
- `supabase/` 账号、评论、片单、投稿用的数据库脚本
- `UPDATING.md` 资料更新规则

本地预览：`python3 -m http.server 8765`
