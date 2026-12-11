const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

function makeNode(tag) {
  const node = {
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    className: '',
    attrs: Object.create(null),
    children: [],
    parent: null,
    style: {},
    onclick: null,
    _text: '',
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(value) {
      this._html = String(value == null ? '' : value);
      this.children.length = 0;
      // 简化解析：把带 id 的标签变成可查询子节点，供进度区测试使用
      const idRegex = /<[a-zA-Z][^>]*\bid="([^"]+)"[^>]*>/g;
      let match;
      while ((match = idRegex.exec(this._html)) !== null) {
        const child = makeNode('div');
        child.setAttribute('id', match[1]);
        this.appendChild(child);
      }
    },
    get parentNode() {
      return this.parent;
    },
    get textContent() {
      return this._text + this.children.map((child) => child.textContent).join('');
    },
    set textContent(value) {
      this._text = String(value == null ? '' : value);
      this.children.length = 0;
    },
    setAttribute(key, value) {
      this.attrs[key] = String(value);
      if (key === 'id') this.id = String(value);
      if (key === 'class') this.className = String(value);
    },
    getAttribute(key) {
      return Object.prototype.hasOwnProperty.call(this.attrs, key) ? this.attrs[key] : null;
    },
    appendChild(child) {
      child.parent = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const index = this.children.indexOf(child);
      if (index >= 0) this.children.splice(index, 1);
      child.parent = null;
    },
    contains(target) {
      if (target === this) return true;
      return this.children.some((child) => child.contains(target));
    },
    matches(selector) {
      return selector.split(',').some((part) => {
        const s = part.trim();
        if (!s) return false;
        if (s.startsWith('.')) return this.className.split(/\s+/).includes(s.slice(1));
        if (s.startsWith('[class*=')) {
          const needle = s.replace(/^\[class\*="?/, '').replace(/"?\]$/, '');
          return this.className.includes(needle);
        }
        return this.tagName === s.toUpperCase();
      });
    },
    querySelector(selector) {
      return this.findAll((node) => node !== this && node.matches(selector))[0] || null;
    },
    findAll(predicate, acc = []) {
      if (predicate(this)) acc.push(this);
      for (const child of this.children) child.findAll(predicate, acc);
      return acc;
    },
  };
  return node;
}

function createDom(cards) {
  const body = makeNode('body');
  const grid = makeNode('div');
  grid.className = 'card-grid';
  body.appendChild(grid);
  cards.forEach((card) => grid.appendChild(card));

  const listeners = [];
  const document = {
    body,
    createElement(tag) {
      return makeNode(tag);
    },
    querySelectorAll(selector) {
      if (selector === '.card-grid .card-wrp') {
        return grid.children.filter((node) => node.className.split(/\s+/).includes('card-wrp'));
      }
      return body.findAll((node) => node !== body && node.matches(selector));
    },
    getElementById(id) {
      return body.findAll((node) => node.id === id)[0] || null;
    },
    addEventListener(type, handler) {
      listeners.push({ type, handler });
    },
    removeEventListener(type, handler) {
      const index = listeners.findIndex((item) => item.type === type && item.handler === handler);
      if (index >= 0) listeners.splice(index, 1);
    },
  };

  return { document, body, grid, listeners };
}

function makeCard(title, cover) {
  const card = makeNode('div');
  card.className = 'card-wrp';
  const titleNode = makeNode('div');
  titleNode.className = 'title';
  titleNode.textContent = title;
  card.appendChild(titleNode);
  const img = makeNode('img');
  img.setAttribute('src', cover);
  card.appendChild(img);
  return { card, img };
}

function loadPicker(cards, videos) {
  const dom = createDom(cards.map((item) => item.card));
  const logs = [];
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    location: { pathname: '/web/pages/profile', href: 'https://channels.weixin.qq.com/web/pages/profile', origin: 'https://channels.weixin.qq.com' },
    navigator: { userAgent: 'page-pick-test' },
    document: dom.document,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout(fn) { return fn; },
    __wx_log(tip) { logs.push(tip); },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'batch_download.js'), 'utf8'), sandbox);

  const entered = sandbox.__wx_page_pick_enter__(videos.map((video) => ({ ...video })), '测试作者');
  return { sandbox, dom, logs, entered };
}

function click(dom, target, extra = {}) {
  const entry = dom.listeners.find((item) => item.type === 'click');
  assert.ok(entry, 'capture click listener should be registered');
  const listener = entry.handler;
  let prevented = false;
  let stopped = false;
  listener({
    target,
    altKey: Boolean(extra.altKey),
    preventDefault() { prevented = true; },
    stopPropagation() { stopped = true; },
  });
  return { prevented, stopped };
}

const VIDEOS = [
  { id: 'v1', type: 'media', title: '荒山改造第三天修桥记录', thumbUrl: 'https://finder.video.qq.com/c1.jpg', url: 'https://x/1', key: 'k' },
  { id: 'v2', type: 'media', title: '爆笑蹭饭现场实录', thumbUrl: 'https://finder.video.qq.com/c2.jpg', url: 'https://x/2', key: 'k' },
];

test('clicking a preview toggles selection and blocks the page default action', () => {
  const cards = [makeCard('荒山改造第三天修桥记录…', 'https://finder.video.qq.com/c1.jpg')];
  const { sandbox, dom, entered } = loadPicker(cards, VIDEOS);
  assert.equal(entered, true);

  const first = click(dom, cards[0].img);
  assert.equal(first.prevented, true, 'click must not open the player');
  assert.equal(first.stopped, true);
  assert.equal(sandbox.__wx_batch_download_manager__.selectedItems.v1, true);
  assert.equal(cards[0].card.style.outline, '3px solid #07c160');

  click(dom, cards[0].img);
  assert.equal(sandbox.__wx_batch_download_manager__.selectedItems.v1, undefined);
  assert.equal(cards[0].card.style.outline, '');
});

test('alt-click keeps the page behavior so videos can still be opened', () => {
  const cards = [makeCard('爆笑蹭饭现场实录', 'https://finder.video.qq.com/c2.jpg')];
  const { sandbox, dom, entered } = loadPicker(cards, VIDEOS);
  assert.equal(entered, true);

  const result = click(dom, cards[0].img, { altKey: true });
  assert.equal(result.prevented, false);
  assert.equal(sandbox.__wx_batch_download_manager__.selectedItems.v2, undefined);
});

test('unmatched cards stay selectable-free and fall back when nothing matches', () => {
  const cards = [makeCard('完全对不上的标题', 'https://finder.video.qq.com/unknown.jpg')];
  const { sandbox, entered, logs } = loadPicker(cards, VIDEOS);
  assert.equal(entered, false, 'no match should fall back to the list dialog');

  const fallbackLog = logs.find((tip) => tip.level === 'info' && tip.msg.includes('已进入页面点选'));
  assert.equal(fallbackLog, undefined);
});

test('entering picks mode logs how many cards were matched', () => {
  const cards = [
    makeCard('荒山改造第三天修桥记录…', 'https://finder.video.qq.com/c1.jpg'),
    makeCard('爆笑蹭饭现场实录', 'https://finder.video.qq.com/c2.jpg'),
  ];
  const { entered, logs } = loadPicker(cards, VIDEOS);
  assert.equal(entered, true);
  const log = logs.find((tip) => tip.msg.includes('已进入页面点选'));
  assert.ok(log, 'entry should be logged');
  assert.match(log.msg, /卡片 2 个，匹配 2 个/);
});

test('exiting removes badges and clears listeners', () => {
  const cards = [makeCard('荒山改造第三天修桥记录', 'https://finder.video.qq.com/c1.jpg')];
  const { sandbox, dom, entered } = loadPicker(cards, VIDEOS);
  assert.equal(entered, true);
  assert.ok(dom.document.getElementById('wx-page-pick-bar'), 'floating bar should exist');

  click(dom, cards[0].img);
  sandbox.__wx_page_pick_exit__(false);

  assert.equal(dom.document.getElementById('wx-page-pick-bar'), null);
  assert.equal(dom.listeners.length, 0);
  assert.equal(sandbox.__wx_batch_download_manager__.selectedItems.v1, undefined);
  assert.equal(cards[0].card.children.filter((child) => child.className === 'wx-page-pick-badge').length, 0);
});

// ==================== 回归测试：本次 bug 修复 ====================

test('bug1: cover URL with different query params still matches', () => {
  const cards = [makeCard('荒山改造第三天修桥记录', 'https://finder.video.qq.com/c1.jpg?sign=xyz&tp=webp')];
  const videos = [
    { id: 'v1', type: 'media', title: '荒山改造第三天修桥记录', thumbUrl: 'https://finder.video.qq.com/c1.jpg?sign=abc' },
  ];
  const { sandbox, dom, entered } = loadPicker(cards, videos);
  assert.equal(entered, true);
  assert.equal(sandbox.__wx_page_pick__.cards[0].videoId, 'v1', 'signature差异不应阻断封面匹配');
});

test('bug1: partial strong match fills remaining cards by order', () => {
  // 三张卡片，只有第二张能强匹配；其余两张应按顺序兜底补齐，不再出现"点了没反应"
  const cards = [
    makeCard('标题A完全不同', 'https://finder.video.qq.com/aaa.jpg'),
    makeCard('爆笑蹭饭现场实录', 'https://finder.video.qq.com/c2.jpg'),
    makeCard('标题C完全不同', 'https://finder.video.qq.com/ccc.jpg'),
  ];
  const videos = [
    { id: 'v1', type: 'media', title: '第一个视频标题', thumbUrl: 'https://finder.video.qq.com/v1.jpg' },
    { id: 'v2', type: 'media', title: '爆笑蹭饭现场实录', thumbUrl: 'https://finder.video.qq.com/c2.jpg' },
    { id: 'v3', type: 'media', title: '第三个视频标题', thumbUrl: 'https://finder.video.qq.com/v3.jpg' },
  ];
  const { sandbox, entered } = loadPicker(cards, videos);
  assert.equal(entered, true);
  const ids = sandbox.__wx_page_pick__.cards.map((c) => c.videoId);
  assert.ok(ids.every((id) => !!id), '每张卡片都应匹配到视频: ' + JSON.stringify(ids));
  assert.equal(ids[1], 'v2', '强匹配的卡片应保持正确');
  assert.equal(new Set(ids).size, 3, '不应重复匹配同一视频');
});

test('bug2: exit button dispatched from capture phase even if page stops propagation', () => {
  const cards = [makeCard('爆笑蹭饭现场实录', 'https://finder.video.qq.com/c2.jpg')];
  const { sandbox, dom, entered } = loadPicker(cards, VIDEOS);
  assert.equal(entered, true);
  const exitBtn = dom.body.findAll((n) => n.id === 'wx-page-pick-exit')[0];
  assert.ok(exitBtn, 'exit button should exist');

  // 模拟捕获阶段点击工具栏按钮：应主动分发到 onclick（不再依赖冒泡）
  let immediateStopped = false;
  const entry = dom.listeners.find((item) => item.type === 'click');
  entry.handler({
    target: exitBtn,
    altKey: false,
    preventDefault() {},
    stopPropagation() {},
    stopImmediatePropagation() { immediateStopped = true; },
  });

  assert.equal(immediateStopped, true, 'toolbar click should stop page handlers');
  assert.equal(dom.document.getElementById('wx-page-pick-bar'), null, 'bar should be removed');
  assert.equal(sandbox.__wx_page_pick__.active, false, 'pick mode should be off');
});

test('bug3: progress row is built and exposes progress nodes', () => {
  const cards = [makeCard('爆笑蹭饭现场实录', 'https://finder.video.qq.com/c2.jpg')];
  const { sandbox, dom, entered } = loadPicker(cards, VIDEOS);
  assert.equal(entered, true);
  sandbox.__wx_page_pick_set_progress__('已完成 1/2', 50, '正在下载：某视频', 'downloads/');
  assert.ok(dom.document.getElementById('wx-page-pick-progress'), 'progress row should exist');
  assert.equal(dom.document.getElementById('wx-page-pick-progress-text').textContent, '已完成 1/2');
  assert.equal(dom.document.getElementById('wx-page-pick-progress-pct').textContent, '50%');
  assert.equal(dom.document.getElementById('wx-page-pick-progress-bar').style.width, '50%');
  assert.equal(dom.document.getElementById('wx-page-pick-progress-dir').textContent, 'downloads/');
});

test('bug: repeated repaint/refresh never stacks duplicate badges (style restores on deselect)', () => {
  const cards = [makeCard('爆笑蹭饭现场实录', 'https://finder.video.qq.com/c2.jpg')];
  const { sandbox, dom, entered } = loadPicker(cards, VIDEOS);
  assert.equal(entered, true);

  const card = sandbox.__wx_page_pick__.cards[0];
  const badgeCount = () => card.el.children.filter((c) => c.className === 'wx-page-pick-badge').length;

  // 选中
  click(dom, cards[0].img);
  assert.equal(badgeCount(), 1);
  assert.equal(card.badge.textContent, '✓');

  // 模拟 MutationObserver 触发多次 refresh（重建 card 对象）
  for (let i = 0; i < 3; i++) {
    sandbox.__wx_page_pick_refresh__();
    const refreshedCard = sandbox.__wx_page_pick__.cards[0];
    assert.equal(
      refreshedCard.el.children.filter((c) => c.className === 'wx-page-pick-badge').length,
      1,
      'refresh 不应叠加勾选圈'
    );
  }

  // 用刷新后的 card 取消选中，样式应完全复原
  const current = sandbox.__wx_page_pick__.cards[0];
  const selected = !!sandbox.__wx_batch_download_manager__.selectedItems[current.videoId];
  sandbox.__wx_batch_download_manager__.toggleSelect(current.videoId, !selected);
  sandbox.__wx_page_pick_repaint__();
  assert.equal(current.badge.textContent, '', '取消后勾选标记应清空');
  assert.equal(current.el.style.outline, '', '取消后描边应清除');
  assert.equal(current.overlay.style.opacity, '0', '取消后遮罩应隐藏');
  assert.equal(badgeCount(), 1, '始终只有一个勾选圈');

  // 退出后无残留
  sandbox.__wx_page_pick_exit__(false);
  assert.equal(card.el.children.filter((c) => c.className === 'wx-page-pick-badge').length, 0);
});
