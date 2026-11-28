#!/usr/bin/env node
/**
 * 把本地 Markdown 笔记同步到站点内容目录，并在有变化时自动 commit + push。
 *
 * 对应关系见下方 NOTE_MAP。同步规则：
 *   1. 保留站点文件原有的 frontmatter（title / description / date / tags）；
 *   2. 正文以本地 Markdown 为准，标题统一降一级（# -> ##），适配页面 h1；
 *   3. 本地相对路径图片复制到 public/notes/<slug>/，正文改写为 /notes/<slug>/...；
 *   4. 只有内容真的变化时才写文件；push 前会先跑一次 build 兜底。
 *
 * 用法：
 *   npm run sync            正常同步（有变化才提交推送）
 *   npm run sync -- --dry-run   只看会改哪些文件，不写盘
 *   npm run sync -- --force     忽略“文件刚改过”的 60 秒防抖
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const notesRoot =
  process.env.NOTES_ROOT || 'C:\\Users\\27667\\program\\markdown';
const minAgeSeconds = Number(process.env.SYNC_MIN_AGE_SECONDS ?? 60);
const skipBuild = process.env.SYNC_SKIP_BUILD === '1';
const dryRun = process.argv.includes('--dry-run');
const force = process.argv.includes('--force');

const stateDir = path.join(repoRoot, '.sync');
const logFile = path.join(stateDir, 'sync.log');
const lockFile = path.join(stateDir, 'sync.lock');
const statusFile = path.join(stateDir, 'status.json');

const NOTE_MAP = [
  { slug: 'cpp-notes', source: 'cpp.md', target: 'src/content/tech/cpp-notes.md' },
  { slug: 'linux-notes', source: 'Linux.md', target: 'src/content/tech/linux-notes.md' },
  { slug: 'markdown-syntax', source: 'md语法知识.md', target: 'src/content/tech/markdown-syntax.md' },
  {
    slug: 'generative-software-engineering',
    source: 'class/生成式软件工程.md',
    target: 'src/content/tech/generative-software-engineering.md',
  },
  { slug: 'pa0', source: 'class/pa/pa0.md', target: 'src/content/tech/pa0.md' },
  { slug: 'pa1', source: 'class/pa/pa1.md', target: 'src/content/tech/pa1.md' },
  { slug: 'pa2', source: 'class/pa/pa2.md', target: 'src/content/tech/pa2.md' },
  {
    slug: 'data-structures',
    source: 'competitive programming/数据结构.md',
    target: 'src/content/templates/data-structures.md',
  },
  {
    slug: 'graph-theory',
    source: 'competitive programming/图论.md',
    target: 'src/content/templates/graph-theory.md',
  },
  {
    slug: 'math',
    source: 'competitive programming/数学.md',
    target: 'src/content/templates/math.md',
  },
  {
    slug: 'algorithms',
    source: 'competitive programming/算法知识.md',
    target: 'src/content/templates/algorithms.md',
  },
  {
    slug: 'computational-geometry',
    source: 'competitive programming/计算几何.md',
    target: 'src/content/templates/computational-geometry.md',
  },
  {
    slug: 'experience',
    source: 'competitive programming/remain11的机试准备经验分享.md',
    target: 'src/content/cpNotes/experience.md',
  },
];

// 本地笔记里少量 Shiki 不认识 / 写法不统一的代码块语言
const FENCE_ALIASES = new Map([
  ['yic', 'text'],
  ['assembly', 'asm'],
]);

const IMAGE_RE =
  /!\[([^\]]*)\]\(\s*(<[^>]+>|[^)\s]+)((?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?)\s*\)/g;

function log(message) {
  const line = `[${new Date().toLocaleString('zh-CN', { hour12: false })}] ${message}`;
  console.log(line);
  try {
    fs.appendFileSync(logFile, line + '\n', 'utf8');
  } catch {
    // 日志写失败不影响主流程
  }
}

function initLog() {
  fs.mkdirSync(stateDir, { recursive: true });
  if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1024 * 1024) {
    const tail = fs.readFileSync(logFile, 'utf8').slice(-512 * 1024);
    fs.writeFileSync(logFile, tail, 'utf8');
  }
}

function finish(code, status, message) {
  try {
    fs.writeFileSync(
      statusFile,
      JSON.stringify(
        {
          time: new Date().toISOString(),
          code,
          status,
          message,
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
  } catch {
    // 状态文件写失败不影响主流程
  }
  process.exit(code);
}

let ownsLock = false;

function acquireLock() {
  try {
    const fd = fs.openSync(lockFile, 'wx');
    fs.writeFileSync(fd, String(process.pid));
    fs.closeSync(fd);
    ownsLock = true;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const age = Date.now() - fs.statSync(lockFile).mtimeMs;
    if (age > 15 * 60 * 1000) {
      fs.rmSync(lockFile, { force: true });
      return acquireLock();
    }
    log('已有同步任务在运行，跳过本次');
    finish(0, 'skipped', 'lock held');
  }
}

function releaseLock() {
  if (!ownsLock) return;
  try {
    fs.rmSync(lockFile, { force: true });
  } catch {
    // ignore
  }
  ownsLock = false;
}

process.on('exit', releaseLock);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    windowsHide: true,
    ...options,
  });
  return {
    status: result.status ?? 1,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
    error: result.error,
  };
}

function git(args, options = {}) {
  return run('git', args, options);
}

function hashFile(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
}

function readUtf8(file) {
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function splitFrontmatter(text) {
  const match = text.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/);
  if (!match) return null;
  return {
    frontmatter: match[0].replace(/\r\n?/g, '\n').replace(/\n*$/, '\n'),
    body: text.slice(match[0].length),
  };
}

function normalizeDoc(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/^\n+/, '')
    .replace(/\s+$/, '');
}

function normalizeRelative(file) {
  return path.relative(repoRoot, file).split(path.sep).join('/');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRemote(url) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(url);
}

function rewriteLineImages(line, sourcePath, slug, images) {
  return line.replace(IMAGE_RE, (match, alt, rawUrl, title = '') => {
    const url = rawUrl.startsWith('<') ? rawUrl.slice(1, -1) : rawUrl;
    if (isRemote(url)) return match;

    let decoded = url;
    try {
      decoded = decodeURI(url);
    } catch {
      // 保持原样
    }

    const absolute = path.resolve(path.dirname(sourcePath), decoded);
    if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
      log(`  ! 图片不存在，保持原链接：${url}`);
      return match;
    }

    const base = path.basename(absolute);
    const publicUrl = `/notes/${slug}/${base}`;
    images.push({
      src: absolute,
      destRel: `public/notes/${slug}/${base}`,
    });
    return `![${alt}](${publicUrl}${title})`;
  });
}

function transformMarkdown(text, { sourcePath, slug }) {
  const images = [];
  const withoutFrontmatter = splitFrontmatter(text)?.body ?? text;
  const lines = withoutFrontmatter.replace(/\r\n?/g, '\n').split('\n');
  const output = [];
  let fenceMarker = null;

  for (let line of lines) {
    // 兼容列表项 / 引用块里的代码块，例如 "  - ```json"
    const opening = line.match(
      /^(\s*(?:(?:[-*+]\s+|\d+[.)]\s+|>\s*)?))(`{3,}|~{3,})[ \t]*([^\s`]*)/
    );

    if (fenceMarker) {
      const closing = line.match(/^(\s*)(`{3,}|~{3,})\s*$/);
      if (
        closing &&
        closing[2][0] === fenceMarker[0] &&
        closing[2].length >= fenceMarker.length
      ) {
        fenceMarker = null;
      }
      output.push(line);
      continue;
    }

    if (opening) {
      fenceMarker = opening[2];
      const tag = opening[3];
      if (tag && FENCE_ALIASES.has(tag)) {
        line = line.replace(tag, FENCE_ALIASES.get(tag));
      }
      output.push(line);
      continue;
    }

    if (/^\s*\[TOC\]\s*$/i.test(line)) continue;

    line = rewriteLineImages(line, sourcePath, slug, images);
    line = line.replace(/^(#{1,6})[ \t]+/, (_, hashes) => `#${hashes} `);
    output.push(line);
  }

  const body =
    output.join('\n').replace(/^\n+/, '').replace(/\s+$/, '') + '\n';
  return { body, images };
}

function ensureNotesRoot() {
  if (!fs.existsSync(notesRoot) || !fs.statSync(notesRoot).isDirectory()) {
    throw new Error(`本地笔记目录不存在：${notesRoot}`);
  }
}

function checkRepo() {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch.status !== 0 || branch.stdout !== 'main') {
    throw new Error(`当前分支不是 main：${branch.stdout || branch.stderr}`);
  }

  const staged = git(['diff', '--cached', '--name-only']);
  if (staged.status === 0 && staged.stdout) {
    throw new Error('仓库里有已暂存的改动，请先处理后再同步');
  }

  const dirty = git(['status', '--porcelain', '--', 'src/content', 'public/notes']);
  if (dirty.status === 0 && dirty.stdout) {
    throw new Error(
      `src/content 或 public/notes 有未提交改动，已停止以免覆盖：\n${dirty.stdout}`
    );
  }
}

function buildSite() {
  log('运行 npm run build 检查…');
  const result = run('npm', ['run', 'build'], { shell: true });
  if (result.status !== 0) {
    const detail = (result.stdout + '\n' + result.stderr)
      .split('\n')
      .slice(-25)
      .join('\n');
    throw new Error(`构建失败，已撤销本次同步：\n${detail}`);
  }
  log('构建通过');
}

function firstAheadCount() {
  const result = git(['rev-list', '--count', '@{u}..HEAD']);
  if (result.status !== 0) return 0;
  return Number(result.stdout) || 0;
}

function pushIfAhead() {
  const ahead = firstAheadCount();
  if (ahead <= 0) return false;
  log(`有 ${ahead} 个本地提交未推送，尝试推送…`);
  const result = git(['push', 'origin', 'main']);
  if (result.status !== 0) {
    log(`推送失败：${result.stderr || result.stdout}`);
    return false;
  }
  log('推送成功，GitHub Actions 将自动部署');
  return true;
}

async function main() {
  initLog();
  acquireLock();
  ensureNotesRoot();

  log(`开始同步：${notesRoot} -> ${repoRoot}${dryRun ? '（dry-run）' : ''}`);

  if (!dryRun) checkRepo();

  const contentUpdates = [];
  const imageUpdates = [];
  const pendingMtimes = [];

  for (const note of NOTE_MAP) {
    const sourcePath = path.join(notesRoot, note.source);
    const targetPath = path.join(repoRoot, note.target);

    if (!fs.existsSync(sourcePath)) {
      log(`跳过 ${note.slug}：本地文件不存在 ${note.source}`);
      continue;
    }
    if (!fs.existsSync(targetPath)) {
      log(`跳过 ${note.slug}：站点文件不存在 ${note.target}（请先手动创建 frontmatter）`);
      continue;
    }

    const original = readUtf8(targetPath);
    const parts = splitFrontmatter(original);
    if (!parts) {
      log(`跳过 ${note.slug}：${note.target} 缺少 frontmatter`);
      continue;
    }

    const { body, images } = transformMarkdown(readUtf8(sourcePath), {
      sourcePath,
      slug: note.slug,
    });
    const nextContent = parts.frontmatter + body;
    const changed =
      normalizeDoc(parts.body) !== normalizeDoc(body);

    if (dryRun) {
      log(`  ${changed ? 'changed' : 'same   '}  ${note.target}`);
    }

    if (changed) {
      contentUpdates.push({ note, targetPath, nextContent });
      pendingMtimes.push(fs.statSync(sourcePath).mtimeMs);
    }

    for (const image of images) {
      const destPath = path.join(repoRoot, image.destRel);
      const exists = fs.existsSync(destPath);
      const same = exists && hashFile(image.src) === hashFile(destPath);
      if (!same) {
        imageUpdates.push({ ...image, destPath });
        pendingMtimes.push(fs.statSync(image.src).mtimeMs);
        if (dryRun) log(`  image    ${image.destRel}`);
      }
    }
  }

  if (contentUpdates.length === 0 && imageUpdates.length === 0) {
    log('没有检测到变化');
    if (!dryRun && pushIfAhead()) {
      finish(0, 'pushed', 'no content changes, pushed pending commits');
    }
    finish(0, 'unchanged', 'no changes');
  }

  const newest = pendingMtimes.length ? Math.max(...pendingMtimes) : 0;
  const ageSeconds = (Date.now() - newest) / 1000;
  if (!force && !dryRun && ageSeconds < minAgeSeconds) {
    const waitSeconds = Math.ceil(minAgeSeconds - ageSeconds);
    log(
      `检测到变化，但文件 ${Math.ceil(
        ageSeconds
      )} 秒前刚修改，等待 ${waitSeconds} 秒确认写完后再继续…`
    );
    await sleep(waitSeconds * 1000);
  }

  if (dryRun) {
    log(
      `dry-run 结束：${contentUpdates.length} 篇正文、${imageUpdates.length} 张图片会更新`
    );
    finish(0, 'dry-run', 'dry run completed');
  }

  const createdFiles = [];
  const changedPaths = [];

  try {
    for (const update of contentUpdates) {
      fs.writeFileSync(update.targetPath, update.nextContent, 'utf8');
      changedPaths.push(update.note.target);
      log(`更新正文 ${update.note.target}`);
    }

    for (const image of imageUpdates) {
      const existed = fs.existsSync(image.destPath);
      fs.mkdirSync(path.dirname(image.destPath), { recursive: true });
      fs.copyFileSync(image.src, image.destPath);
      if (!existed) createdFiles.push(image.destPath);
      changedPaths.push(image.destRel);
      log(`更新图片 ${image.destRel}`);
    }

    buildSite();

    const uniquePaths = [...new Set(changedPaths)];
    const add = git(['add', '--', ...uniquePaths]);
    if (add.status !== 0) {
      throw new Error(`git add 失败：${add.stderr || add.stdout}`);
    }

    const titles = contentUpdates.map((item) => item.note.slug);
    const titleText = titles.length ? titles.join(', ') : 'images';
    const message = `docs: sync notes (${titleText})`;
    const commit = git(['commit', '-m', message]);
    if (commit.status !== 0) {
      throw new Error(`git commit 失败：${commit.stderr || commit.stdout}`);
    }
    log(`已提交：${message}`);

    const pushed = pushIfAhead();
    finish(
      pushed ? 0 : 1,
      pushed ? 'pushed' : 'push-failed',
      pushed ? `synced ${uniquePaths.length} files` : 'committed but push failed'
    );
  } catch (error) {
    log(`同步失败：${error.message}`);

    // 撤销本次写盘，避免下一次任务把半成品提交上去
    git(['restore', '--worktree', '--', 'src/content', 'public/notes']);
    for (const file of createdFiles) {
      try {
        fs.rmSync(file, { force: true });
      } catch {
        // ignore
      }
    }
    finish(1, 'failed', error.message);
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  (async () => {
    try {
      await main();
    } catch (error) {
      log(`同步异常：${error.stack || error.message}`);
      finish(1, 'failed', error.message);
    } finally {
      releaseLock();
    }
  })();
}

export { transformMarkdown, splitFrontmatter, normalizeDoc };
