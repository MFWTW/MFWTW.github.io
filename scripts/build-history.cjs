#!/usr/bin/env node
'use strict';

// Public history is derived only from committed mainline snapshots, never drafts,
// working-tree files, author identities, file mtimes, or the build machine's clock.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PATHS = Object.freeze(['content/posts.json', 'index.html', 'resume.html', 'resume.css']);
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const POST_KEYS = ['id', 'type', 'title', 'body', 'createdAt', 'updatedAt', 'publishedAt'];

function fail(message) { throw new Error(message); }
function iso(value, label) {
  if (typeof value !== 'string') fail(`Invalid ${label}: expected an ISO timestamp`);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) fail(`Invalid ${label}: expected an ISO timestamp`);
  const [, year, month, day, hour, minute, second, , zone] = match;
  const calendar = new Date(0);
  calendar.setUTCFullYear(+year, +month - 1, +day);
  if (+month < 1 || +month > 12 || +day < 1 || calendar.getUTCMonth() !== +month - 1 ||
      calendar.getUTCDate() !== +day || +hour > 23 || +minute > 59 || +second > 59 ||
      (zone !== 'Z' && (+zone.slice(1, 3) > 14 || +zone.slice(4) > 59 ||
        (+zone.slice(1, 3) === 14 && +zone.slice(4) !== 0))) || !Number.isFinite(Date.parse(value))) {
    fail(`Invalid ${label}: invalid calendar date`);
  }
  return new Date(value).toISOString();
}

function postsFromSnapshot(source, sha) {
  if (source == null) return new Map();
  let data;
  try { data = JSON.parse(source); } catch { fail(`Invalid posts snapshot at ${sha}: malformed JSON`); }
  if (!data || data.schemaVersion !== 1 || !Array.isArray(data.posts) || data.posts.length > 200 ||
      Object.keys(data).some(key => !['schemaVersion', 'posts'].includes(key))) {
    fail(`Invalid posts snapshot at ${sha}: expected schemaVersion 1 public posts`);
  }
  const posts = new Map();
  for (const post of data.posts) {
    if (!post || typeof post !== 'object' || Array.isArray(post) ||
        Object.keys(post).some(key => !POST_KEYS.includes(key)) ||
        typeof post.id !== 'string' || !UUID.test(post.id) ||
        !['blog', 'life'].includes(post.type) ||
        typeof post.title !== 'string' || !post.title.trim() || post.title.length > 120 ||
        typeof post.body !== 'string' || !post.body.trim() || post.body.length > 50000) {
      fail(`Invalid posts snapshot at ${sha}: invalid public article`);
    }
    const id = post.id.toLowerCase();
    if (posts.has(id)) fail(`Invalid posts snapshot at ${sha}: duplicate article ID`);
    for (const key of ['createdAt', 'updatedAt', 'publishedAt']) iso(post[key], `posts ${key} at ${sha}`);
    // Preserve the stored timestamps for comparison: a timestamp-only edit is an update.
    posts.set(id, Object.fromEntries(POST_KEYS.map(key => [key, key === 'id' ? id : post[key]])));
  }
  return posts;
}

function clean(source) { return (source || '').replace(/\r\n?/g, '\n').replace(/<!--[^]*?-->/g, '').trim(); }
function resumeSection(html) {
  // The owned source has one non-nested #resume section. No general HTML parser needed.
  const section = /<section\b(?=[^>]*\sid\s*=\s*(["'])resume\1)[^>]*>[^]*?<\/section\s*>/i.exec(clean(html));
  if (!section) return null;
  const classes = [...section[0].matchAll(/\sclass\s*=\s*(["'])([^"']*)\1/gi)]
    .flatMap(match => match[2].split(/\s+/));
  return classes.includes('resume-sheet') ? section[0] : null;
}

function resumeCss(html) {
  // Retain resume rules and their responsive contexts, not unrelated hero/art CSS.
  const css = [...clean(html).matchAll(/<style\b[^>]*>([^]*?)<\/style\s*>/gi)]
    .map(match => match[1]).join('\n').replace(/\/\*[^]*?\*\//g, '');
  const relevant = /\.(?:resume[\w-]*|profile-mark|project[\w-]*|awards-list|interest-tags|entry-toggle|text-link)\b/;
  const sectionClasses = new Set([...resumeSection(html).matchAll(/\sclass\s*=\s*(["'])([^"']*)\1/gi)]
    .flatMap(match => match[2].split(/\s+/)));
  function rules(source) {
    const result = [];
    let offset = 0;
    while (offset < source.length) {
      const open = source.indexOf('{', offset);
      if (open < 0) break;
      let depth = 1;
      let end = open + 1;
      for (; end < source.length && depth; end++) {
        if (source[end] === '{') depth++;
        else if (source[end] === '}') depth--;
      }
      if (depth) fail('Invalid legacy resume CSS: unbalanced rule');
      const selector = source.slice(offset, open).trim();
      const body = source.slice(open + 1, end - 1);
      if (/^@(?:media|supports|container|layer)\b/i.test(selector)) {
        const nested = rules(body);
        if (nested) result.push(`${selector}{${nested}}`);
      } else {
        // A life-only `.life-entry .entry-toggle` rule must not count as resume CSS.
        const selectors = selector.split(',').map(value => value.trim()).filter(value => relevant.test(value) &&
          [...value.matchAll(/\.([a-z_-][\w-]*)/gi)].every(match => sectionClasses.has(match[1])));
        if (selectors.length) result.push(`${selectors.join(',')}{${body.trim()}}`);
      }
      offset = end;
    }
    return result.join('\n');
  }
  return rules(css);
}

function resumeFromSnapshot(files) {
  if (files['resume.html'] != null) {
    // A placeholder without the professional sheet is not a published resume.
    if (!resumeSection(files['resume.html'])) return null;
    return { mode: 'standalone', value: `${clean(files['resume.html'])}\n${clean(files['resume.css']).replace(/\/\*[^]*?\*\//g, '').trim()}` };
  }
  const section = resumeSection(files['index.html']);
  return section ? { mode: 'legacy', value: `${section}\n${resumeCss(files['index.html'])}` } : null;
}

/** Pure extractor. Commits are complete relevant-file snapshots in mainline order. */
function extractHistory({ head, commits }) {
  if (typeof head !== 'string' || !SHA.test(head) || !Array.isArray(commits)) fail('Invalid history input');
  let previousPosts = new Map();
  let previousResume = null;
  let currentPosts = previousPosts;
  let currentResume = null;
  let publishedAt = null;
  let updatedAt = null;
  const events = [];
  const seen = new Set();
  for (const commit of commits) {
    if (!commit || typeof commit.sha !== 'string' || !SHA.test(commit.sha) || seen.has(commit.sha) ||
        !commit.files || typeof commit.files !== 'object' || Array.isArray(commit.files)) {
      fail('Invalid or duplicate commit snapshot');
    }
    seen.add(commit.sha);
    const at = iso(commit.at, `committer date at ${commit.sha}`);
    const files = commit.files;
    for (const name of PATHS) {
      if (files[name] != null && typeof files[name] !== 'string') fail(`Invalid snapshot file at ${commit.sha}`);
    }
    currentPosts = postsFromSnapshot(files['content/posts.json'], commit.sha);
    const add = (type, action, post) => events.push({
      id: `${commit.sha}-${type}-${post ? post.id : 'resume'}`, type, action,
      title: post ? post.title : '个人简历', postId: post ? post.id : null,
      at, commit: commit.sha, available: false
    });
    for (const id of [...new Set([...previousPosts.keys(), ...currentPosts.keys()])].sort()) {
      const before = previousPosts.get(id);
      const after = currentPosts.get(id);
      if (!before) add(after.type, 'published', after);
      else if (!after) add(before.type, 'deleted', before);
      else if (POST_KEYS.some(key => before[key] !== after[key])) add(after.type, 'updated', after);
    }
    currentResume = resumeFromSnapshot(files);
    if (currentResume && (!previousResume || currentResume.mode !== previousResume.mode || currentResume.value !== previousResume.value)) {
      const first = publishedAt === null;
      add('resume', first ? 'published' : 'updated', null);
      if (first) publishedAt = at;
      updatedAt = at;
    } else if (previousResume && !currentResume) add('resume', 'deleted', null);
    previousPosts = currentPosts;
    previousResume = currentResume;
  }
  for (const event of events) {
    if (event.type === 'resume') event.available = currentResume !== null;
    else {
      const current = currentPosts.get(event.postId);
      event.available = !!current;
      if (!event.available) event.title = event.type === 'blog' ? '已删除的文章' : '已删除的随笔';
    }
  }
  // Stable sort retains reverse mainline order on equal timestamps, including same-minute edits.
  events.reverse();
  events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { schemaVersion: 1, timeZone: 'Asia/Shanghai', generatedFrom: head,
    resume: { publishedAt, updatedAt }, events };
}

function gitReader(repo) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-history-'));
  const stdoutPath = path.join(temporary, 'stdout');
  const stderrPath = path.join(temporary, 'stderr');
  function git(args) {
    const out = fs.openSync(stdoutPath, 'w');
    const err = fs.openSync(stderrPath, 'w');
    let result;
    try {
      result = spawnSync('git', ['--no-pager', '--no-replace-objects', '-C', repo, ...args], {
        stdio: ['ignore', out, err], windowsHide: true, shell: false
      });
    } finally { fs.closeSync(out); fs.closeSync(err); }
    if (result.error) throw result.error;
    if (result.status !== 0) fail(`Git history read failed (${args[0]}): ${fs.readFileSync(stderrPath, 'utf8').trim()}`);
    return new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(stdoutPath));
  }
  function snapshot(sha) {
    const present = new Set(git(['ls-tree', '--name-only', '-z', sha, '--', ...PATHS]).split('\0').filter(Boolean));
    return Object.fromEntries(PATHS.map(name => [name, present.has(name) ? git(['show', `${sha}:${name}`]) : null]));
  }
  return { git, snapshot, close: () => fs.rmSync(temporary, { recursive: true, force: true }) };
}

function buildHistory(repo) {
  const reader = gitReader(repo);
  try {
    if (reader.git(['rev-parse', '--is-shallow-repository']).trim() !== 'false') {
      fail('Full public history is required; checkout with fetch-depth: 0');
    }
    const root = reader.git(['rev-parse', '--show-toplevel']).trim();
    if (path.resolve(root) !== path.resolve(repo)) fail('--repo must be the Git repository root');
    const head = reader.git(['rev-parse', '--verify', 'HEAD']).trim();
    if (!SHA.test(head)) fail('Invalid HEAD commit');
    // First-parent snapshots describe each publication on main. Feature-branch
    // intermediate states are not publications; merged content is compared at merge.
    const log = reader.git(['log', '--first-parent', '--reverse', '--format=%H%x00%cI', head, '--', ...PATHS]).trim();
    const commits = log ? log.split('\n').map(line => {
      const [sha, at] = line.split('\0');
      if (!SHA.test(sha)) fail('Invalid Git commit record');
      return { sha, at: at.trim(), files: reader.snapshot(sha) };
    }) : [];
    // Always validate the actual target HEAD, even when only workflow/history changed.
    if (!commits.length || commits[commits.length - 1].sha !== head) {
      commits.push({ sha: head, at: reader.git(['show', '-s', '--format=%cI', head]).trim(), files: reader.snapshot(head) });
    }
    return extractHistory({ head, commits });
  } finally { reader.close(); }
}

function stampResume(source, resume) {
  let result = source;
  const formatter = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  for (const [marker, key] of [['published', 'publishedAt'], ['updated', 'updatedAt']]) {
    const pattern = new RegExp(`<time\\b(?=[^>]*\\sdata-resume-${marker}(?:[\\s=>]))([^>]*)>[^]*?<\\/time\\s*>`, 'gi');
    let count = 0;
    result = result.replace(pattern, (_match, attributes) => {
      count++;
      // Keep source classes/ARIA labels; only datetime and displayed text are generated.
      const kept = attributes.replace(/\sdatetime\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      const at = resume[key];
      if (at === null) return `<time${kept}>暂无公开记录</time>`;
      const valid = iso(at, `resume ${key}`);
      const parts = Object.fromEntries(formatter.formatToParts(new Date(valid)).map(part => [part.type, part.value]));
      const label = `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}:${parts.second}（北京时间）`;
      return `<time${kept} datetime="${valid}">${label}</time>`;
    });
    if (count !== 1) fail(`Expected exactly one data-resume-${marker} time marker in staged resume`);
  }
  return result;
}

function cli(args) {
  const options = { '--repo': process.cwd(), '--output': null, '--stamp-resume': null };
  const used = new Set();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];
    if (!Object.hasOwn(options, key) || used.has(key) || !value || !path.isAbsolute(value)) {
      fail('Usage: node scripts/build-history.cjs [--repo ABS] [--output ABS] [--stamp-resume ABS]');
    }
    used.add(key);
    options[key] = value;
  }
  const output = options['--output'] || path.join(process.cwd(), 'content', 'history.json');
  if (path.resolve(output) === path.resolve(options['--repo'], 'content', 'posts.json')) fail('Refusing to overwrite public posts');
  if (options['--stamp-resume'] && path.resolve(options['--stamp-resume']) === path.resolve(options['--repo'], 'resume.html')) {
    fail('Resume stamping is allowed only on a separate staged artifact copy');
  }
  const history = buildHistory(options['--repo']);
  const stamped = options['--stamp-resume'] ? stampResume(fs.readFileSync(options['--stamp-resume'], 'utf8'), history.resume) : null;
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(history, null, 2)}\n`, 'utf8');
  if (stamped !== null) fs.writeFileSync(options['--stamp-resume'], stamped, 'utf8');
  process.stdout.write(`Built ${history.events.length} public history events from ${history.generatedFrom}\n`);
  return history;
}

module.exports = { extractHistory, buildHistory, stampResume, cli };
if (require.main === module) {
  try { cli(process.argv.slice(2)); } catch (error) {
    process.stderr.write(`History build failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
