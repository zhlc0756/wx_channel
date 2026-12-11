const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

function video(id, type = 'media', extra = {}) {
  return { id, type, title: id, url: 'https://example.test/' + id, key: '123', ...extra };
}

function loadBatch(pathname = '/web/pages/profile', progressReplies) {
  const requests = [];
  const tips = [];
  let poll;
  let submittedCount = 0;
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    location: { pathname, href: 'https://channels.weixin.qq.com' + pathname, origin: 'https://channels.weixin.qq.com' },
    navigator: { userAgent: 'batch-test' },
    document: { getElementById() { return null; } },
    __wx_log(tip) { tips.push(tip); },
    setTimeout(fn, delay) { if (delay === 100) queueMicrotask(fn); return 1; },
    setInterval(fn) { assert.ok(progressReplies, 'completed downloads should not start polling'); poll = fn; return 1; },
    clearInterval() {},
    async fetch(url, options) {
      if (url.endsWith('/batch_start')) {
        const body = JSON.parse(options.body);
        requests.push(body);
        submittedCount = body.videos.length;
        return { ok: true, async json() { return { success: true, data: { concurrency: 5 } }; } };
      }
      if (url.endsWith('/batch_cancel')) return { ok: true };
      assert.ok(url.endsWith('/batch_progress'), 'unexpected API: ' + url);
      if (progressReplies) {
        const data = progressReplies.shift();
        assert.ok(data, 'unexpected extra progress request');
        return { ok: true, async json() { return { success: true, data }; } };
      }
      return { ok: true, async json() { return { success: true, data: { total: submittedCount, done: submittedCount } }; } };
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'batch_download.js'), 'utf8'), sandbox);
  return { manager: sandbox.__wx_batch_download_manager__, sandbox, requests, tips, poll: () => poll() };
}

test('batch start and immediate completion produce visible action and result logs', async () => {
  const { manager, sandbox, tips } = loadBatch();
  manager.setVideos([video('log-video')]);
  manager.toggleSelect('log-video', true);
  await sandbox.__batch_download_selected__();
  for (const text of ['开始批量下载', '批量下载已启动', '批量下载完成: 成功 1 个, 失败 0 个']) {
    assert.equal(tips.filter(tip => tip.level === 'info' && tip.msg.includes(text)).length, 1, text);
  }
});

test('batch polling completion and cancellation remain visible', async () => {
  for (const cancel of [false, true]) {
    const fixture = loadBatch('/web/pages/profile', [{ total: 1, done: 0, running: 1 }, { total: 1, done: 1, failed: 0, running: 0 }]);
    fixture.manager.setVideos([video('log-video')]);
    fixture.manager.toggleSelect('log-video', true);
    await fixture.sandbox.__batch_download_selected__();
    if (cancel) fixture.sandbox.__cancel_batch_download__();
    await fixture.poll();
    const result = cancel ? '批量下载已取消' : '批量下载完成';
    assert.equal(fixture.tips.filter(tip => tip.level === 'info' && tip.msg.includes(result)).length, 1);
    if (cancel) assert.ok(fixture.tips.some(tip => tip.level === 'info' && tip.msg.includes('正在取消下载')));
  }
});

const ids = items => Array.from(items, item => item.id);

test('profile batch download defaults to videos and separates live replays', () => {
  const { manager } = loadBatch();
  manager.setVideos([video('replay', 'live_replay'), video('short'), video('legacy', 'media', { type: undefined }), video('live', 'live')]);
  assert.equal(manager.activeTab, 'video');
  assert.deepEqual(ids(manager.getCurrentPageVideos()), ['short', 'legacy']);
  assert.equal(manager.setActiveTab('live_replay'), true);
  assert.deepEqual(ids(manager.getCurrentPageVideos()), ['replay']);
});

test('tab pagination and select-all use only the current category and preserve selections', () => {
  const { manager } = loadBatch();
  manager.pageSize = 2;
  manager.setVideos([video('v1'), video('r1', 'live_replay'), video('v2'), video('r2', 'live_replay'), video('v3')]);
  assert.equal(manager.getTotalPages(), 2);
  manager.currentPage = 2;
  manager.selectAllCurrentPage(true);
  assert.deepEqual(ids(manager.getSelectedVideos()), ['v3']);
  manager.setActiveTab('live_replay');
  assert.equal(manager.currentPage, 1);
  assert.equal(manager.getTotalPages(), 1);
  assert.deepEqual(ids(manager.getSelectedVideos()), []);
  manager.selectAllCurrentPage(true);
  assert.deepEqual(ids(manager.getSelectedVideos()), ['r1', 'r2']);
  manager.setActiveTab('video');
  assert.deepEqual(ids(manager.getSelectedVideos()), ['v3']);
  manager.selectAllCurrentPage(true);
  manager.selectAllCurrentPage(false);
  assert.deepEqual(ids(manager.getSelectedVideos()), ['v3']);
});

test('newly collected entries update categories without switching tabs or losing selections', () => {
  const { manager } = loadBatch();
  manager.setVideos([video('v1'), video('r1', 'live_replay')]);
  manager.toggleSelect('v1', true);
  assert.equal(manager.appendVideos([video('r2', 'live_replay'), video('v2'), video('r1', 'live_replay')]), 2);
  assert.equal(manager.activeTab, 'video');
  assert.deepEqual(ids(manager.getCurrentPageVideos()), ['v1', 'v2']);
  assert.deepEqual(ids(manager.getSelectedVideos()), ['v1']);
  assert.equal(manager.getVideosForTab('live_replay').length, 2);
});

test('clearing a category preserves the other category and its selections', () => {
  const { manager } = loadBatch();
  manager.setVideos([video('v1'), video('r1', 'live_replay')]);
  manager.toggleSelect('v1', true);
  manager.toggleSelect('r1', true);
  manager.clearCurrentTab();
  assert.deepEqual(ids(manager.videos), ['r1']);
  assert.deepEqual(ids(manager.getSelectedVideos()), []);
  assert.equal(manager.currentPage, 1);
  assert.equal(manager.getTotalPages(), 1);
  manager.setActiveTab('live_replay');
  assert.deepEqual(ids(manager.getSelectedVideos()), ['r1']);
});

test('empty video category stays empty until the user chooses live replays', () => {
  const { manager } = loadBatch();
  manager.setVideos([video('r1', 'live_replay')]);
  assert.deepEqual(ids(manager.getCurrentPageVideos()), []);
  assert.equal(manager.getTotalPages(), 1);
  manager.setActiveTab('live_replay');
  assert.deepEqual(ids(manager.getCurrentPageVideos()), ['r1']);
  manager.isDownloading = true;
  assert.equal(manager.setActiveTab('video'), false);
  assert.equal(manager.activeTab, 'live_replay');
});

test('closing and reopening a running replay download preserves its view and selections', () => {
  const { manager, sandbox } = loadBatch();
  manager.pageSize = 1;
  manager.setVideos([video('v1'), video('r1', 'live_replay'), video('r2', 'live_replay')], 'Original profile');
  manager.setActiveTab('live_replay');
  manager.currentPage = 2;
  manager.toggleSelect('r2', true);
  manager.isDownloading = true;
  manager.isVisible = true;
  const ui = { style: {}, removed: false, remove() { this.removed = true; } };
  sandbox.document.getElementById = id => id === 'wx-batch-download-ui' && !ui.removed ? ui : null;

  sandbox.__close_batch_download_ui__();
  assert.equal(manager.isVisible, false);
  assert.equal(ui.removed, false, 'running download must retain its progress controls');
  assert.equal(ui.style.display, 'none');
  sandbox.__show_batch_download_ui__([video('v1'), video('r1', 'live_replay'), video('r2', 'live_replay'), video('r3', 'live_replay')], 'Original profile');
  assert.equal(manager.isVisible, true);
  assert.equal(ui.style.display, '');
  assert.equal(manager.isDownloading, true);
  assert.equal(manager.activeTab, 'live_replay');
  assert.equal(manager.currentPage, 2);
  assert.equal(manager.title, 'Original profile');
  assert.deepEqual(ids(manager.getSelectedVideos()), ['r2']);
  assert.deepEqual(ids(manager.getVideosForTab('live_replay')), ['r1', 'r2', 'r3'], 'reopen includes entries collected while hidden');
  assert.equal(manager.setActiveTab('video'), false);

  manager.isDownloading = false;
  assert.equal(manager.setActiveTab('video'), true);
  sandbox.__close_batch_download_ui__();
  assert.equal(ui.removed, true, 'completed dialog closes normally');
  manager.setVideos([video('new')]);
  assert.equal(manager.activeTab, 'video');
  assert.equal(manager.currentPage, 1);
  assert.deepEqual(ids(manager.getSelectedVideos()), []);
});

test('home and likes pages keep their existing combined list', () => {
  for (const pathname of ['/web/pages/home', '/web/pages/account/like']) {
    const { manager } = loadBatch(pathname);
    manager.setVideos([video('v1'), video('r1', 'live_replay')]);
    assert.equal(manager.activeTab, 'all');
    assert.deepEqual(ids(manager.getCurrentPageVideos()), ['v1', 'r1']);
  }
});

test('select-all skips entries that cannot be downloaded', () => {
  const { manager } = loadBatch('/web/pages/home');
  manager.setVideos([video('v1'), video('blocked', 'media', { canDownload: false }), video('live', 'live')]);
  manager.selectAllCurrentPage(true);
  assert.deepEqual(ids(manager.getSelectedVideos()), ['v1']);
});

test('batch API receives only selections in the active tab', async () => {
  const { manager, sandbox, requests } = loadBatch();
  manager.setVideos([video('v1', 'media', {
    metricsSource: 'wechat_dom',
    metricsObservedAt: '2026-11-12T00:00:00.000Z',
    likeCount: 7,
    commentCount: 2,
    favCount: 3,
    forwardCount: 4
  }), video('r1', 'live_replay')]);
  manager.toggleSelect('v1', true);
  manager.toggleSelect('r1', true);
  await sandbox.__batch_download_selected__();
  assert.deepEqual(ids(requests[0].videos), ['v1']);
  assert.equal(requests[0].videos[0].metricsSource, 'wechat_dom');
  assert.deepEqual(requests[0].videos[0].metricValues, {
    likeCount: 7,
    commentCount: 2,
    favCount: 3,
    forwardCount: 4
  });
  assert.equal(manager.isDownloading, false);
  manager.setActiveTab('live_replay');
  await sandbox.__batch_download_selected__();
  assert.deepEqual(ids(requests[1].videos), ['r1']);
  assert.equal(manager.isDownloading, false);
});

// ==================== 页面点选：卡片与视频数据的匹配 ====================

test('page pick matches covers regardless of scheme and query', () => {
  const { sandbox } = loadBatch();
  const videos = [{
    id: 'v1',
    title: '荒山改造第三天',
    thumbUrl: 'https://finder.video.qq.com/251/cover.jpg?x=1&y=2',
  }];
  const matched = sandbox.__wx_page_pick_match__(
    [{ title: '', cover: 'http://finder.video.qq.com/251/cover.jpg' }],
    videos,
  );
  assert.deepEqual(Array.from(matched), ['v1']);
});

test('page pick matches truncated titles by prefix', () => {
  const { sandbox } = loadBatch();
  const videos = [{ id: 'v1', title: '从四川达州到贵州铜仁全程800多公里来见我远在贵州的好哥们' }];
  const matched = sandbox.__wx_page_pick_match__(
    [{ title: '从四川达州到贵州铜仁全程800多公里来见我远在贵州的好哥们…', cover: '' }],
    videos,
  );
  assert.deepEqual(Array.from(matched), ['v1']);
});

test('page pick refuses ambiguous titles instead of guessing', () => {
  const { sandbox } = loadBatch();
  const videos = [
    { id: 'v1', title: '荒山改造第三天修桥记录' },
    { id: 'v2', title: '荒山改造第三天修路记录' },
  ];
  const matched = sandbox.__wx_page_pick_match__([{ title: '荒山改造第三天修', cover: '' }], videos);
  assert.deepEqual(Array.from(matched), ['']);
});

test('page pick never assigns one video to two cards', () => {
  const { sandbox } = loadBatch();
  const videos = [{ id: 'v1', title: '同一个标题的短视频内容', thumbUrl: 'https://a.test/c.jpg' }];
  const matched = sandbox.__wx_page_pick_match__([
    { title: '同一个标题的短视频内容', cover: 'https://a.test/c.jpg' },
    { title: '同一个标题的短视频内容', cover: 'https://a.test/c.jpg' },
  ], videos);
  assert.deepEqual(Array.from(matched), ['v1', '']);
});

test('page pick leaves unknown cards unselected', () => {
  const { sandbox } = loadBatch();
  const matched = sandbox.__wx_page_pick_match__([{ title: '完全无关的标题内容', cover: 'https://x.test/z.jpg' }], [
    { id: 'v1', title: '另一个视频', thumbUrl: 'https://a.test/c.jpg' },
  ]);
  assert.deepEqual(Array.from(matched), ['']);
});
