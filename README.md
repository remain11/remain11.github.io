# remain11 · 个人主页

一个极简亮色风格的个人主页，使用 [Astro](https://astro.build/) 构建，部署目标为 GitHub Pages。

## 本地开发

```bash
npm install
npm run dev
```

打开 http://localhost:4321。

```bash
npm run build      # 构建到 dist/
npm run preview    # 本地预览构建结果
```

## 页面结构

| 路径 | 内容 |
| --- | --- |
| `/` | 简介（求学、竞赛、跑步）+ 技术、算竞、项目精选 |
| `/tech` | 技术：本地 Markdown 笔记 + CS:APP 知乎专栏 |
| `/tech/<文件名>/` | 技术笔记详情（桌面端左侧目录，移动端折叠目录） |
| `/cp` | 算竞：知乎专栏、模版、经验、帖子链接 |
| `/cp/templates/<文件名>/` | 算法模板详情 |
| `/cp/notes/<文件名>/` | 算竞经验文章详情 |
| `/projects` | GitHub 项目 |
| `/agent` | Agent 使用轨迹（占位，后续开发） |

## 技术笔记

`src/content/tech/` 下目前有 7 篇笔记：

| 文件 | 内容 | 日期 |
| --- | --- | --- |
| `generative-software-engineering.md` | 生成式软件工程笔记 | 2026.11 |
| `cpp-notes.md` | C++ 学习笔记 | 2026.02 |
| `pa0.md` | PA0：实验环境与 hello world | 2026.01 |
| `pa1.md` | PA1：NEMU 与表达式求值 | 2026.01 |
| `pa2.md` | PA2：指令与运行时环境 | 2026.01 |
| `linux-notes.md` | Linux 基础课笔记 | 2024.06 |
| `markdown-syntax.md` | Markdown 语法知识 | 2023.08 |

新增笔记时，在 `src/content/tech/` 新建 `.md` 文件：

```yaml
---
title: 笔记标题
description: 一句话摘要，会显示在列表里
date: 2026-11-17
tags: [Linux, Shell]
---

正文……
```

保存后会自动出现在 `/tech` 列表，并生成 `/tech/<文件名>/` 详情页。支持代码高亮（Shiki，github-light 主题）和 KaTeX 数学公式（`$...$` 与 `$$...$$`）。

长文章在桌面端会自动生成**左侧固定目录**：支持多级标题折叠、滚动高亮当前章节，目录本身可独立滚动；移动端收成可展开的「目录」框。

笔记中的图片放到 `public/notes/<文件名>/`，Markdown 里用 `/notes/<文件名>/图片.png` 引用。

## 笔记自动同步

站点里的技术笔记、算法模板和保研经验文章可以从本地 Markdown 自动同步，本地源目录默认是 `C:\Users\27667\program\markdown`。

### 工作方式

`scripts/sync-notes.mjs` 会：

1. 按脚本里的 `NOTE_MAP` 找到「本地文件 → 站点文件」的对应关系；
2. 保留站点文件原有 frontmatter（标题、摘要、日期、标签），正文以本地 Markdown 为准；
3. 把正文标题降一级（`#` → `##`），适配页面自身的 `h1`，并去掉 `[TOC]` 行；
4. 把本地相对路径图片复制到 `public/notes/<slug>/`，正文图片地址改写为 `/notes/<slug>/...`；
5. 只有内容真的变化时才写盘；写完后先跑 `npm run build`，通过后自动 commit + push，GitHub Actions 再自动部署。

同步范围：

- 技术笔记：`cpp.md`、`Linux.md`、`md语法知识.md`、`class/生成式软件工程.md`、`class/pa/pa0~2.md`
- 算法模板：`competitive programming/` 下的数据结构、图论、数学、算法知识、计算几何
- 算竞经验：`competitive programming/remain11的机试准备经验分享.md`

其他本地 Markdown 不会上传。

### 手动运行

```bash
npm run sync        # 有变化时自动提交并推送
npm run sync:dry    # 只查看哪些文件会变化，不写盘
```

同步脚本有 60 秒防抖：如果文件刚刚还在改，会等文件稳定后再继续（最多等 60 秒）。想跳过等待可以加 `--force`：

```bash
npm run sync -- --force
```

### 定时同步

在 Windows 上安装计划任务，默认每天 23:00 检查一次；到点时电脑没开，会在下次登录后补跑：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-sync-task.ps1
```

修改时间或卸载：

```powershell
# 改成每天中午 12:00
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-sync-task.ps1 -DailyAt "12:00"

# 卸载
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-sync-task.ps1 -Uninstall
```

如果确实需要更高频率，也可以临时用 `-IntervalMinutes 30`（每 30 分钟）。

临时停用 / 恢复 / 立即执行：

```powershell
Disable-ScheduledTask -TaskName remain11-homepage-notes-sync
Enable-ScheduledTask  -TaskName remain11-homepage-notes-sync
Start-ScheduledTask   -TaskName remain11-homepage-notes-sync
```

运行日志在 `.sync\sync.log`，最近一次结果在 `.sync\status.json`（这两个文件不会提交到 Git）。日志是 UTF-8；在 PowerShell 5.1 里如果中文显示乱码，可以这样看：

```powershell
Get-Content .sync\sync.log -Encoding UTF8 -Tail 20
```

注意：

- 同步前要求 `src/content/` 和 `public/notes/` 没有未提交改动，避免覆盖手工修改；有冲突时脚本会停止并在日志里说明。
- 新增笔记时，先在 `src/content/` 建好带 frontmatter 的站点文件，再在 `scripts/sync-notes.mjs` 的 `NOTE_MAP` 里加一行对应关系。
- 本地笔记目录换了位置，可以设置环境变量 `NOTES_ROOT` 指向新目录。

## 算竞

`/cp` 分为四块：

1. **知乎专栏**：两个横向专栏卡片：
   - 算法竞赛题解专栏 https://www.zhihu.com/column/c_2105810139177665145
   - 算法竞赛知识专栏 https://www.zhihu.com/column/c_2105821223183767478
2. **模版**：`src/content/templates/` 下的 5 篇模板：
   - 数据结构模板
   - 图论模板
   - 数学模板
   - 算法知识
   - 计算几何模板
3. **经验**：`src/content/cpNotes/experience.md`，保研机试准备经验分享。
4. **帖子链接**：`src/data/cp.ts`，包含知乎主页、Dev C++ 配置教程和 VJudge 保研机试题单。

模板与经验文章的详情页在 `/cp/templates/<文件名>/` 和 `/cp/notes/<文件名>/`，同样支持左侧目录。

## 知乎专栏卡片

编辑 `src/data/zhihu.ts`：

```ts
{
  title: '专栏标题',
  cover: '/covers/your-cover.svg',
  url: 'https://www.zhihu.com/column/xxxx',
  category: 'solutions', // solutions | knowledge | tech
}
```

- 封面放在 `public/covers/`，用本地图片，避免知乎图床防盗链导致裂图。
- `solutions` 和 `knowledge` 会显示在算竞页，`tech` 会显示在技术页。
- 目前挂了三个真实专栏：算法竞赛题解、算法竞赛知识、CS:APP 实验题解。

## 跑步经历

跑步模块的数据在 `src/data/profile.ts` 的 `running` 中：

- `intro`、`stats`：左侧文字与数据（约 4000 km、半马 PB 1:26:26）；
- `photos`：中间滚动照片，图片在 `public/running/`；
- `races`：右侧比赛经历，目前 11 场。

照片来自个人资料中的跑协活动图，替换 `public/running/run-01.jpg` 等文件即可。

## 添加项目

编辑 `src/data/projects.ts`，每项包含 `name`、`description`、`url`、`language`、`languageColor`、`year`、`tags`，`stars` 可选。目前展示 4 个项目。

## 修改个人信息

- 姓名、简介、邮箱、社交链接：`src/data/profile.ts`
- 求学经历（`education`）：`src/data/profile.ts`
- 竞赛与认证（`awards`）：`src/data/profile.ts`
- 跑步经历（`running`）：`src/data/profile.ts`
- 首页生活照：替换 `public/portrait.jpg`

> 初中 / 高中按 2019 年拆分，如果与实际入学年份不符，直接改 `education` 里的 `period`。

## 部署到 GitHub Pages

推荐直接用用户主页仓库 `remain11.github.io`：

1. 在 GitHub 新建仓库 `remain11.github.io`（公开）。
2. 推送代码：

   ```bash
   git init
   git add .
   git commit -m "init personal homepage"
   git branch -M main
   git remote add origin git@github.com:remain11/remain11.github.io.git
   git push -u origin main
   ```

3. 打开仓库 **Settings → Pages**，把 **Source** 设为 **GitHub Actions**。
4. 稍等片刻，访问 https://remain11.github.io。

仓库里已经包含 `.github/workflows/deploy.yml`，之后每次 push 到 `main` 都会自动构建并发布。

### 如果部署到项目仓库

比如仓库名是 `homepage`，访问地址会变成 `https://remain11.github.io/homepage/`。需要把 `astro.config.mjs` 里的 `base` 改成：

```js
base: '/homepage',
```

同时把站内绝对路径（`/covers/...`、`/running/...`、`/portrait.jpg` 等）改成带 base 的路径。当前配置按用户主页仓库设置，建议先走 `remain11.github.io`。

## 已知待办

- [ ] Agent 轨迹模块
