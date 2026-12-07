const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMockDOM() {
  const byId = new Map();
  const listeners = new Map();

  function makeNode(tag) {
    const node = {
      tagName: tag.toUpperCase(),
      id: '',
      type: '',
      title: '',
      value: '',
      disabled: false,
      style: { cssText: '' },
      attrs: Object.create(null),
      children: [],
      parent: null,
      onclick: null,
      _text: '',
      get textContent() {
        if (this.children.length === 0) return this._text;
        return this._text + this.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        this._text = String(v == null ? '' : v);
        this.children = [];
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
        if (k === 'id') {
          this.id = String(v);
          byId.set(this.id, this);
        }
      },
      getAttribute(k) {
        return this.attrs[k] || '';
      },
      appendChild(child) {
        child.parent = this;
        if (child.id) byId.set(child.id, child);
        this.children.push(child);
        return child;
      },
      remove() {
        if (this.id) byId.delete(this.id);
        if (this.parent) {
          const i = this.parent.children.indexOf(this);
          if (i >= 0) this.parent.children.splice(i, 1);
        }
      },
      select() {},
      findAll(predicate, acc = []) {
        if (predicate(this)) acc.push(this);
        for (const c of this.children) c.findAll(predicate, acc);
        return acc;
      }
    };
    return node;
  }

  const body = makeNode('body');
  const document = {
    body,
    head: makeNode('head'),
    createElement(tag) { return makeNode(tag); },
    getElementById(id) {
      if (byId.has(id)) return byId.get(id);
      const found = body.findAll((n) => n.id === id);
      return found[0] || null;
    },
    querySelector() { return null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      const list = listeners.get(evt.type) || [];
      for (const fn of list) fn(evt);
    }
  };
  return { document, body };
}

function loadSandbox(fetchImpl) {
  const { document } = createMockDOM();
  const intervals = [];
  const cleared = [];
  const logs = [];

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    window: { __WX_LOCAL_TOKEN__: 'local-tok-123' },
    document,
    location: {
      href: 'https://channels.weixin.qq.com/web/pages/feed',
      origin: 'https://channels.weixin.qq.com'
    },
    navigator: {
      userAgent: 'TestUA',
      clipboard: {
        copied: '',
        async writeText(txt) { this.copied = txt; }
      }
    },
    Date,
    Math,
    Number,
    Boolean,
    String,
    Object,
    Array,
    JSON,
    URL,
    encodeURIComponent,
    setTimeout,
    clearTimeout,
    setInterval(fn, ms) {
      const id = intervals.length + 1;
      intervals.push({ id, fn, ms, active: true });
      return id;
    },
    clearInterval(id) {
      cleared.push(id);
      const item = intervals.find((x) => x.id === id);
      if (item) item.active = false;
    },
    fetch: fetchImpl,
    alert(msg) { throw new Error('unexpected alert: ' + msg); },
    __wx_log(entry) { logs.push(entry); },
    __wx_channels_store__: { profile: null }
  };

  const file = path.resolve(__dirname, 'download.js');
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: 'download.js' });
  return { sandbox, document, intervals, cleared, logs };
}

test('single video progress overlay renders progress, decrypting, complete path, and open_folder', async () => {
  const calls = [];
  const { sandbox, document } = loadSandbox(async (url, opts) => {
    calls.push({ url, opts });
    if (url === '/__wx_channels_api/download_video') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            success: true,
            started: true,
            videoId: 'vid-999',
            saveDir: 'D:\\Newcodes\\wxvideo\\build\\downloads\\央视新闻',
            message: '下载任务已在后台启动'
          };
        }
      };
    }
    if (url === '/__wx_channels_api/open_folder') {
      return {
        ok: true,
        status: 200,
        async json() { return { success: true }; }
      };
    }
    throw new Error('unexpected fetch: ' + url);
  });

  const profile = {
    id: 'vid-999',
    title: '测试<script>视频',
    nickname: '央视新闻',
    url: 'https://finder.video.qq.com/stodownload?token=1',
    key: 'secret-key',
    size: 10 * 1024 * 1024
  };
  await sandbox.__wx_channels_download_via_backend__(profile, '测试视频.mp4', {
    url: profile.url,
    mode: 'original',
    resolution: '1080x1920',
    width: 1080,
    height: 1920,
    fileFormat: ''
  });

  let panel = document.getElementById('wx-single-download-panel');
  assert.ok(panel, 'overlay panel should be mounted');
  assert.match(panel.textContent, /测试<script>视频/);
  assert.match(panel.textContent, /下载中 0\.0%/);

  // Unrelated batch event should be ignored
  document.dispatchEvent({
    type: 'wx_download_progress',
    detail: { videoId: 'other-batch-id', percentage: 88, downloaded: 880, total: 1000 }
  });
  assert.doesNotMatch(panel.textContent, /88\.0%/);

  // Progress update for our video
  document.dispatchEvent({
    type: 'wx_download_progress',
    detail: {
      videoId: 'vid-999',
      stage: 'downloading',
      percentage: 42.5,
      downloaded: 5 * 1024 * 1024,
      total: 10 * 1024 * 1024,
      speed: 2.5 * 1024 * 1024
    }
  });
  assert.match(panel.textContent, /42\.5%/);
  assert.match(panel.textContent, /5\.00 MB \/ 10\.00 MB/);
  assert.match(panel.textContent, /2\.5 MB\/s/);

  // Decrypting stage
  document.dispatchEvent({
    type: 'wx_download_progress',
    detail: { videoId: 'vid-999', stage: 'decrypting', percentage: 100 }
  });
  assert.match(panel.textContent, /正在解密视频/);

  // Complete event
  const savedPath = 'D:\\Newcodes\\wxvideo\\build\\downloads\\央视新闻\\测试视频.mp4';
  document.dispatchEvent({
    type: 'wx_download_complete',
    detail: {
      videoId: 'vid-999',
      title: '测试<script>视频',
      path: savedPath,
      relativePath: '央视新闻\\测试视频.mp4',
      size: 3.61,
      decrypted: true
    }
  });
  assert.match(panel.textContent, /下载完成（已解密）/);
  assert.match(panel.textContent, /3\.61 MB/);
  assert.ok(panel.textContent.includes(savedPath), 'full saved path should be visible');

  // Click open folder button
  const openBtn = panel.findAll((n) => n.tagName === 'BUTTON' && n.textContent === '打开文件夹')[0];
  assert.ok(openBtn, 'open folder button should exist');
  openBtn.onclick();
  await new Promise((r) => setTimeout(r, 10));

  const openCall = calls.find((c) => c.url === '/__wx_channels_api/open_folder');
  assert.ok(openCall, 'should POST open_folder');
  assert.equal(openCall.opts.headers['X-Local-Auth'], 'local-tok-123');
  assert.deepEqual(JSON.parse(openCall.opts.body), { path: savedPath });

  // Click copy path button
  const copyBtn = panel.findAll((n) => n.tagName === 'BUTTON' && n.textContent === '复制路径')[0];
  assert.ok(copyBtn, 'copy path button should exist');
  copyBtn.onclick();
  assert.equal(sandbox.navigator.clipboard.copied, savedPath);
});

test('skipped download immediately shows saved path and fallback polling recovers missed WS completion', async () => {
  const { sandbox, document, intervals } = loadSandbox(async (url) => {
    if (url === '/__wx_channels_api/download_video') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            success: true,
            started: true,
            videoId: 'vid-poll',
            message: 'started'
          };
        }
      };
    }
    if (url.startsWith('/__wx_channels_api/download_status?videoId=vid-poll')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            success: true,
            found: true,
            data: {
              videoId: 'vid-poll',
              title: '兜底视频',
              status: 'completed',
              percentage: 100,
              path: 'D:\\downloads\\作者\\fallback.mp4',
              size: 1.25,
              decrypted: true
            }
          };
        }
      };
    }
    throw new Error('unexpected fetch: ' + url);
  });

  await sandbox.__wx_channels_download_via_backend__(
    { id: 'vid-poll', title: '兜底视频', url: 'https://example.com/v.mp4', key: 'k' },
    'fallback.mp4',
    { url: 'https://example.com/v.mp4', mode: 'original' }
  );

  // Simulate stale WS update (> 800ms ago) and fire poll callback
  sandbox.__wx_single_download_ui__._state.tasks['vid-poll'].lastUpdateAt = Date.now() - 2000;
  assert.equal(intervals.length, 1);
  intervals[0].fn();
  await new Promise((r) => setTimeout(r, 20));

  const panel = document.getElementById('wx-single-download-panel');
  assert.match(panel.textContent, /下载完成（已解密）/);
  assert.ok(panel.textContent.includes('D:\\downloads\\作者\\fallback.mp4'));
  assert.equal(intervals[0].active, false, 'polling should stop after completion');
});

test('cancel button sends cancel_download request and marks task canceled', async () => {
  const cancelCalls = [];
  const { sandbox, document } = loadSandbox(async (url, opts) => {
    if (url === '/__wx_channels_api/download_video') {
      return {
        ok: true,
        status: 200,
        async json() { return { success: true, started: true, videoId: 'vid-cancel' }; }
      };
    }
    if (url === '/__wx_channels_api/cancel_download') {
      cancelCalls.push(JSON.parse(opts.body));
      return { ok: true, status: 200, async json() { return { success: true }; } };
    }
    throw new Error('unexpected fetch: ' + url);
  });

  await sandbox.__wx_channels_download_via_backend__(
    { id: 'vid-cancel', title: '可取消视频', url: 'https://example.com/c.mp4' },
    'c.mp4',
    { url: 'https://example.com/c.mp4', mode: 'original' }
  );

  const panel = document.getElementById('wx-single-download-panel');
  const cancelBtn = panel.findAll((n) => n.tagName === 'BUTTON' && n.textContent === '取消')[0];
  assert.ok(cancelBtn);
  cancelBtn.onclick();
  assert.deepEqual(cancelCalls, [{ videoId: 'vid-cancel' }]);
  assert.match(panel.textContent, /已取消下载/);
});
