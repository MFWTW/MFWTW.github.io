(function () {
  'use strict';
  const { publishedPosts, dateTime, excerpt, ID } = window.JournalCore;
  const list = document.querySelector('[data-post-list]');
  const reader = document.querySelector('[data-post-reader]');
  if (!list && !reader) return;
  const status = document.querySelector('[data-post-status]');
  const text = (tag, className, value) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value;
    return element;
  };
  function timestamps(post) {
    const meta = text('div', 'post-date', '发布于 ');
    const published = text('time', '', dateTime(post.publishedAt));
    published.dateTime = post.publishedAt;
    meta.append(published);
    if (post.updatedAt !== post.publishedAt) {
      const updated = text('time', '', dateTime(post.updatedAt));
      updated.dateTime = post.updatedAt;
      meta.append(text('span', 'time-divider', ' · 更新于 '), updated);
    }
    return meta;
  }
  async function load() {
    try {
      const response = await fetch('content/posts.json', { cache: 'no-store', credentials: 'omit' });
      if (!response.ok) throw new Error('读取失败');
      const posts = publishedPosts(await response.json());
      if (list) {
        const entries = posts.filter(post => post.type === list.dataset.postList);
        list.replaceChildren();
        for (const post of entries) {
          const article = document.createElement('article');
          article.className = 'post-card';
          const link = document.createElement('a');
          link.href = 'post.html?id=' + encodeURIComponent(post.id);
          link.append(text('h3', '', post.title));
          article.append(timestamps(post), link, text('p', 'post-excerpt', excerpt(post.body)), text('span', 'post-read', '阅读全文 →'));
          list.append(article);
        }
        status.textContent = entries.length ? `已发布 ${entries.length} 篇${list.dataset.postList === 'blog' ? '文章' : '随笔'}。` : '还没有发布内容。新的记录会出现在这里。';
        const prompts = document.querySelector('[data-writing-prompts]');
        if (prompts) prompts.hidden = entries.length > 0;
      } else {
        const id = (new URLSearchParams(location.search).get('id') || '').toLowerCase();
        const post = ID.test(id) ? posts.find(item => item.id === id) : undefined;
        if (!post) {
          status.textContent = '这篇内容不存在、已被删除，或尚未完成网站部署。请返回列表稍后重试。';
          return;
        }
        document.title = post.title + ' · MFWTW';
        document.body.classList.toggle('life-page', post.type === 'life');
        document.querySelector('[data-reader-title]').textContent = post.title;
        document.querySelector('[data-reader-date]').replaceChildren(...timestamps(post).childNodes);
        const historyLink = document.querySelector('[data-reader-history]');
        if (historyLink) historyLink.href = 'history.html?post=' + encodeURIComponent(post.id);
        document.querySelector('[data-reader-body]').textContent = post.body;
        const back = document.querySelector('[data-reader-back]');
        back.href = post.type === 'life' ? 'life.html' : 'blog.html';
        back.textContent = post.type === 'life' ? '← 返回生活感悟' : '← 返回个人博客';
        for (const a of document.querySelectorAll('header nav a')) {
          if (a.getAttribute('href') === back.getAttribute('href')) a.setAttribute('aria-current', 'page');
        }
        status.hidden = true;
        reader.hidden = false;
      }
    } catch (_) {
      status.textContent = '文章暂时无法加载，请检查网络后刷新页面。';
    }
  }
  load();
})();
