(function () {
  'use strict';
  const { ID, dateTime } = window.JournalCore;
  const list = document.querySelector('[data-history-list]');
  if (!list) return;
  const status = document.querySelector('[data-history-status]');
  const count = document.querySelector('[data-history-count]');
  const more = document.querySelector('[data-history-more]');
  const buttons = [...document.querySelectorAll('[data-history-filter]')];
  const types = ['blog', 'life', 'resume'];
  const labels = { blog: '个人博客', life: '生活感悟', resume: '简历' };
  const actions = { published: '发布', updated: '更新', deleted: '删除' };
  const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
  const params = new URLSearchParams(location.search);
  let type = types.includes(params.get('type')) ? params.get('type') : 'all';
  let postId = ID.test(params.get('post') || '') ? params.get('post').toLowerCase() : '';
  let events = [];
  let limit = 50;
  let loaded = false;
  const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
  const text = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = value;
    return node;
  };
  function validate(data) {
    if (!data || data.schemaVersion !== 1 || data.timeZone !== 'Asia/Shanghai' ||
        !SHA.test(data.generatedFrom) || !Array.isArray(data.events) || !data.resume ||
        !['publishedAt', 'updatedAt'].every(key => data.resume[key] === null || iso(data.resume[key]))) throw Error('Invalid history');
    const seen = new Set();
    for (const event of data.events) {
      if (!event || !types.includes(event.type) || !Object.hasOwn(actions, event.action) ||
          !SHA.test(event.commit) || !iso(event.at) || typeof event.available !== 'boolean' ||
          typeof event.title !== 'string' || !event.title.trim() || event.title.length > 120 ||
          (event.type === 'resume' ? event.postId !== null : typeof event.postId !== 'string' || !ID.test(event.postId)) ||
          event.id !== event.commit + '-' + event.type + '-' + (event.postId || 'resume') || seen.has(event.id)) throw Error('Invalid history');
      seen.add(event.id);
    }
    return [...data.events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }
  function render() {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.historyFilter === type && !postId));
    list.replaceChildren();
    if (!loaded) { more.hidden = true; return; }
    const selected = events.filter(event => (type === 'all' || event.type === type) && (!postId || event.postId === postId));
    for (const event of selected.slice(0, limit)) {
      const item = document.createElement('li');
      item.className = 'history-event';
      item.dataset.eventId = event.id;
      const meta = document.createElement('div');
      meta.className = 'history-event-meta';
      const time = text('time', '', dateTime(event.at));
      time.dateTime = event.at;
      meta.append(time, text('span', 'history-badge', labels[event.type] + ' · ' + actions[event.action]));
      const title = text('h3', '', '');
      if (event.available) {
        const link = text('a', '', event.title);
        link.href = event.type === 'resume' ? 'resume.html' : 'post.html?id=' + encodeURIComponent(event.postId);
        title.append(link);
      } else {
        title.textContent = event.type === 'resume' ? event.title : (event.type === 'blog' ? '已删除的文章' : '已删除的随笔');
      }
      item.append(meta, title);
      list.append(item);
    }
    const shown = Math.min(limit, selected.length);
    count.textContent = selected.length ? `共 ${selected.length} 条记录，已显示 ${shown} 条。` : '';
    status.textContent = selected.length ? (postId ? '这篇手记的每次公开更新。' : '按时间从近到远排列。') : '这里暂时没有相应的公开更新记录。';
    more.hidden = shown >= selected.length;
  }
  for (const button of buttons) button.addEventListener('click', () => {
    type = button.dataset.historyFilter;
    postId = '';
    limit = 50;
    const url = new URL(location.href);
    url.searchParams.delete('post');
    if (type === 'all') url.searchParams.delete('type');
    else url.searchParams.set('type', type);
    history.replaceState(null, '', url);
    render();
  });
  more.addEventListener('click', () => { limit += 50; render(); });
  render();
  fetch('content/history.json', { cache: 'no-store', credentials: 'omit' })
    .then(response => { if (!response.ok) throw Error('History unavailable'); return response.json(); })
    .then(data => { events = validate(data); loaded = true; render(); })
    .catch(() => {
      list.replaceChildren();
      count.textContent = '';
      more.hidden = true;
      status.textContent = '更新日志暂时无法加载，可能正在部署。请稍后刷新；原有文章和简历仍可正常查看。';
    });
})();
