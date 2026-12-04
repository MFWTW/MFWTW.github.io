'use strict';

// Run directly: node scripts/build-history.test.cjs (no child test-runner pipes).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractHistory, stampResume, cli } = require('./build-history.cjs');

const ID = 'f450bc1a-81ad-47ba-bf00-255e335d8854';
const OTHER = '4e20b0d1-514c-4a8a-8cf0-40c065135bea';
const sha = number => number.toString(16).padStart(40, '0');
const at = second => `2026-12-03T15:56:${String(second).padStart(2, '0')}+08:00`;
function post(overrides = {}) {
  return { id: ID, type: 'blog', title: '公开标题', body: 'SECRET_BODY_NEVER_IN_HISTORY',
    createdAt: '2020-01-02T00:00:00.000Z', updatedAt: '2020-01-02T00:00:00.000Z',
    publishedAt: '2020-01-02T00:00:00.000Z', ...overrides };
}
const data = posts => JSON.stringify({ schemaVersion: 1, posts });
function commit(number, posts = [], files = {}, time = at(number)) {
  return { sha: sha(number), at: time, author: 'SECRET_AUTHOR', email: 'secret@example.invalid',
    authorDate: '1999-01-01T00:00:00Z', files: { 'content/posts.json': data(posts), ...files } };
}
function history(commits, head = commits.at(-1)?.sha || sha(99)) { return extractHistory({ head, commits }); }
function legacy(sheet = '专业技能', outside = 'hero', css = '.resume-sheet{color:blue}') {
  return `<html><style>.hero{color:red}${css}</style><nav>${outside}</nav><section id="resume"><div class="resume-sheet">${sheet}</div></section><footer>${outside}</footer></html>`;
}
function standalone(sheet = '专业技能') {
  return `<html><section id="resume"><div class="resume-sheet">${sheet}</div></section></html>`;
}

test('empty initial snapshots produce no artificial records or build-clock dates', () => {
  assert.deepEqual(history([]), { schemaVersion: 1, timeZone: 'Asia/Shanghai', generatedFrom: sha(99),
    resume: { publishedAt: null, updatedAt: null }, events: [] });
  assert.equal(history([{ sha: sha(1), at: at(1), files: {} }, commit(2)]).events.length, 0);
});

test('create, body edit, title edit, delete, and re-publish are all retained', () => {
  const commits = [commit(1), commit(2, [post()]), commit(3, [post({ body: 'edited body' })]),
    commit(4, [post({ body: 'edited body', title: '新标题' })]), commit(5), commit(6, [post({ title: '再发布' })])];
  const result = history(commits);
  assert.deepEqual(result.events.map(event => event.action), ['published', 'deleted', 'updated', 'updated', 'published']);
  assert.deepEqual(result.events.map(event => event.commit), [6, 5, 4, 3, 2].map(sha));
  assert.equal(result.events[0].title, '再发布');
  assert.ok(result.events.every(event => event.available));
  assert.equal(result.events[0].id, `${sha(6)}-blog-${ID}`);
});

test('timestamp-only changes, including same-minute edits, are distinct real updates', () => {
  const result = history([commit(1, [post()]),
    commit(2, [post({ updatedAt: '2026-01-01T00:00:00.000Z' })], {}, at(2)),
    commit(3, [post({ updatedAt: '2026-01-01T00:00:01.000Z' })], {}, at(3))]);
  assert.deepEqual(result.events.map(event => event.action), ['updated', 'updated', 'published']);
  assert.deepEqual(result.events.map(event => event.at), ['2026-12-03T07:56:03.000Z', '2026-12-03T07:56:02.000Z', '2026-12-03T07:56:01.000Z']);
  assert.equal(new Set(result.events.map(event => event.id)).size, 3);
});

test('all historical updates survive beyond typical page or article-count limits', () => {
  const commits = Array.from({ length: 350 }, (_value, index) =>
    commit(index + 1, [post({ title: `Revision ${index}` })], {}, at(1)));
  const result = history(commits);
  assert.equal(result.events.length, 350);
  assert.equal(result.events[0].commit, sha(350));
  assert.equal(result.events.at(-1).commit, sha(1));
  assert.equal(result.events.at(-1).action, 'published');
});

test('category moves are updates and historical category links remain available by UUID', () => {
  const result = history([commit(1, [post()]), commit(2, [post({ type: 'life' })])]);
  assert.deepEqual(result.events.map(event => [event.type, event.action, event.available]),
    [['life', 'updated', true], ['blog', 'published', true]]);
  assert.ok(result.events.every(event => event.title === '公开标题'));
});

test('removed UUIDs have all historical titles redacted, no bodies or author identity leak', () => {
  const result = history([commit(1, [post(), post({ id: OTHER, type: 'life', title: 'REMOVED_LIFE_TITLE' })]), commit(2)]);
  assert.equal(result.events.length, 4);
  assert.ok(result.events.every(event => !event.available));
  assert.ok(result.events.every(event => event.title === (event.type === 'blog' ? '已删除的文章' : '已删除的随笔')));
  const serialized = JSON.stringify(result);
  for (const privateValue of ['公开标题', 'REMOVED_LIFE_TITLE', 'SECRET_BODY_NEVER_IN_HISTORY', 'SECRET_AUTHOR', 'secret@example.invalid', 'authorDate', 'body']) {
    assert.ok(!serialized.includes(privateValue), privateValue);
  }
});

test('event contract exposes exactly the approved metadata fields', () => {
  const result = history([commit(1, [post()])]);
  assert.deepEqual(Object.keys(result.events[0]).sort(),
    ['id', 'type', 'action', 'title', 'postId', 'at', 'commit', 'available'].sort());
  assert.deepEqual(Object.keys(result).sort(), ['schemaVersion', 'timeZone', 'generatedFrom', 'resume', 'events'].sort());
  assert.equal(result.events[0].at, '2026-12-03T07:56:01.000Z');
  assert.notEqual(result.events[0].at, post().publishedAt);
  assert.equal(result.generatedFrom, sha(1));
});

test('unchanged, reordered, or JSON-format-only snapshots do not manufacture post updates', () => {
  const first = post();
  const second = post({ id: OTHER, type: 'life' });
  const reordered = Object.fromEntries(Object.entries(first).reverse());
  const result = history([commit(1, [first, second]), commit(2, [second, reordered]),
    commit(3, [second, reordered], { 'content/history.json': '{"ignored":true}', '.github/workflows/pages.yml': 'ignored' })]);
  assert.equal(result.events.length, 2);
  assert.ok(result.events.every(event => event.commit === sha(1)));
  assert.equal(result.generatedFrom, sha(3));
});

test('IDs, sorting, time zone and equal-second tie ordering are deterministic', () => {
  const commits = [commit(1, [post(), post({ id: OTHER })], {}, at(10)),
    commit(2, [post({ title: 'two' }), post({ id: OTHER })], {}, at(10)),
    commit(3, [post({ title: 'three' }), post({ id: OTHER })], {}, at(9))];
  const result = history(commits);
  assert.equal(JSON.stringify(result), JSON.stringify(history(commits)));
  assert.equal(result.timeZone, 'Asia/Shanghai');
  assert.deepEqual(result.events.map(event => event.commit), [sha(2), sha(1), sha(1), sha(3)]);
  assert.equal(new Set(result.events.map(event => event.id)).size, 4);
});

test('placeholder resume without professional resume-sheet is not published', () => {
  const result = history([commit(1, [], { 'index.html': '<section id="resume"><p>Coming soon</p></section>' }),
    commit(2, [], { 'resume.html': '<section id="resume"><p>Coming soon</p></section>' })]);
  assert.deepEqual(result.resume, { publishedAt: null, updatedAt: null });
  assert.deepEqual(result.events, []);
});

test('legacy resume ignores art/navigation but records original professional sheet edits', () => {
  const result = history([commit(1, [], { 'index.html': legacy() }),
    commit(2, [], { 'index.html': legacy('专业技能', 'new navigation') }),
    commit(3, [], { 'index.html': legacy('专业技能与项目', 'new navigation') })]);
  assert.deepEqual(result.events.map(event => [event.type, event.action, event.commit]),
    [['resume', 'updated', sha(3)], ['resume', 'published', sha(1)]]);
  assert.deepEqual(result.resume, { publishedAt: '2026-12-03T07:56:01.000Z', updatedAt: '2026-12-03T07:56:03.000Z' });
});

test('legacy resume CSS and responsive breakpoint changes are meaningful', () => {
  const css = width => `@media(max-width:${width}px){.resume-sheet{display:block}.hero{color:green}}`;
  const result = history([commit(1, [], { 'index.html': legacy('专业技能', 'hero', css(600)) }),
    commit(2, [], { 'index.html': legacy('专业技能', 'hero', css(700)) }),
    commit(3, [], { 'index.html': legacy('专业技能', 'hero', css(700).replace('green', 'pink')) })]);
  assert.deepEqual(result.events.map(event => event.commit), [sha(2), sha(1)]);
});

test('unrelated CSS using shared resume class names is ignored in legacy snapshots', () => {
  const sheet = '<details class="resume-project"><summary><span class="entry-toggle">+</span></summary></details>';
  const result = history([commit(1, [], { 'index.html': legacy(sheet, 'hero', '.resume-sheet{color:red}.life-entry .entry-toggle{color:blue}') }),
    commit(2, [], { 'index.html': legacy(sheet, 'hero', '.resume-sheet{color:red}') })]);
  assert.equal(result.events.length, 1);
});

test('standalone CSS comment-only edits do not manufacture updates', () => {
  const files = { 'resume.html': standalone(), 'resume.css': '.resume-sheet{color:red}' };
  const result = history([commit(1, [], files), commit(2, [], { ...files, 'resume.css': '/* documentation only */.resume-sheet{color:red}' })]);
  assert.equal(result.events.length, 1);
});

test('standalone creation counts as update, later homepage changes do not, resume CSS does', () => {
  const files = { 'index.html': legacy(), 'resume.html': standalone(), 'resume.css': '.resume-sheet{color:red}' };
  const result = history([commit(1, [], { 'index.html': legacy() }), commit(2, [], files),
    commit(3, [], { ...files, 'index.html': legacy('Changed obsolete sheet', 'new art') }),
    commit(4, [], { ...files, 'resume.css': '.resume-sheet{color:blue}' }),
    commit(5, [], { ...files, 'resume.css': '.resume-sheet{color:blue}', 'resume.html': standalone('新增项目') })]);
  assert.deepEqual(result.events.map(event => event.commit), [sha(5), sha(4), sha(2), sha(1)]);
  assert.deepEqual(result.events.map(event => event.action), ['updated', 'updated', 'updated', 'published']);
  assert.ok(result.events.every(event => event.postId === null && event.available));
  assert.equal(result.events[0].id, `${sha(5)}-resume-resume`);
});

test('resume deletion removes links and later restoration retains first publication time', () => {
  const initial = commit(1, [], { 'resume.html': standalone() });
  const removed = history([initial, commit(2)]);
  assert.deepEqual(removed.events.map(event => event.action), ['deleted', 'published']);
  assert.ok(removed.events.every(event => !event.available));
  const restored = history([initial, commit(2), commit(3, [], { 'resume.html': standalone() })]);
  assert.equal(restored.events[0].action, 'updated');
  assert.equal(restored.resume.publishedAt, '2026-12-03T07:56:01.000Z');
  assert.equal(restored.resume.updatedAt, '2026-12-03T07:56:03.000Z');
});

test('malformed historical snapshots fail even if HEAD would otherwise be valid', () => {
  for (const malformed of ['{', '{}', '{"schemaVersion":2,"posts":[]}', '{"schemaVersion":1,"posts":null}',
    '{"schemaVersion":1,"posts":[],"drafts":[]}']) {
    assert.throws(() => history([commit(1, [], { 'content/posts.json': malformed }), commit(2, [post()])]), /Invalid posts snapshot/);
  }
  assert.throws(() => history([commit(1, [post(), post({ id: ID.toUpperCase() })])]), /duplicate article ID/);
});

test('strict UUID, type, title and body validation reject invalid public posts', () => {
  for (const invalid of [{ id: 'not-a-uuid' }, { id: ID.replace('-47ba-', '-17ba-') }, { type: 'draft' },
    { title: '' }, { title: ' ' }, { title: 'a'.repeat(121) }, { title: 1 },
    { body: '' }, { body: ' ' }, { body: 'a'.repeat(50001) }, { body: null }, { status: 'draft' }]) {
    assert.throws(() => history([commit(1, [post(invalid)])]), /Invalid posts snapshot/);
  }
  const title = '长'.repeat(120);
  assert.equal(history([commit(1, [post({ title })])]).events[0].title, title);
});

test('strict calendar dates reject parseable but impossible or timezone-less timestamps', () => {
  for (const value of ['2026-02-30T00:00:00Z', '2026-02-29T00:00:00Z', '2026-12-03', '2026-12-03T00:00:00',
    '2026-13-03T00:00:00Z', '2026-12-03T24:00:00Z', '2026-12-03T00:60:00Z', '2026-12-03T00:00:60Z',
    '2026-12-03T00:00:00+14:30', null]) {
    assert.throws(() => history([commit(1, [post({ updatedAt: value })])]), /Invalid posts updatedAt/);
    assert.throws(() => history([commit(1, [], {}, value)]), /Invalid committer date/);
  }
  assert.equal(history([commit(1, [post({ createdAt: '2024-02-29T00:00:00Z' })])]).events.length, 1);
});

test('invalid or duplicate commit identities are rejected', () => {
  assert.throws(() => extractHistory({ head: 'short', commits: [] }), /Invalid history input/);
  assert.throws(() => history([commit(1), commit(1)]), /Invalid or duplicate commit/);
});

test('staged resume timestamps are server-built Beijing time to seconds with no JavaScript', () => {
  const source = '<time class="date" data-resume-published datetime="old">old</time> / <time data-resume-updated="">old</time>';
  const output = stampResume(source, { publishedAt: '2026-12-03T13:11:37.000Z', updatedAt: '2026-12-04T08:37:25.000Z' });
  assert.ok(output.includes('datetime="2026-12-03T13:11:37.000Z">2026/12/03 21:11:37（北京时间）'));
  assert.ok(output.includes('datetime="2026-12-04T08:37:25.000Z">2026/12/04 16:37:25（北京时间）'));
  assert.ok(!output.includes('<script'));
  assert.ok(output.includes('<time class="date" data-resume-published'));
  assert.equal(stampResume(output, { publishedAt: '2026-12-03T13:11:37.000Z', updatedAt: '2026-12-04T08:37:25.000Z' }), output);
});

test('missing resume history has no bogus datetime and markers must be unambiguous', () => {
  const source = '<time data-resume-published>seed</time><time data-resume-updated>seed</time>';
  const output = stampResume(source, { publishedAt: null, updatedAt: null });
  assert.equal(output, '<time data-resume-published>暂无公开记录</time><time data-resume-updated>暂无公开记录</time>');
  assert.throws(() => stampResume('', { publishedAt: null, updatedAt: null }), /exactly one/);
  assert.throws(() => stampResume(source + source, { publishedAt: null, updatedAt: null }), /exactly one/);
});

test('CLI rejects ambiguous paths and never overwrites posts or source resume', () => {
  assert.throws(() => cli(['--unknown', '/tmp/output']), /Usage:/);
  assert.throws(() => cli(['--output', 'relative.json']), /Usage:/);
  assert.throws(() => cli(['--output']), /Usage:/);
  assert.throws(() => cli(['--repo', process.cwd(), '--output', path.join(process.cwd(), 'content', 'posts.json')]), /Refusing to overwrite/);
  assert.throws(() => cli(['--repo', process.cwd(), '--stamp-resume', path.join(process.cwd(), 'resume.html')]), /separate staged artifact/);
});

test('workflow uses full public history and an explicit static allowlist, not repository upload', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'pages.yml'), 'utf8');
  for (const action of ['checkout@v6', 'setup-node@v4', 'configure-pages@v5', 'upload-pages-artifact@v4', 'deploy-pages@v4']) {
    assert.ok(workflow.includes(`actions/${action}`));
  }
  assert.ok(workflow.includes('fetch-depth: 0'));
  assert.ok(workflow.includes('persist-credentials: false'));
  assert.ok(workflow.includes('cancel-in-progress: false'));
  assert.ok(workflow.includes('node-version: \'22\''));
  assert.ok(workflow.includes('node scripts/build-history.test.cjs'));
  assert.ok(workflow.includes('--stamp-resume "$PWD/_site/resume.html"'));
  assert.ok(workflow.includes('path: _site'));
  assert.ok(!/cp[^\n]*(?:-r|\.\/\*| \* )/.test(workflow));
  assert.ok(!/git (?:add|commit|push)/.test(workflow));
});
