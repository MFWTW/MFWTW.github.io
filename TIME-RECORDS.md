# 公开时间记录

博客、生活感悟列表及阅读页显示首次发布时间；修改过的文章另显示最近修改时间。简历显示首次公开及最近更新时间。时间统一为北京时间（Asia/Shanghai，UTC+8），精确到秒。

## 每次更新如何留档

`history.html` 读取构建时生成的 `content/history.json`。生成器沿公开仓库 `main` 的第一父提交链比较内容快照：

- 文章：比较 `content/posts.json`，记录发布、修改、分类移动、删除与重新发布。
- 简历：早期读取主页的真实简历区；独立页建立后，比较 `resume.html` 和 `resume.css`。不把单独修改主页插画等操作当作简历更新。
- 日志时间来自公开提交的 committer 时间，不使用构建时间、文件修改时间或浏览者时区。因此日志比文章页面的服务器发布时间晚几秒是正常的。
- 同分钟多次更新分别保留。生成器不以条数截断历史；页面每次显示 50 条，可以继续加载。
- 日志只输出类型、动作、时间、公开标题和提交标识，不输出作者、邮箱、历史正文或私有草稿。当前已删除文章的全部旧标题也会匿名化。删除公开文章不能抹去 Git 仓库自身的历史。

## 必须完成一次的发布设置

1. 打开仓库 `MFWTW/MFWTW.github.io` → **Settings → Pages**。
2. 将 **Build and deployment → Source** 从 **Deploy from a branch** 切换为 **GitHub Actions**。
3. 打开 **Actions → Deploy public Pages**，必要时点击 **Run workflow → main**。
4. 等待 build、deploy 两个任务成功后，访问 `/history.html`。简历页的时间由同一次构建写入静态 HTML，不需要 JavaScript。

此后站主编辑器发布博客或随笔产生的提交，以及提交到 main 的简历修改，都会自动重新生成完整日志。无需重新部署 Cloudflare Worker，不改变登录权限，也不发布私有草稿。

## 本地验证

```powershell
node scripts/build-history.test.cjs
node scripts/build-history.cjs --repo C:\absolute\public-repo --output C:\absolute\preview\content\history.json
```

可额外指定 `--stamp-resume C:\absolute\preview\resume.html`，但只允许更新单独的预览/构建副本，禁止覆盖仓库源简历。路径必须为绝对路径。构建要求完整 Git 历史（checkout 的 `fetch-depth: 0`）。

`.github/workflows/pages.yml` 只将明确列出的公开资源复制到 `_site`，再生成历史与简历时间；不会把 `.git`、测试、构建脚本、Worker、私钥或数据库导出上传为网站。构建产物不提交回 main，避免额外提交或递归构建。
