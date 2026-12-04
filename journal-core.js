/* Shared, dependency-free validation. All article content is rendered as text, never HTML. */
(function (root) {
  'use strict';
  const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function workerOrigin(value) {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/i.test(url.hostname) ||
        !['', '/'].includes(url.pathname) || url.search || url.hash) {
      throw new Error('请输入 Cloudflare 分配的完整 HTTPS Worker 地址，例如 https://journal.your-account.workers.dev，不要附加路径。');
    }
    return url.origin;
  }
  function publishedPosts(value) {
    if (!value || value.schemaVersion !== 1 || !Array.isArray(value.posts) || value.posts.length > 200) {
      throw new Error('文章数据格式不正确。');
    }
    const seen = new Set();
    return value.posts.map(post => {
      if (!post || typeof post.id !== 'string' || !ID.test(post.id) || seen.has(post.id.toLowerCase()) || !['blog', 'life'].includes(post.type) ||
          typeof post.title !== 'string' || !post.title.trim() || post.title.length > 120 ||
          typeof post.body !== 'string' || !post.body.trim() || post.body.length > 50000 ||
          !['createdAt', 'updatedAt', 'publishedAt'].every(key => typeof post[key] === 'string' && Number.isFinite(Date.parse(post[key])))) {
        throw new Error('文章数据格式不正确。');
      }
      seen.add(post.id.toLowerCase());
      return { id: post.id.toLowerCase(), type: post.type, title: post.title, body: post.body,
        createdAt: post.createdAt, updatedAt: post.updatedAt, publishedAt: post.publishedAt };
    }).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  }
  function date(value) {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }) : '';
  }
  function dateTime(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).format(d) : '';
  }
  function excerpt(body) { return body.replace(/\s+/g, ' ').trim().slice(0, 110); }
  const api = Object.freeze({ ID, workerOrigin, publishedPosts, date, dateTime, excerpt });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JournalCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
