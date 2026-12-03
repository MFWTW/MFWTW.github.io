(function () {
  'use strict';
  const core = window.JournalCore;
  const $ = id => document.getElementById(id);
  const config = window.JOURNAL_CONFIG || {};
  const state = { base: '', token: '', expiresAt: '', posts: [], drafts: [], sha: null,
    current: null, draftVersion: null, source: 'new', dirty: false, busy: false, popup: null, nonce: '', timer: null, expiryTimer: null };
  const controls = ['login', 'save-connection', 'logout', 'new-post', 'refresh', 'collection'];
  function status(message, error = false) { $('status').textContent = message; $('status').dataset.error = String(error); }
  function updateControls() {
    for (const id of controls) $(id).disabled = state.busy;
    for (const button of document.querySelectorAll('#entry-list button')) button.disabled = state.busy || !state.token;
    $('editor-fields').disabled = state.busy || !state.token;
    $('delete-entry').disabled = !state.token || state.busy || state.source === 'new';
  }
  function dirty(value) { state.dirty = value; $('editing-state').textContent = (state.source === 'published' ? '已发布内容' : state.source === 'draft' ? '私密草稿' : '新的记录') + (value ? ' · 有未保存的修改' : ''); }
  function changed() { dirty(true); $('word-count').textContent = $('entry-body').value.length + ' / 50000 字符'; }
  function mayDiscard() { return !state.dirty || window.confirm('当前有未保存的修改。确定放弃这些修改吗？'); }
  function fill(post, source = 'new') {
    state.current = post ? { ...post } : { id: crypto.randomUUID(), type: 'blog', title: '', body: '' };
    state.source = source;
    state.draftVersion = state.drafts.find(draft => draft.id === state.current.id)?.version ?? null;
    $('entry-type').value = state.current.type;
    $('entry-title').value = state.current.title;
    $('entry-body').value = state.current.body;
    $('word-count').textContent = state.current.body.length + ' / 50000 字符';
    dirty(false); updateControls(); renderList();
  }
  function currentPost() {
    return { id: state.current.id, type: $('entry-type').value, title: $('entry-title').value.trim(), body: $('entry-body').value };
  }
  function expire() {
    state.token = ''; clearTimeout(state.expiryTimer);
    $('login-panel').hidden = false;
    $('session-label').textContent = '登录已失效';
    updateControls();
    status('登录已失效，请重新登录。当前编辑的文字仍保留在页面内，也可以先下载备份。', true);
  }
  async function api(path, method = 'GET', data) {
    if (!state.token) throw new Error('请先使用站主 GitHub 账号登录。');
    const response = await fetch(state.base + path, {
      method, credentials: 'omit', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + state.token, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(data === undefined ? {} : { body: JSON.stringify(data) })
    });
    let result;
    try { result = await response.json(); } catch (_) { throw new Error('服务返回了无法识别的响应，请检查 Worker 配置。'); }
    if (!response.ok) {
      if (response.status === 401) expire();
      const error = new Error(response.status === 409 ? '内容已发生变化。当前文字未丢失，请先下载备份，再刷新列表重新打开内容；不要覆盖其他页面的修改。' : result.error || '操作失败，请稍后重试。');
      error.status = response.status;
      throw error;
    }
    return result;
  }
  async function action(task) {
    if (state.busy) return;
    state.busy = true; updateControls();
    try { await task(); } catch (error) { status(error.message === 'Failed to fetch' ? '连接失败。请检查网络、Worker 地址和 PUBLIC_ORIGIN 配置；编辑中的文字仍在。' : error.message, true); }
    finally { state.busy = false; updateControls(); }
  }
  async function refresh() {
    const [published, drafts] = await Promise.all([api('/api/posts'), api('/api/drafts')]);
    state.posts = core.publishedPosts({ schemaVersion: 1, posts: published.posts });
    state.sha = published.sha;
    state.drafts = drafts.drafts;
    renderList();
  }
  function renderList() {
    const items = $('collection').value === 'drafts' ? state.drafts : state.posts;
    const source = $('collection').value === 'drafts' ? 'draft' : 'published';
    $('entry-list').replaceChildren();
    $('list-status').textContent = items.length ? `${items.length} 条${source === 'draft' ? '私密草稿' : '已发布内容'}` : source === 'draft' ? '还没有保存草稿。' : '还没有发布内容。';
    for (const post of [...items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))) {
      const li = document.createElement('li');
      const button = document.createElement('button'); button.type = 'button'; button.disabled = state.busy;
      button.setAttribute('aria-current', String(state.current?.id === post.id && state.source === source));
      const title = document.createElement('strong'); title.textContent = post.title || '未命名草稿';
      const meta = document.createElement('small'); meta.textContent = (post.type === 'life' ? '生活感悟' : '个人博客') + ' · ' + core.date(post.updatedAt);
      button.append(title, meta);
      button.addEventListener('click', () => { if (!state.busy && mayDiscard()) fill(post, source); });
      li.append(button); $('entry-list').append(li);
    }
  }
  function saveConnection() {
    if (state.token) throw new Error('请先退出登录，再切换 Worker 地址。');
    state.base = core.workerOrigin($('worker-url').value);
    try { localStorage.setItem('mfwtw-worker-origin', state.base); } catch (_) { /* Address can be entered again. */ }
    $('worker-url').value = state.base;
    $('connection-settings').open = false;
    status('已保存 Worker 地址。接下来使用 GitHub 站主账号登录。');
  }
  function stopPopup(close = false) {
    clearInterval(state.timer); state.timer = null;
    if (close && state.popup && !state.popup.closed) state.popup.close();
    state.popup = null; state.nonce = ''; $('login').disabled = state.busy;
  }
  $('save-connection').addEventListener('click', () => { try { saveConnection(); } catch (error) { status(error.message, true); } });
  $('login').addEventListener('click', () => {
    try {
      if (state.popup && !state.popup.closed) { state.popup.focus(); return; }
      saveConnection();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      state.nonce = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      // Open directly within the trusted click to avoid browser popup blocking.
      state.popup = window.open(state.base + '/auth/start?nonce=' + encodeURIComponent(state.nonce), 'mfwtw-github-login', 'popup,width=660,height=760');
      if (!state.popup) throw new Error('登录窗口被浏览器拦截，请允许此网站弹出窗口后重试。');
      $('login').disabled = true;
      status('请在 GitHub 窗口中完成授权，仅站主账号可以登录。');
      const started = Date.now();
      state.timer = setInterval(() => {
        if (!state.popup || state.popup.closed || Date.now() - started > 300000) {
          stopPopup(true); status('登录窗口已关闭或超时。若配置尚未完成，请按部署说明检查 Worker 和 GitHub App。');
        }
      }, 500);
    } catch (error) { stopPopup(true); status(error.message, true); }
  });
  window.addEventListener('message', event => {
    if (!state.popup || event.source !== state.popup || event.origin !== state.base ||
        !event.data || event.data.type !== 'mfwtw-auth' || event.data.nonce !== state.nonce) return;
    const data = event.data;
    stopPopup(true);
    if (data.error) { status(String(data.error), true); return; }
    if (typeof data.token !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(data.token) ||
        !Number.isFinite(Date.parse(data.expiresAt)) || Date.parse(data.expiresAt) <= Date.now()) {
      status('登录响应无效，请重新登录。', true); return;
    }
    state.token = data.token; state.expiresAt = data.expiresAt;
    clearTimeout(state.expiryTimer);
    state.expiryTimer = setTimeout(expire, Math.min(Date.parse(data.expiresAt) - Date.now(), 3600000));
    action(async () => {
      try {
        const me = await api('/api/me');
        if (me.login.toLowerCase() !== (config.ownerLogin || 'MFWTW').toLowerCase()) throw new Error('只有站主账号可以使用写作后台。');
        await refresh();
        $('login-panel').hidden = true; $('workspace').hidden = false;
        $('session-label').textContent = me.login + ' · 已登录';
        if (!state.current) fill(null);
        status('登录成功。草稿只有你能读取；点击发布后，内容将进入公共仓库。');
      } catch (error) {
        // An unverified or partially initialized session must not trap the login UI.
        // Keep existing text on re-authentication failure, but allow a fresh retry.
        expire();
        throw error;
      }
    });
  });
  $('logout').addEventListener('click', () => {
    if (!mayDiscard()) return;
    action(async () => {
      // Do not report logout success unless the server has revoked the session.
      await api('/api/logout', 'POST', {});
      state.token = ''; clearTimeout(state.expiryTimer); state.posts = []; state.drafts = []; state.sha = null;
      fill(null); $('workspace').hidden = true; $('login-panel').hidden = false;
      status('已退出登录，当前会话已在服务器撤销。');
    });
  });
  $('new-post').addEventListener('click', () => { if (!state.busy && mayDiscard()) { fill(null); $('entry-title').focus(); } });
  $('collection').addEventListener('change', renderList);
  $('refresh').addEventListener('click', () => action(async () => {
    // A changed base SHA must not silently authorize overwriting an old open editor.
    if (!mayDiscard()) return;
    await refresh(); fill(null);
    status('列表已刷新，请重新打开需要编辑的内容。');
  }));
  for (const id of ['entry-type', 'entry-title', 'entry-body']) $(id).addEventListener('input', changed);
  $('save-draft').addEventListener('click', () => action(async () => {
    const { draft } = await api('/api/drafts', 'POST', { post: currentPost(), version: state.draftVersion });
    state.drafts = state.drafts.filter(item => item.id !== draft.id).concat(draft);
    state.draftVersion = draft.version; state.current = { ...draft }; state.source = 'draft';
    $('collection').value = 'drafts'; dirty(false); renderList();
    status('私密草稿已保存到 Cloudflare，访客无法读取。');
  }));
  $('editor').addEventListener('submit', event => {
    event.preventDefault();
    action(async () => {
      const post = currentPost();
      if (!post.title || !post.body.trim()) throw new Error('发布前请填写标题和正文。');
      if (!window.confirm('确定发布到公开网站吗？发布内容会进入公共 GitHub 仓库及其历史记录。')) return;
      const draftVersion = state.draftVersion;
      const result = await api('/api/posts', 'POST', { post, baseSha: state.sha });
      state.posts = core.publishedPosts({ schemaVersion: 1, posts: result.posts }); state.sha = result.sha;
      state.current = result.post; state.source = 'published'; dirty(false);
      let draftNotice = '';
      if (draftVersion !== null) {
        try {
          await api('/api/drafts/' + post.id, 'DELETE', { version: draftVersion });
          state.drafts = state.drafts.filter(item => item.id !== post.id); state.draftVersion = null;
        } catch (_) { draftNotice = ' 对应私密草稿未删除（可能有新修改），可稍后处理。'; }
      }
      $('collection').value = 'published'; renderList();
      status('已提交到 GitHub。网站更新通常需要等待 Pages 部署完成，请稍后到公开页面查看。' + draftNotice);
    });
  });
  $('delete-entry').addEventListener('click', () => action(async () => {
    if (!state.current || state.source === 'new') return;
    const isDraft = state.source === 'draft';
    if (!window.confirm(isDraft ? '确定删除这份私密草稿吗？删除后无法从本站恢复。' : '确定删除这篇已发布内容吗？公开页面将在部署后移除，但 Git 历史仍保留内容。')) return;
    if (isDraft) {
      await api('/api/drafts/' + state.current.id, 'DELETE', { version: state.draftVersion });
      state.drafts = state.drafts.filter(item => item.id !== state.current.id);
    } else {
      const result = await api('/api/posts/' + state.current.id, 'DELETE', { baseSha: state.sha });
      state.posts = core.publishedPosts({ schemaVersion: 1, posts: result.posts }); state.sha = result.sha;
    }
    fill(null); status(isDraft ? '私密草稿已删除。已发布的同名内容不受影响。' : '删除已提交。公开页面将在 GitHub Pages 部署后更新；私密草稿不受影响。');
  }));
  $('export').addEventListener('click', () => {
    const title = $('entry-title').value || '未命名手记';
    const url = URL.createObjectURL(new Blob([title + '\n\n' + $('entry-body').value], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url;
    link.download = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 80) + '.txt'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  window.addEventListener('beforeunload', event => { if (state.dirty) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault(); if (state.token && !state.busy) $('save-draft').click(); else status('请先登录后保存草稿。');
    }
  });
  try {
    const saved = config.workerBaseUrl || localStorage.getItem('mfwtw-worker-origin') || '';
    if (saved) { state.base = core.workerOrigin(saved); $('worker-url').value = state.base; }
  } catch (_) { /* Invalid/stale settings must never start a login automatically. */ }
  $('connection-settings').open = !state.base;
  updateControls();
})();
