/**
 * @file 通用批量下载组件
 * 提供统一的视频列表弹窗和批量下载功能
 */
console.log('[batch_download.js] 加载通用批量下载模块');

// ==================== 通用批量下载管理器 ====================
window.__wx_batch_download_manager__ = {
  videos: [], // 当前视频列表
  selectedItems: {}, // 选中的项目 {id: true}
  activeTab: 'all',
  currentPage: 1,
  pageSize: 50,
  maxItems: 100000, // Gopeed接管后取消限制 (原300)
  isVisible: false,
  title: '视频列表',
  isDownloading: false, // 是否正在下载
  stopSignal: false, // 取消下载信号
  forceRedownload: false, // 强制重新下载
  abortController: null, // 当前请求的 AbortController

  // 设置视频数据
  setVideos: function (videos, title) {
    this.videos = videos.slice(0, this.maxItems); // 限制最多300个
    this.selectedItems = {};
    this.currentPage = 1;
    this.activeTab = window.location.pathname.includes('/pages/profile') ? 'video' : 'all';
    if (title) this.title = title;
    console.log('[批量下载] 设置视频数据，共', this.videos.length, '个');
  },

  // 追加视频数据（去重）
  appendVideos: function (videos) {
    var existingIds = {};
    this.videos.forEach(function (v) {
      existingIds[v.id] = true;
    });

    var newCount = 0;
    for (var i = 0; i < videos.length && this.videos.length < this.maxItems; i++) {
      var video = videos[i];
      if (video.id && !existingIds[video.id]) {
        this.videos.push(video);
        existingIds[video.id] = true;
        newCount++;
      }
    }

    console.log('[批量下载] 追加', newCount, '个视频，总计:', this.videos.length);
    return newCount;
  },

  // 分类与选择共用同一份采集数据，切换时保留各分类的勾选。
  getVideosForTab: function (tab) {
    return this.videos.filter(function (video) {
      if (tab === 'all') return true;
      if (tab === 'live_replay') return video.type === 'live_replay';
      return video.type !== 'live_replay' && video.type !== 'live';
    });
  },

  getFilteredVideos: function () {
    return this.getVideosForTab(this.activeTab);
  },

  setActiveTab: function (tab) {
    if (this.activeTab === 'all' || this.isDownloading || (tab !== 'video' && tab !== 'live_replay')) return false;
    this.activeTab = tab;
    this.currentPage = 1;
    return true;
  },

  clearCurrentTab: function () {
    var self = this;
    var removedIds = {};
    this.getFilteredVideos().forEach(function (video) {
      removedIds[video.id] = true;
      delete self.selectedItems[video.id];
    });
    this.videos = this.videos.filter(function (video) { return !removedIds[video.id]; });
    this.currentPage = 1;
  },

  // 获取当前分类、当前页的视频
  getCurrentPageVideos: function () {
    this.currentPage = Math.min(this.currentPage, this.getTotalPages());
    var start = (this.currentPage - 1) * this.pageSize;
    var end = start + this.pageSize;
    return this.getFilteredVideos().slice(start, end);
  },

  // 获取总页数
  getTotalPages: function () {
    return Math.max(1, Math.ceil(this.getFilteredVideos().length / this.pageSize));
  },

  // 获取选中的视频
  getSelectedVideos: function () {
    var self = this;
    return this.getFilteredVideos().filter(function (video) {
      return self.selectedItems[video.id] && video.canDownload !== false && video.type !== 'live';
    });
  },

  // 切换选中状态
  toggleSelect: function (videoId, selected) {
    if (selected) {
      this.selectedItems[videoId] = true;
    } else {
      delete this.selectedItems[videoId];
    }
  },

  // 全选当前页
  selectAllCurrentPage: function (selected) {
    var pageVideos = this.getCurrentPageVideos();
    for (var i = 0; i < pageVideos.length; i++) {
      if (pageVideos[i].canDownload !== false && pageVideos[i].type !== 'live') {
        this.toggleSelect(pageVideos[i].id, selected);
      }
    }
  }
};

function __wx_channels_batch_api_headers__() {
  var headers = { 'Content-Type': 'application/json' };
  if (window.__WX_LOCAL_TOKEN__) {
    headers['X-Local-Auth'] = window.__WX_LOCAL_TOKEN__;
  }
  return headers;
}

// ==================== 显示批量下载弹窗 ====================
function __show_batch_download_ui__(videos, title) {
  var existingUI = document.getElementById('wx-batch-download-ui');
  // 下载期间复用原弹窗，保留分类、勾选及轮询正在更新的进度节点。
  if (existingUI && __wx_batch_download_manager__.isDownloading) {
    existingUI.style.display = '';
    __wx_batch_download_manager__.isVisible = true;
    __wx_batch_download_manager__.appendVideos(videos || []);
    __render_batch_video_list__();
    return;
  }

  if (!videos || videos.length === 0) {
    __wx_log({ level: 'error', msg: '❌ 暂无视频数据' });
    return;
  }

  // 设置数据
  __wx_batch_download_manager__.setVideos(videos, title || '视频列表');

  // 移除已存在的弹窗
  if (existingUI) existingUI.remove();

  // 创建弹窗
  var ui = document.createElement('div');
  ui.id = 'wx-batch-download-ui';
  ui.style.cssText = 'position:fixed;top:60px;right:20px;background:#2b2b2b;color:#e5e5e5;padding:0;border-radius:8px;z-index:99999;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:14px;width:450px;max-width:calc(100vw - 40px);max-height:80vh;box-shadow:0 8px 24px rgba(0,0,0,0.5);overflow:hidden;';

  var hasMediaTabs = __wx_batch_download_manager__.activeTab !== 'all';
  var tabStyle = 'flex:1;background:transparent;color:#bbb;border:1px solid rgba(255,255,255,0.12);padding:8px 6px;border-radius:6px;cursor:pointer;font:inherit;font-size:13px;';
  var tabsHTML = hasMediaTabs
    ? '<div role="tablist" aria-label="内容类型" style="display:flex;gap:8px;padding:12px 20px;">' +
      '<button type="button" id="batch-video-tab" role="tab" aria-controls="batch-list-container" style="' + tabStyle + '">视频</button>' +
      '<button type="button" id="batch-replay-tab" role="tab" aria-controls="batch-list-container" style="' + tabStyle + '">直播回放</button>' +
      '</div>'
    : '';

  ui.innerHTML =
    // 标题栏
    '<div style="padding:16px 20px;border-bottom:1px solid rgba(255,255,255,0.08);display:flex;justify-content:space-between;align-items:center;">' +
    '<div style="font-size:15px;font-weight:500;color:#fff;">' + __wx_batch_download_manager__.title + '</div>' +
    '<div style="display:flex;align-items:center;gap:12px;">' +
    '<div id="batch-total-count" style="font-size:13px;color:#999;"></div>' +
    '<button type="button" id="batch-pick-page-btn" style="background:rgba(255,255,255,0.1);color:#ddd;border:none;padding:4px 10px;border-radius:5px;cursor:pointer;font-size:12px;font-family:inherit;" title="回到页面直接点缩略图勾选">页面点选</button>' +
    '<div id="batch-close-icon" style="cursor:pointer;color:#999;font-size:20px;line-height:1;padding:4px;" title="关闭">×</div>' +
    '</div>' +
    '</div>' +

    tabsHTML +

    // 列表区域
    '<div id="batch-list-container"' + (hasMediaTabs ? ' role="tabpanel" aria-labelledby="batch-video-tab"' : '') + ' style="overflow-y:auto;padding:12px 20px;max-height:200px;">' +
    '<div id="batch-list" style="display:flex;flex-direction:column;gap:8px;"></div>' +
    '</div>' +

    // 分页
    '<div id="batch-pagination" style="padding:12px 20px;border-top:1px solid rgba(255,255,255,0.08);border-bottom:1px solid rgba(255,255,255,0.08);display:flex;justify-content:space-between;align-items:center;">' +
    '<div style="font-size:13px;color:#999;">第 <span id="batch-current-page">1</span> / <span id="batch-total-pages">1</span> 页</div>' +
    '<div style="display:flex;gap:8px;">' +
    '<button id="batch-prev-page" style="background:rgba(255,255,255,0.08);color:#999;border:none;padding:4px 12px;border-radius:4px;cursor:pointer;font-size:13px;">上一页</button>' +
    '<button id="batch-next-page" style="background:rgba(255,255,255,0.08);color:#999;border:none;padding:4px 12px;border-radius:4px;cursor:pointer;font-size:13px;">下一页</button>' +
    '</div>' +
    '</div>' +

    // 操作区
    '<div style="padding:16px 20px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">' +
    '<label style="display:flex;align-items:center;cursor:pointer;font-size:13px;color:#999;user-select:none;">' +
    '<input type="checkbox" id="batch-select-all" style="margin-right:8px;cursor:pointer;" />' +
    '<span>全选当前页</span>' +
    '</label>' +
    '<span id="batch-selected-count" style="font-size:13px;color:#07c160;">已选 0 个</span>' +
    '</div>' +

    // 下载和取消按钮容器
    '<div style="display:flex;gap:8px;margin-bottom:12px;">' +
    '<button id="batch-download-btn" style="flex:1;background:#07c160;color:#fff;border:none;padding:8px 12px;border-radius:6px;cursor:pointer;font-size:14px;font-weight:500;transition:background 0.2s;">开始下载</button>' +
    '<button id="batch-cancel-btn" style="flex:0 0 25%;background:#fa5151;color:#fff;border:none;padding:8px 12px;border-radius:6px;cursor:pointer;font-size:14px;font-weight:500;display:none;">取消</button>' +
    '</div>' +

    // 下载进度
    '<div id="batch-download-progress" style="display:none;margin-bottom:12px;">' +
    '<div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:13px;color:#999;">' +
    '<span>下载进度</span>' +
    '<span id="batch-progress-text">0/0</span>' +
    '</div>' +
    '<div style="background:rgba(255,255,255,0.08);height:6px;border-radius:3px;overflow:hidden;">' +
    '<div id="batch-progress-bar" style="background:#07c160;height:100%;width:0%;border-radius:3px;transition:width 0.3s;"></div>' +
    '</div>' +
    '</div>' +

    // 强制重新下载选项
    '<label style="display:flex;align-items:center;cursor:pointer;font-size:13px;color:#999;user-select:none;">' +
    '<input type="checkbox" id="batch-force-redownload" style="margin-right:8px;cursor:pointer;" />' +
    '<span>强制重新下载</span>' +
    '</label>' +
    '</div>' +

    // 次要操作区
    '<div style="padding:12px 20px;border-top:1px solid rgba(255,255,255,0.08);display:flex;gap:8px;">' +
    '<button id="batch-export-btn" style="flex:1;background:transparent;color:#999;border:1px solid rgba(255,255,255,0.12);padding:8px 12px;border-radius:6px;cursor:pointer;font-size:13px;transition:all 0.2s;">' + (hasMediaTabs ? '导出当前分类' : '导出列表') + '</button>' +
    '<button id="batch-clear-btn" style="flex:1;background:transparent;color:#999;border:1px solid rgba(255,255,255,0.12);padding:8px 12px;border-radius:6px;cursor:pointer;font-size:13px;transition:all 0.2s;">' + (hasMediaTabs ? '清空当前分类' : '清空列表') + '</button>' +
    '</div>';

  document.body.appendChild(ui);

  __wx_batch_download_manager__.isVisible = true;

  // 渲染列表
  __render_batch_video_list__();

  // 绑定事件
  setTimeout(function () {
    if (hasMediaTabs) {
      ['video', 'live_replay'].forEach(function (tab) {
        var button = document.getElementById(tab === 'video' ? 'batch-video-tab' : 'batch-replay-tab');
        button.onclick = function () {
          if (__wx_batch_download_manager__.setActiveTab(tab)) {
            __render_batch_video_list__();
            document.getElementById('batch-list-container').scrollTop = 0;
          }
        };
        button.onkeydown = function (event) {
          var targetId;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            targetId = tab === 'video' ? 'batch-replay-tab' : 'batch-video-tab';
          } else if (event.key === 'Home') {
            targetId = 'batch-video-tab';
          } else if (event.key === 'End') {
            targetId = 'batch-replay-tab';
          } else {
            return;
          }
          event.preventDefault();
          var target = document.getElementById(targetId);
          if (!target.disabled) {
            target.click();
            target.focus();
          }
        };
      });
    }

    // 分页
    document.getElementById('batch-prev-page').onclick = function () {
      if (__wx_batch_download_manager__.currentPage > 1) {
        __wx_batch_download_manager__.currentPage--;
        __render_batch_video_list__();
      }
    };

    document.getElementById('batch-next-page').onclick = function () {
      if (__wx_batch_download_manager__.currentPage < __wx_batch_download_manager__.getTotalPages()) {
        __wx_batch_download_manager__.currentPage++;
        __render_batch_video_list__();
      }
    };

    // 全选
    document.getElementById('batch-select-all').onchange = function () {
      __wx_batch_download_manager__.selectAllCurrentPage(this.checked);
      __render_batch_video_list__();
    };

    // 下载
    document.getElementById('batch-download-btn').onclick = function () {
      __batch_download_selected__();
    };

    // 取消下载
    document.getElementById('batch-cancel-btn').onclick = function () {
      __cancel_batch_download__();
    };

    // 强制重新下载
    document.getElementById('batch-force-redownload').onchange = function () {
      __wx_batch_download_manager__.forceRedownload = this.checked;
    };

    // 导出列表
    var exportBtn = document.getElementById('batch-export-btn');
    if (exportBtn) {
      exportBtn.addEventListener('mouseenter', function () {
        this.style.background = 'rgba(255,255,255,0.08)';
        this.style.color = '#fff';
      });
      exportBtn.addEventListener('mouseleave', function () {
        this.style.background = 'transparent';
        this.style.color = '#999';
      });
      exportBtn.addEventListener('click', function () {
        __export_batch_video_list__();
      });
    }

    // 清空列表
    var clearBtn = document.getElementById('batch-clear-btn');
    if (clearBtn) {
      clearBtn.addEventListener('mouseenter', function () {
        this.style.background = 'rgba(255,255,255,0.08)';
        this.style.color = '#fff';
      });
      clearBtn.addEventListener('mouseleave', function () {
        this.style.background = 'transparent';
        this.style.color = '#999';
      });
      clearBtn.addEventListener('click', function () {
        __clear_batch_video_list__();
      });
    }

    // 关闭
    document.getElementById('batch-close-icon').onclick = function () {
      __close_batch_download_ui__();
    };

    var pickPageBtn = document.getElementById('batch-pick-page-btn');
    if (pickPageBtn) {
      pickPageBtn.onclick = function () {
        var videos = __wx_batch_download_manager__.videos.slice();
        var title = __wx_batch_download_manager__.title;
        __close_batch_download_ui__();
        if (!__wx_page_pick_enter__(videos, title)) {
          __show_batch_download_ui__(videos, title);
        }
      };
    }

    // 监听实时进度更新
    document.removeEventListener('wx_download_progress', __handle_download_progress__); // 防止重复绑定
    document.addEventListener('wx_download_progress', __handle_download_progress__);
  }, 100);
}

// ==================== 处理进度更新 ====================
function __handle_download_progress__(e) {
  var data = e.detail;
  if (!data) return;

  // 仅在批量下载UI显示时更新
  if (!__wx_batch_download_manager__.isVisible || !__wx_batch_download_manager__.isDownloading) return;

  var progressText = document.getElementById('batch-progress-text');
  var progressBar = document.getElementById('batch-progress-bar');

  if (progressText && progressBar && data.percentage > 0) {
    // 获取当前处理索引（从文本解析或通过其他方式）
    // 这里简单地在当前文本后追加百分比
    // data.total 是单个文件的总大小，不是批量任务的总数
    // 我们可以显示 "1/5 (45%)"

    // 尝试读取当前的进度文本 "1/5"
    var currentText = progressText.textContent.split(' ')[0]; // 取第一部分 n/m
    if (currentText && currentText.includes('/')) {
      var details = data.percentage.toFixed(1) + '%';
      if (data.total > 0) {
        var downMB = (data.downloaded / (1024 * 1024)).toFixed(1);
        var totalMB = (data.total / (1024 * 1024)).toFixed(1);
        details += ' ' + downMB + '/' + totalMB + ' MB';
      }
      progressText.textContent = currentText + ' (' + details + ')';
    }

    // 更新进度条宽度
    progressBar.style.width = data.percentage + '%';
  }
}

// ==================== 关闭弹窗 ====================
function __close_batch_download_ui__() {
  var ui = document.getElementById('wx-batch-download-ui');
  if (ui) {
    if (__wx_batch_download_manager__.isDownloading) {
      ui.style.display = 'none';
    } else {
      ui.remove();
    }
  }
  __wx_batch_download_manager__.isVisible = false;
}

// ==================== 取消下载 ====================
function __cancel_batch_download__() {
  if (__wx_batch_download_manager__.isDownloading) {
    __wx_batch_download_manager__.stopSignal = true;
    __wx_log({ level: 'info', msg: '⏹️ 正在取消下载...' });

    var cancelBtn = document.getElementById('batch-cancel-btn');
    if (cancelBtn) {
      cancelBtn.textContent = '取消中...';
      cancelBtn.disabled = true;
    }

    // 立即终止当前请求
    if (__wx_batch_download_manager__.abortController) {
      try {
        __wx_batch_download_manager__.abortController.abort();
        console.log('[批量下载] 已触发 HTTP 请求中断');
      } catch (e) {
        console.warn('[批量下载] 中断请求失败:', e);
      }
    }
  }
}

// ==================== 导出视频列表 ====================
function __export_batch_video_list__() {
  var videos = __wx_batch_download_manager__.getFilteredVideos();

  if (videos.length === 0) {
    __wx_log({ level: 'warn', msg: '⚠️ 没有可导出的视频' });
    return;
  }

  // 格式化导出数据
  var exportData = videos.map(function (v) {
    var media = v.objectDesc && v.objectDesc.media && v.objectDesc.media[0];
    var spec = v.spec || (media && media.spec) || [];

    // 解析 bypass 获取更多信息 (如 cgi_id)
    var cgiId = '';
    var sourceType = '';

    try {
      if (spec && spec.length > 0 && spec[0].bypass) {
        var bypassStr = spec[0].bypass;
        // 简单提取 cgi_id (兼容 "key":val 和 key:val 格式)
        var cgiMatch = bypassStr.match(/"cgi_id":(\d+)/) || bypassStr.match(/cgi_id:(\d+)/);

        if (cgiMatch) {
          cgiId = cgiMatch[1];
          // 6638 = 首页 (FinderGetRecommend)
          if (cgiId === '6638') {
            sourceType = 'Home';
          }
          // 8060 = 其他 (未分类)
          else if (cgiId === '8060') {
            sourceType = 'Other';
          }
          else {
            sourceType = 'Unknown_' + cgiId;
          }
        }
      }
    } catch (e) {
      console.error('[batch_download.js] 解析 bypass 失败', e);
    }

    return {
      id: v.id,
      title: v.title || (v.objectDesc && v.objectDesc.description) || '无标题',
      sourceType: sourceType, // [新增] 数据来源类型
      cgiId: cgiId,           // [新增] 接口ID
      url: v.url || (media && __wx_channels_join_video_url_parts__(media.url, media.urlToken || media.url_token || media.urltoken)),
      key: v.key || (media && (media.decodeKey || media.decryptKey)) || '',
      coverUrl: v.coverUrl || v.thumbUrl || (media && media.thumbUrl),
      duration: v.duration || (media && (media.videoPlayLen * 1000 || media.durationMs)),
      size: v.size || (media && media.fileSize),
      nickname: v.nickname || (v.contact && v.contact.nickname) || '',
      createtime: v.createtime,
      // 额外信息
      spec: spec,
      width: (spec[0] && spec[0].width) || (media && media.width) || 0,
      height: (spec[0] && spec[0].height) || (media && media.height) || 0
    };
  });

  var blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = (__wx_batch_download_manager__.activeTab === 'live_replay' ? 'batch_live_replays_' : 'batch_videos_') + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  URL.revokeObjectURL(url);

  __wx_log({ msg: '📤 已导出 ' + exportData.length + ' 个视频（含来源标记）' });
}

// ==================== 清空视频列表 ====================
function __clear_batch_video_list__() {
  if (__wx_batch_download_manager__.isDownloading) {
    __wx_log({ level: 'warn', msg: '⚠️ 下载中，无法清空' });
    return;
  }

  var count = __wx_batch_download_manager__.getFilteredVideos().length;

  if (count === 0) {
    __wx_log({ level: 'warn', msg: '⚠️ 列表已经是空的' });
    return;
  }

  // 确认清空
  var category = __wx_batch_download_manager__.activeTab === 'live_replay' ? '直播回放' : '视频';
  if (!confirm('确定要清空' + (__wx_batch_download_manager__.activeTab !== 'all' ? '当前分类的 ' : ' ') + count + ' 个' + category + '吗？')) {
    return;
  }

  __wx_batch_download_manager__.clearCurrentTab();

  __render_batch_video_list__();

  __wx_log({ msg: '🗑️ 已清空 ' + count + ' 个' + category });
}

// ==================== 更新弹窗 ====================
function __update_batch_download_ui__(videos, title) {
  if (!__wx_batch_download_manager__.isVisible) return;

  // 追加新视频
  var newCount = __wx_batch_download_manager__.appendVideos(videos);

  if (title) {
    __wx_batch_download_manager__.title = title;
  }

  // 重新渲染列表，同时更新分类、总数及勾选状态。
  __render_batch_video_list__();

  if (newCount > 0) {
    console.log('[批量下载] UI已更新，新增', newCount, '个视频');
  }
}

function __update_batch_counts__() {
  // 统计视频和直播数量
  var allVideos = __wx_batch_download_manager__.videos;
  var videoCount = 0;
  var liveCount = 0;
  allVideos.forEach(function (v) {
    if (v.type === 'live' || v.type === 'live_replay') {
      liveCount++;
    } else if (v.type === 'media' || !v.type) {
      videoCount++;
    }
  });

  // 更新总数
  var countElement = document.getElementById('batch-total-count');
  if (countElement) {
    var statsText = '';
    var currentPath = window.location.pathname;

    if (currentPath.includes('/pages/home')) {
      // Home页：显示"X 个视频"
      statsText = videoCount + ' 个视频';
      if (liveCount > 0) {
        statsText += ', ' + liveCount + ' 个直播';
      }
    } else if (currentPath.includes('/pages/profile')) {
      // 分类数量由标签展示，标题栏只显示已采集的总量。
      statsText = '已加载 ' + allVideos.length + ' 项';
    } else {
      // 其他页面：默认显示
      if (liveCount > 0) {
        statsText = videoCount + ' 个视频, ' + liveCount + ' 个直播';
      } else {
        statsText = allVideos.length + ' 个';
      }
    }

    countElement.textContent = statsText;
  }

  if (__wx_batch_download_manager__.activeTab !== 'all') {
    ['video', 'live_replay'].forEach(function (tab) {
      var button = document.getElementById(tab === 'video' ? 'batch-video-tab' : 'batch-replay-tab');
      if (!button) return;
      var active = __wx_batch_download_manager__.activeTab === tab;
      button.textContent = (tab === 'video' ? '视频' : '直播回放') + '（' + __wx_batch_download_manager__.getVideosForTab(tab).length + '）';
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      button.disabled = __wx_batch_download_manager__.isDownloading;
      button.style.background = active ? 'rgba(7,193,96,0.15)' : 'transparent';
      button.style.borderColor = active ? '#07c160' : 'rgba(255,255,255,0.12)';
      button.style.color = active ? '#fff' : '#bbb';
      button.style.cursor = button.disabled ? 'not-allowed' : 'pointer';
    });
    document.getElementById('batch-list-container').setAttribute('aria-labelledby', __wx_batch_download_manager__.activeTab === 'video' ? 'batch-video-tab' : 'batch-replay-tab');
  }
}

// ==================== 渲染视频列表 ====================
function __render_batch_video_list__() {
  var pageVideos = __wx_batch_download_manager__.getCurrentPageVideos();
  var listContainer = document.getElementById('batch-list');
  if (!listContainer) return;

  listContainer.innerHTML = '';

  if (pageVideos.length === 0) {
    var empty = document.createElement('div');
    empty.style.cssText = 'padding:24px 8px;text-align:center;color:#bbb;line-height:1.8;';
    empty.textContent = __wx_batch_download_manager__.activeTab === 'live_replay'
      ? '暂无直播回放，请先在个人主页打开直播回放列表以加载数据。'
      : __wx_batch_download_manager__.getVideosForTab('live_replay').length > 0
        ? '暂无视频，可切换「直播回放」查看已加载的回放。'
        : '暂无视频数据';
    listContainer.appendChild(empty);
  }

  for (var i = 0; i < pageVideos.length; i++) {
    var video = pageVideos[i];
    var isSelected = __wx_batch_download_manager__.selectedItems[video.id];

    // 调试：打印视频类型和下载状态
    if (i === 0) {
      console.log('[批量下载] 第一个视频调试信息:', {
        id: video.id,
        title: (video.title || '').substring(0, 30),
        type: video.type,
        canDownload: video.canDownload,
        hasUrl: !!video.url,
        hasKey: video.key !== undefined
      });
    }

    var item = document.createElement('div');
    item.style.cssText = 'display:flex;align-items:flex-start;padding:8px;background:rgba(255,255,255,0.05);border-radius:6px;cursor:pointer;transition:background 0.2s;gap:10px;';
    item.onmouseover = function () { this.style.background = 'rgba(255,255,255,0.08)'; };
    item.onmouseout = function () { this.style.background = 'rgba(255,255,255,0.05)'; };

    // 提取视频信息（兼容多种数据格式）
    var media = video.objectDesc && video.objectDesc.media && video.objectDesc.media[0];

    // 判断是否是直播（不能下载）- 必须在使用前定义
    var isLive = video.type === 'live';
    // 只有明确标记为 false 才不能下载，其他情况（undefined、true）都可以下载
    var canDownload = video.canDownload !== false && video.type !== 'live';

    // 复选框
    var checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = isSelected;
    checkbox.style.cssText = 'margin-top:4px;cursor:pointer;flex-shrink:0;';
    checkbox.dataset.videoId = video.id;
    // 如果是直播或不能下载，禁用复选框
    if (isLive || !canDownload) {
      checkbox.disabled = true;
      checkbox.style.opacity = '0.5';
      checkbox.style.cursor = 'not-allowed';
    }
    checkbox.onclick = function (e) {
      e.stopPropagation();
      if (!this.disabled) {
        __wx_batch_download_manager__.toggleSelect(this.dataset.videoId, this.checked);
        __update_batch_ui__();
      }
    };

    // 封面URL
    var coverUrl = video.thumbUrl || video.coverUrl || video.fullThumbUrl ||
      (media && media.thumbUrl) || '';

    // 标题
    var title = video.title ||
      (video.objectDesc && video.objectDesc.description) ||
      '无标题';

    // 时长（毫秒）
    var duration = video.duration ||
      (media && (media.videoPlayLen * 1000 || media.durationMs)) || 0;

    // 文件大小（字节）
    var size = video.size ||
      (media && (media.fileSize || media.cdnFileSize)) || 0;

    // 作者
    var nickname = video.nickname ||
      (video.contact && video.contact.nickname) || '';

    // 创建时间
    var createtime = video.createtime || 0;

    // 格式化时长
    var durationStr = '';
    if (duration) {
      var seconds = Math.floor(duration / 1000);
      var minutes = Math.floor(seconds / 60);
      seconds = seconds % 60;
      durationStr = minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
    }

    // 格式化文件大小
    var sizeStr = '';
    if (size) {
      var mb = size / (1024 * 1024);
      sizeStr = mb.toFixed(1) + ' MB';
    }

    // 格式化发布时间
    var publishTime = '';
    if (createtime) {
      var date = new Date(createtime * 1000);
      var month = date.getMonth() + 1;
      var day = date.getDate();
      publishTime = month + '月' + day + '日';
    }

    // 封面容器（带时长标签）
    var thumbContainer = document.createElement('div');
    thumbContainer.style.cssText = 'width:60px;height:40px;border-radius:4px;overflow:hidden;background:#1a1a1a;flex-shrink:0;position:relative;';

    if (coverUrl) {
      var thumbImg = document.createElement('img');
      thumbImg.src = coverUrl;
      thumbImg.style.cssText = 'width:100%;height:100%;object-fit:cover;';
      thumbContainer.appendChild(thumbImg);
    } else {
      var noThumb = document.createElement('div');
      noThumb.style.cssText = 'width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#666;font-size:12px;';
      noThumb.textContent = '无封面';
      thumbContainer.appendChild(noThumb);
    }

    // 直播标签（左上角）
    if (isLive) {
      var liveLabel = document.createElement('div');
      liveLabel.style.cssText = 'position:absolute;top:4px;left:4px;background:#fa5151;color:#fff;font-size:10px;padding:2px 4px;border-radius:2px;font-weight:500;';
      liveLabel.textContent = '直播';
      thumbContainer.appendChild(liveLabel);
    }

    // 时长标签（右下角）
    if (durationStr && !isLive) {
      var durationLabel = document.createElement('div');
      durationLabel.style.cssText = 'position:absolute;bottom:4px;right:4px;background:rgba(0,0,0,0.8);color:#fff;font-size:11px;padding:2px 4px;border-radius:2px;';
      durationLabel.textContent = durationStr;
      thumbContainer.appendChild(durationLabel);
    }

    // 信息容器
    var info = document.createElement('div');
    info.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;';

    // 标题
    var titleDiv = document.createElement('div');
    titleDiv.style.cssText = 'font-size:13px;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.4;';
    titleDiv.textContent = title;

    // 如果是直播回放，添加回放标签
    if (video.type === 'live_replay') {
      var replayBadge = document.createElement('span');
      replayBadge.style.cssText = 'display:inline-block;margin-left:6px;background:#fa5151;color:#fff;font-size:10px;padding:2px 4px;border-radius:2px;vertical-align:middle;';
      replayBadge.textContent = '回放';
      titleDiv.appendChild(replayBadge);
    }
    // 如果是直播且不能下载，添加提示
    else if (isLive || !canDownload) {
      titleDiv.style.color = '#999';
      var tipSpan = document.createElement('span');
      tipSpan.style.cssText = 'color:#fa5151;font-size:11px;margin-left:6px;';
      tipSpan.textContent = '(暂不支持下载)';
      titleDiv.appendChild(tipSpan);
    }
    info.appendChild(titleDiv);

    // 详细信息（大小、日期、作者）
    var detailDiv = document.createElement('div');
    detailDiv.style.cssText = 'display:flex;gap:8px;font-size:11px;color:#999;flex-wrap:wrap;';

    var details = [];
    if (sizeStr) details.push('<span>' + sizeStr + '</span>');
    if (publishTime) details.push('<span>' + publishTime + '</span>');
    if (nickname) details.push('<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100px;">@' + nickname + '</span>');

    detailDiv.innerHTML = details.join('');
    info.appendChild(detailDiv);

    // 组装列表项
    item.appendChild(checkbox);
    item.appendChild(thumbContainer);
    item.appendChild(info);

    item.onclick = function () {
      var cb = this.querySelector('input[type="checkbox"]');
      if (cb.disabled) return;
      cb.checked = !cb.checked;
      __wx_batch_download_manager__.toggleSelect(cb.dataset.videoId, cb.checked);
      __update_batch_ui__();
    };

    listContainer.appendChild(item);
  }

  __update_batch_ui__();
}

function __update_batch_ui__() {
  __update_batch_counts__();
  // 更新页码
  document.getElementById('batch-current-page').textContent = __wx_batch_download_manager__.currentPage;
  document.getElementById('batch-total-pages').textContent = __wx_batch_download_manager__.getTotalPages();

  // 更新选中数量
  var selectedCount = __wx_batch_download_manager__.getSelectedVideos().length;
  document.getElementById('batch-selected-count').textContent = '已选 ' + selectedCount + ' 个';

  // 更新全选状态
  var pageVideos = __wx_batch_download_manager__.getCurrentPageVideos().filter(function (video) {
    return video.canDownload !== false && video.type !== 'live';
  });
  var allSelected = pageVideos.length > 0 && pageVideos.every(function (video) {
    return __wx_batch_download_manager__.selectedItems[video.id];
  });
  var selectAllCheckbox = document.getElementById('batch-select-all');
  if (selectAllCheckbox) {
    selectAllCheckbox.checked = allSelected;
    selectAllCheckbox.indeterminate = !allSelected && pageVideos.some(function (video) {
      return __wx_batch_download_manager__.selectedItems[video.id];
    });
    selectAllCheckbox.disabled = pageVideos.length === 0;
  }
  document.getElementById('batch-prev-page').disabled = __wx_batch_download_manager__.currentPage <= 1;
  document.getElementById('batch-next-page').disabled = __wx_batch_download_manager__.currentPage >= __wx_batch_download_manager__.getTotalPages();
  var downloadBtn = document.getElementById('batch-download-btn');
  downloadBtn.disabled = __wx_batch_download_manager__.isDownloading || selectedCount === 0;
  downloadBtn.style.opacity = downloadBtn.disabled ? '0.5' : '1';
  downloadBtn.style.cursor = downloadBtn.disabled ? 'not-allowed' : 'pointer';
}

function __format_batch_create_time__(unixSeconds) {
  if (!unixSeconds) {
    return '';
  }
  var date = new Date(unixSeconds * 1000);
  var pad = function(value) {
    return value < 10 ? '0' + value : String(value);
  };
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds());
}

function __format_batch_size_mb__(bytes) {
  if (!bytes) {
    return '';
  }
  return (bytes / (1024 * 1024)).toFixed(2) + 'MB';
}

// ==================== 批量下载 ====================
async function __batch_download_selected__() {
  var selectedVideos = __wx_batch_download_manager__.getSelectedVideos();

  if (selectedVideos.length === 0) {
    __wx_log({ level: 'error', msg: '❌ 请先选择要下载的视频' });
    return;
  }

  if (__wx_batch_download_manager__.isDownloading) {
    __wx_log({ level: 'warn', msg: '⚠️ 正在下载中，请等待...' });
    return;
  }

  // 格式化视频数据（使用 WXU.format_feed 统一格式）
  var formattedVideos = [];
  for (var i = 0; i < selectedVideos.length; i++) {
    var video = selectedVideos[i];

    // 跳过不能下载的项目（直播等）
    if (video.canDownload === false || video.type === 'live') {
      continue;
    }

    // 如果已经格式化过（有 url 和 key 字段），直接使用
    if (video.url && video.key !== undefined) {
      formattedVideos.push(video);
    } else if (video.objectDesc) {
      // 否则使用 format_feed 格式化
      var formatted = WXU.format_feed(video);
      if (formatted && formatted.type === 'media' && formatted.canDownload !== false) {
        formattedVideos.push(formatted);
      }
    }
  }

  if (formattedVideos.length === 0) {
    __wx_log({ level: 'error', msg: '❌ 没有可下载的视频' });
    return;
  }

  // 设置下载状态
  __wx_batch_download_manager__.isDownloading = true;
  __wx_batch_download_manager__.stopSignal = false;
  if (__wx_batch_download_manager__.isVisible) __update_batch_ui__();

  __wx_log({ level: 'info', msg: '🚀 开始批量下载 ' + formattedVideos.length + ' 个视频（后端并发）...' });

  // 显示进度和取消按钮
  var progressDiv = document.getElementById('batch-download-progress');
  var progressText = document.getElementById('batch-progress-text');
  var progressBar = document.getElementById('batch-progress-bar');
  var downloadBtn = document.getElementById('batch-download-btn');
  var cancelBtn = document.getElementById('batch-cancel-btn');

  if (progressDiv) progressDiv.style.display = 'block';
  if (downloadBtn) {
    downloadBtn.textContent = '下载中...';
    downloadBtn.style.opacity = '0.7';
    downloadBtn.style.cursor = 'not-allowed';
  }
  if (cancelBtn) {
    cancelBtn.style.display = 'block';
    cancelBtn.textContent = '取消';
    cancelBtn.disabled = false;
  }

  try {
    // 构建批量下载请求数据
    var batchVideos = formattedVideos.map(function(video) {
      var authorName = video.nickname || (video.contact && video.contact.nickname) || '未知作者';
      var normalizedDownload = typeof __wx_channels_normalize_batch_video_download__ === 'function'
        ? __wx_channels_normalize_batch_video_download__(video)
        : typeof __wx_channels_normalize_video_download__ === 'function'
          ? __wx_channels_normalize_video_download__(video, null)
        : {
          mode: 'original',
          url: video.url || '',
          resolution: '',
          width: 0,
          height: 0,
          fileFormat: ''
        };

      return {
        id: video.id || '',
        url: normalizedDownload.url || video.url || '',
        title: video.title || video.id || String(Date.now()),
        author: authorName,
        headers: {
          Referer: location.href,
          Origin: location.origin || 'https://channels.weixin.qq.com'
        },
        userAgent: navigator.userAgent || '',
        sourceUrl: location.href,
        key: video.key || '',
        resolution: normalizedDownload.resolution || '',
        width: normalizedDownload.width || 0,
        height: normalizedDownload.height || 0,
        fileFormat: normalizedDownload.fileFormat || '',
        durationMs: video.duration || 0,
        size: video.size || 0,
        sizeMB: __format_batch_size_mb__(video.size || 0),
        createTime: __format_batch_create_time__(video.createtime || 0),
        metricsSource: video.metricsSource || '',
        metricsObservedAt: video.metricsObservedAt || '',
        metricValues: {
          likeCount: video.likeCount,
          commentCount: video.commentCount,
          favCount: video.favCount,
          forwardCount: video.forwardCount
        }
      };
    });

    // 调用后端批量下载接口
    var response = await fetch('/__wx_channels_api/batch_start', {
      method: 'POST',
      headers: __wx_channels_batch_api_headers__(),
      body: JSON.stringify({
        videos: batchVideos,
        forceRedownload: __wx_batch_download_manager__.forceRedownload
      })
    });

    if (!response.ok) {
      throw new Error('HTTP ' + response.status + ': ' + response.statusText);
    }

    var result = await response.json();
    
    // 检查响应格式（兼容两种格式）
    var data = result.data || result;
    if (!result.success && result.code !== 0) {
      throw new Error(result.error || result.message || '启动批量下载失败');
    }

    // 保存下载目录，供页面点选模式的进度区展示
    if (data.downloadDir) {
      __wx_batch_download_manager__.downloadDir = data.downloadDir;
      __wx_page_pick__.downloadDir = data.downloadDir;
    }

    __wx_log({ level: 'info', msg: '✅ 批量下载已启动，并发数: ' + (data.concurrency || 5) });

    // 等待100ms后立即查询一次进度（避免错过快速完成的下载）
    await new Promise(function(resolve) { setTimeout(resolve, 100); });
    
    // 立即查询一次进度
    try {
      var progressRes = await fetch('/__wx_channels_api/batch_progress', {
        method: 'POST',
        headers: __wx_channels_batch_api_headers__()
      });
      if (progressRes.ok) {
        var progressData = await progressRes.json();
        var data = progressData.data || progressData;
        if (progressData.success || progressData.code === 0 || data.total !== undefined) {
          var total = data.total || 0;
          var done = data.done || 0;
          var failed = data.failed || 0;
          
          // 如果已经完成，直接显示结果并返回
          if (total > 0 && done + failed >= total) {
            __wx_log({ level: 'info', msg: '✅ 批量下载完成: 成功 ' + done + ' 个, 失败 ' + failed + ' 个' });
            __reset_batch_download_ui__();
            return;
          }
        }
      }
    } catch (e) {
      console.error('[批量下载] 初始进度查询失败:', e);
    }

    // 开始轮询进度
    var pollInterval = setInterval(async function() {
      // 检查取消信号
      if (__wx_batch_download_manager__.stopSignal) {
        clearInterval(pollInterval);
        // 调用取消接口
        try {
          await fetch('/__wx_channels_api/batch_cancel', {
            method: 'POST',
            headers: __wx_channels_batch_api_headers__()
          });
          __wx_log({ level: 'info', msg: '⏹️ 批量下载已取消' });
        } catch (e) {
          console.error('[批量下载] 取消失败:', e);
        }
        __reset_batch_download_ui__();
        return;
      }

      try {
        var progressRes = await fetch('/__wx_channels_api/batch_progress', {
          method: 'POST',
          headers: __wx_channels_batch_api_headers__()
        });

        if (progressRes.ok) {
          var progressData = await progressRes.json();
          console.log('[批量下载] 进度数据:', progressData);
          
          // 兼容两种响应格式
          var data = progressData.data || progressData;
          if (progressData.success || progressData.code === 0 || data.total !== undefined) {
            var total = data.total || 0;
            var done = data.done || 0;
            var failed = data.failed || 0;
            var skipped = data.skipped || 0;
            var running = data.running || 0;

            console.log('[批量下载] 解析后:', { total: total, done: done, failed: failed, running: running });

            // 更新进度显示
            if (progressText) {
              progressText.textContent = done + '/' + total;
              if (running > 0) {
                progressText.textContent += ' (并发: ' + running + ')';
              }
              
              // 显示当前正在下载的任务的详细进度
              if (data.currentTasks && data.currentTasks.length > 0) {
                var currentTask = data.currentTasks[0];
                if (currentTask.progress > 0) {
                  progressText.textContent += ' - ' + currentTask.progress.toFixed(1) + '%';
                }
              }
            }
            if (progressBar) {
              // 计算总体进度：已完成的 + 正在下载的平均进度
              var overallProgress = 0;
              if (total > 0) {
                // 已完成的视频占比
                overallProgress = (done / total) * 100;
                
                // 加上正在下载的视频的平均进度
                if (data.currentTasks && data.currentTasks.length > 0) {
                  var downloadingProgress = 0;
                  for (var i = 0; i < data.currentTasks.length; i++) {
                    downloadingProgress += (data.currentTasks[i].progress || 0);
                  }
                  // 平均进度
                  var avgProgress = downloadingProgress / data.currentTasks.length;
                  // 正在下载的视频占总数的比例
                  var downloadingRatio = data.currentTasks.length / total;
                  // 加到总进度中
                  overallProgress += (avgProgress * downloadingRatio);
                }
              }
              
              progressBar.style.width = overallProgress + '%';
              console.log('[批量下载] 进度条宽度:', overallProgress.toFixed(1) + '%');
            }

            // 检查是否完成
            if (total > 0 && done + failed + skipped >= total && running === 0) {
              clearInterval(pollInterval);
              var summary = '✅ 批量下载完成: 成功 ' + done + ' 个, 失败 ' + failed + ' 个';
              if (skipped > 0) {
                summary += ', 跳过 ' + skipped + ' 个（微信未提供原画，batch_quality=original）';
              }
              __wx_log({ level: 'info', msg: summary });
              __reset_batch_download_ui__();
            }
          } else {
            console.warn('[批量下载] 无效的进度数据格式:', progressData);
          }
        } else {
          console.error('[批量下载] 进度查询失败:', progressRes.status);
        }
      } catch (e) {
        console.error('[批量下载] 轮询进度失败:', e);
      }
    }, 2000); // 每2秒轮询一次

  } catch (err) {
    __wx_log({ level: 'error', msg: '❌ 批量下载失败: ' + (err.message || err) });
    console.error('[批量下载] 错误:', err);
    __reset_batch_download_ui__();
  }
}

// 重置批量下载UI状态
function __reset_batch_download_ui__() {
  __wx_batch_download_manager__.isDownloading = false;
  __wx_batch_download_manager__.stopSignal = false;

  var downloadBtn = document.getElementById('batch-download-btn');
  var cancelBtn = document.getElementById('batch-cancel-btn');
  var progressDiv = document.getElementById('batch-download-progress');
  var progressBar = document.getElementById('batch-progress-bar');

  if (downloadBtn) {
    downloadBtn.textContent = '开始下载';
    downloadBtn.style.opacity = '1';
    downloadBtn.style.cursor = 'pointer';
  }
  if (cancelBtn) {
    cancelBtn.style.display = 'none';
  }
  if (__wx_batch_download_manager__.isVisible) __update_batch_ui__();

  // 延迟隐藏进度条
  setTimeout(function () {
    if (progressDiv) progressDiv.style.display = 'none';
    if (progressBar) progressBar.style.width = '0%';
  }, 3000);
}


// ==================== 页面点选模式 ====================
// 在视频号列表页直接把缩略图当成勾选项：点击卡片即选中，选中状态与列表
// 弹窗共用 __wx_batch_download_manager__.selectedItems，两种方式可以混用。
var __wx_page_pick__ = {
  active: false,
  cards: [],          // [{el, videoId, badge, overlay}]
  observer: null,
  docClick: null,
  bar: null,
  pollTimer: null,
  downloading: false,
  progressRow: null,  // 进度区 DOM
  downloadDir: ''     // 下载保存目录
};

function __wx_page_pick_norm_text__(text) {
  return String(text == null ? '' : text)
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, '')
    .replace(/[.。…]+$/, '')
    .trim();
}

function __wx_page_pick_norm_cover__(url) {
  var value = String(url || '').trim();
  if (!value) return '';
  var cut = value.indexOf('?');
  if (cut >= 0) value = value.slice(0, cut);
  cut = value.indexOf('#');
  if (cut >= 0) value = value.slice(0, cut);
  return value.replace(/^https?:\/\//i, '');
}

// 同一个封面可能来自不同域名/协议/签名，生成多个候选 key 提高命中率：
// 完整路径（去协议去签名）、去域名路径、纯文件名。任一命中即视为同一视频。
function __wx_page_pick_cover_keys__(url) {
  var value = String(url || '').trim();
  if (!value) return [];
  var cut = value.indexOf('?');
  if (cut >= 0) value = value.slice(0, cut);
  cut = value.indexOf('#');
  if (cut >= 0) value = value.slice(0, cut);
  value = value.replace(/^https?:\/\//i, '').toLowerCase();
  var keys = [];
  if (value) keys.push(value);
  var slash = value.indexOf('/');
  if (slash >= 0) {
    var path = value.slice(slash + 1);
    if (path) keys.push(path);
    var last = path.lastIndexOf('/');
    if (last >= 0 && path.slice(last + 1)) keys.push(path.slice(last + 1));
  }
  return keys;
}

// 把页面卡片映射到采集到的视频数据。
// cards: [{title, cover}]，videos: [{id, title, thumbUrl, coverUrl}]
// 返回与 cards 等长的数组：命中为 video id，未命中为空字符串。
// 策略：1) 封面多 key 精确匹配 2) 标题包含匹配 3) 顺序兜底（卡片与视频数量接近时按位置补齐）。
function __wx_page_pick_match__(cards, videos) {
  var result = [];
  var used = {};
  var coverMap = {};
  var titles = [];

  (videos || []).forEach(function (video) {
    if (!video || !video.id) return;
    var id = String(video.id);
    var media = video.media || {};
    var covers = [video.thumbUrl, video.coverUrl, video.fullThumbUrl, media.thumbUrl, media.coverUrl];
    covers.forEach(function (cover) {
      __wx_page_pick_cover_keys__(cover).forEach(function (key) {
        if (key && !coverMap[key]) coverMap[key] = id;
      });
    });
    titles.push({ id: id, norm: __wx_page_pick_norm_text__(video.title) });
  });

  (cards || []).forEach(function (card) {
    var id = '';
    var coverKeys = __wx_page_pick_cover_keys__(card && card.cover);
    for (var k = 0; k < coverKeys.length && !id; k++) {
      var hitId = coverMap[coverKeys[k]];
      if (hitId && !used[hitId]) id = hitId;
    }
    if (!id) {
      var cardNorm = __wx_page_pick_norm_text__(card && card.title);
      if (cardNorm.length >= 2) {
        var hits = [];
        for (var i = 0; i < titles.length; i++) {
          var candidate = titles[i];
          if (!candidate.norm || used[candidate.id]) continue;
          if (candidate.norm === cardNorm ||
              candidate.norm.indexOf(cardNorm) >= 0 ||
              cardNorm.indexOf(candidate.norm) >= 0) {
            hits.push(candidate.id);
          }
        }
        if (hits.length === 1) id = hits[0];
      }
    }
    if (id) used[id] = true;
    result.push(id || '');
  });

  // 顺序兜底：只要有一个卡片强匹配成功，说明卡片与视频来自同一批数据，
  // 此时页面顺序与采集顺序一致，可用未占用的视频按位置补齐匹配不上的卡片。
  // 全部都没匹配上时不补齐——交由调用方回退到列表弹窗（避免整页错配）。
  var strongHits = result.filter(function (id) { return !!id; }).length;
  if (strongHits > 0 && result.length <= titles.length) {
    var unused = titles.filter(function (t) { return !used[t.id]; });
    var cursor = 0;
    for (var r = 0; r < result.length && cursor < unused.length; r++) {
      if (result[r]) continue;
      result[r] = unused[cursor].id;
      used[result[r]] = true;
      cursor++;
    }
  }

  return result;
}

function __wx_page_pick_card_nodes__() {
  if (typeof document === 'undefined' || !document || typeof document.querySelectorAll !== 'function') {
    return [];
  }
  var selectors = ['.card-grid .card-wrp', '.card-wrp', '[class*="card-wrp"]'];
  for (var i = 0; i < selectors.length; i++) {
    var nodes = document.querySelectorAll(selectors[i]);
    if (nodes && nodes.length > 0) return Array.prototype.slice.call(nodes);
  }
  return [];
}

function __wx_page_pick_describe__(el) {
  var titleEl = el.querySelector('.title, [class*="title"], .desc');
  var title = '';
  if (titleEl) {
    // 卡片标题常被截断到 title 属性里，优先取完整值
    title = titleEl.getAttribute('title') || titleEl.textContent || '';
  }
  var img = el.querySelector('img');
  var cover = '';
  if (img) {
    cover = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') ||
      img.getAttribute('data-original') || '';
  }
  return { el: el, title: title, cover: cover };
}

function __wx_page_pick_badge__(card) {
  var el = card.el;
  if (!el.style.position || el.style.position === 'static') {
    el.style.position = 'relative';
  }
  // 关键：MutationObserver 会在卡片 DOM 变化时触发 refresh 并重建 card 对象，
  // 导致 card.badge 引用丢失。必须直接查 DOM 复用已有节点，绝不能重复 append，
  // 否则每次 refresh 都叠加一个勾选圈，取消选中时旧的绿色 ✓ 无法清除。
  var badge = el.querySelector('.wx-page-pick-badge');
  var overlay = el.querySelector('.wx-page-pick-overlay');

  if (!badge) {
    badge = document.createElement('div');
    badge.className = 'wx-page-pick-badge';
    badge.style.cssText = 'position:absolute;top:8px;left:8px;width:24px;height:24px;border-radius:50%;' +
      'border:2px solid rgba(255,255,255,0.92);background:rgba(0,0,0,0.42);z-index:20;' +
      'display:flex;align-items:center;justify-content:center;color:#fff;font-size:14px;font-weight:700;' +
      'box-shadow:0 2px 8px rgba(0,0,0,0.35), 0 0 0 1px rgba(0,0,0,0.15);' +
      'pointer-events:none;box-sizing:border-box;transition:background .18s,border-color .18s,transform .18s;';
    el.appendChild(badge);
  }
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'wx-page-pick-overlay';
    overlay.style.cssText = 'position:absolute;inset:0;background:rgba(7,193,96,0.18);' +
      'border-radius:inherit;z-index:10;pointer-events:none;opacity:0;transition:opacity .18s;';
    el.appendChild(overlay);
  }

  card.badge = badge;
  card.overlay = overlay;
  return badge;
}

function __wx_page_pick_paint__(card) {
  var selected = !!(card.videoId && __wx_batch_download_manager__.selectedItems[card.videoId]);
  var badge = __wx_page_pick_badge__(card);
  var overlay = card.overlay;
  if (card.videoId) {
    badge.textContent = selected ? '✓' : '';
    badge.style.background = selected ? '#07c160' : 'rgba(0,0,0,0.42)';
    badge.style.borderColor = selected ? '#07c160' : 'rgba(255,255,255,0.92)';
    badge.style.transform = selected ? 'scale(1.08)' : 'scale(1)';
    card.el.style.outline = selected ? '3px solid #07c160' : '';
    card.el.style.outlineOffset = selected ? '-3px' : '';
    if (overlay) overlay.style.opacity = selected ? '1' : '0';
  } else {
    badge.textContent = '—';
    badge.style.background = 'rgba(0,0,0,0.55)';
    badge.style.borderColor = 'rgba(255,255,255,0.45)';
    badge.style.transform = 'scale(1)';
    card.el.style.outline = '';
    if (overlay) overlay.style.opacity = '0';
  }
}

function __wx_page_pick_repaint__() {
  for (var i = 0; i < __wx_page_pick__.cards.length; i++) {
    __wx_page_pick_paint__(__wx_page_pick__.cards[i]);
  }
  __wx_page_pick_update_bar__();
}

function __wx_page_pick_videos__() {
  return __wx_batch_download_manager__.videos || [];
}

function __wx_page_pick_refresh__() {
  if (!__wx_page_pick__.active) return;
  var nodes = __wx_page_pick_card_nodes__();
  if (!nodes.length) return;
  var cards = nodes.map(__wx_page_pick_describe__);
  var matched = __wx_page_pick_match__(cards, __wx_page_pick_videos__());

  __wx_page_pick__.cards = cards.map(function (card, index) {
    card.videoId = matched[index] || '';
    return card;
  });
  __wx_page_pick_repaint__();
  console.log('[页面点选] 刷新：卡片 ' + cards.length + ' 个，匹配 ' +
    matched.filter(function (id) { return !!id; }).length + ' 个');
}

function __wx_page_pick_find_card__(target) {
  var cards = __wx_page_pick__.cards;
  for (var i = 0; i < cards.length; i++) {
    if (cards[i].el === target || cards[i].el.contains(target)) return cards[i];
  }
  return null;
}

function __wx_page_pick_update_bar__() {
  var state = __wx_page_pick__;
  if (!state.countNode) return;
  if (state.downloading) return; // 下载中由进度逻辑接管文案
  var selected = __wx_batch_download_manager__.getSelectedVideos().length;
  state.countNode.textContent = '已选 ' + selected + ' 个';
  if (state.startBtn && !state.downloading) {
    state.startBtn.disabled = selected === 0;
    state.startBtn.style.opacity = selected === 0 ? '0.5' : '1';
    state.startBtn.style.cursor = selected === 0 ? 'not-allowed' : 'pointer';
  }
}

// 在工具栏下方插入进度区（进度条 + 状态文案），供下载中实时反馈。
function __wx_page_pick_progress_row__() {
  var state = __wx_page_pick__;
  if (state.progressRow) return state.progressRow;
  var row = document.createElement('div');
  row.setAttribute('id', 'wx-page-pick-progress');
  row.style.cssText = 'display:none;padding-top:10px;border-top:1px solid rgba(255,255,255,0.08);' +
    'width:100%;';
  row.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:8px;">' +
    '<span id="wx-page-pick-progress-text" style="font-size:12px;color:#07c160;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">准备中…</span>' +
    '<span id="wx-page-pick-progress-pct" style="font-size:12px;color:#9aa0a6;font-variant-numeric:tabular-nums;flex:0 0 auto;">0%</span>' +
    '</div>' +
    '<div style="background:rgba(255,255,255,0.10);height:6px;border-radius:99px;overflow:hidden;">' +
    '<div id="wx-page-pick-progress-bar" style="background:linear-gradient(90deg,#06d6a0,#07c160);height:100%;width:0%;border-radius:99px;transition:width .3s ease;"></div>' +
    '</div>' +
    '<div id="wx-page-pick-progress-current" style="font-size:11px;color:#9aa0a6;margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>' +
    '<div id="wx-page-pick-progress-dir" style="font-size:11px;color:#6f757e;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>';
  state.bar.appendChild(row);
  state.progressRow = row;
  return row;
}

function __wx_page_pick_set_progress__(text, pct, current, dir) {
  __wx_page_pick_progress_row__();
  var row = document.getElementById('wx-page-pick-progress');
  var textNode = document.getElementById('wx-page-pick-progress-text');
  var pctNode = document.getElementById('wx-page-pick-progress-pct');
  var barNode = document.getElementById('wx-page-pick-progress-bar');
  var curNode = document.getElementById('wx-page-pick-progress-current');
  var dirNode = document.getElementById('wx-page-pick-progress-dir');
  if (row) row.style.display = 'block';
  if (textNode && text) textNode.textContent = text;
  if (pctNode) pctNode.textContent = Math.round(pct) + '%';
  if (barNode) barNode.style.width = Math.max(0, Math.min(100, pct)) + '%';
  if (curNode && current) curNode.textContent = current;
  if (dirNode && dir) dirNode.textContent = dir;
}

function __wx_page_pick_make_button__(id, label, extraStyle, onClick) {
  var button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('id', id);
  button.textContent = label;
  button.style.cssText = 'flex:0 0 auto;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;' +
    'min-height:30px;padding:6px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.08);' +
    'background:rgba(255,255,255,0.08);color:#e8eaed;font-size:13px;font-weight:500;font-family:inherit;' +
    'line-height:1.2;cursor:pointer;user-select:none;transition:background .16s,transform .12s,border-color .16s;' +
    (extraStyle || '');
  button.onclick = onClick;
  // hover / active 反馈（用内联事件，避免依赖外部 CSS）
  button.onmouseenter = function () {
    if (!button.disabled) button.style.background = 'rgba(255,255,255,0.16)';
  };
  button.onmouseleave = function () {
    if (!button.disabled) button.style.background = 'rgba(255,255,255,0.08)';
  };
  return button;
}

function __wx_page_pick_build_bar__() {
  var state = __wx_page_pick__;
  var bar = document.createElement('div');
  bar.setAttribute('id', 'wx-page-pick-bar');
  // 外层改为纵向布局：第一行按钮、第二行进度，彻底解决按钮被挤压竖排的问题
  bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:22px;z-index:100000;' +
    'display:flex;flex-direction:column;gap:10px;max-width:calc(100vw - 32px);' +
    'background:rgba(24,26,31,0.94);color:#e8eaed;' +
    'padding:12px 16px;border-radius:14px;border:1px solid rgba(255,255,255,0.09);' +
    'box-shadow:0 12px 40px rgba(0,0,0,0.55), 0 2px 8px rgba(0,0,0,0.3);' +
    'backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);' +
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;font-size:13px;';

  // ---- 第一行：已选数量 + 操作按钮（nowrap 横向排列）----
  var actions = document.createElement('div');
  actions.setAttribute('id', 'wx-page-pick-actions');
  actions.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:nowrap;white-space:nowrap;';

  var countNode = document.createElement('span');
  countNode.setAttribute('id', 'wx-page-pick-count');
  countNode.style.cssText = 'flex:0 0 auto;font-size:13px;font-weight:600;color:#07c160;' +
    'padding:4px 10px;background:rgba(7,193,96,0.12);border-radius:8px;margin-right:2px;';
  countNode.textContent = '已选 0 个';
  actions.appendChild(countNode);

  actions.appendChild(__wx_page_pick_make_button__('wx-page-pick-all', '全选', '', function () {
    var videos = __wx_page_pick_videos__();
    for (var i = 0; i < videos.length; i++) {
      var video = videos[i];
      if (!video || !video.id || video.canDownload === false || video.type === 'live') continue;
      __wx_batch_download_manager__.toggleSelect(video.id, true);
    }
    __wx_page_pick_repaint__();
  }));

  actions.appendChild(__wx_page_pick_make_button__('wx-page-pick-clear', '清空', '', function () {
    __wx_batch_download_manager__.selectedItems = {};
    __wx_page_pick_repaint__();
  }));

  var startBtn = __wx_page_pick_make_button__('wx-page-pick-start', '开始下载',
    'background:#07c160;border-color:#07c160;color:#fff;font-weight:600;', function () {
      if (__wx_page_pick__.downloading) return;
      if (__wx_batch_download_manager__.getSelectedVideos().length === 0) return;
      __wx_page_pick__.downloading = true;
      __wx_page_pick_set_progress__('正在提交下载任务…', 0, '', '');
      var btn = __wx_page_pick__.startBtn;
      if (btn) {
        btn.disabled = true;
        btn.style.opacity = '0.6';
        btn.textContent = '下载中...';
      }
      __batch_download_selected__().catch(function (err) {
        console.error('[页面点选] 启动批量下载失败:', err);
        __wx_page_pick_set_progress__('❌ 启动失败：' + (err.message || err), 0, '', '');
        __wx_page_pick__.downloading = false;
        if (btn) {
          btn.disabled = false;
          btn.style.opacity = '1';
          btn.textContent = '开始下载';
        }
      }).then(function () {
        __wx_page_pick_poll__();
      });
    });
  actions.appendChild(startBtn);

  // 打开下载文件夹：后端接口按下载根目录解析，传 "." 即打开根目录
  actions.appendChild(__wx_page_pick_make_button__('wx-page-pick-folder', '📂 打开文件夹',
    'background:rgba(59,130,246,0.16);border-color:rgba(59,130,246,0.35);color:#93c5fd;', function () {
      __wx_page_pick_open_folder__(this);
    }));

  actions.appendChild(__wx_page_pick_make_button__('wx-page-pick-list', '列表', '', function () {
    var videos = __wx_page_pick_videos__();
    var title = __wx_batch_download_manager__.title;
    __wx_page_pick_exit__(true);
    __show_batch_download_ui__(videos, title);
  }));

  actions.appendChild(__wx_page_pick_make_button__('wx-page-pick-exit', '退出', '', function () {
    __wx_page_pick_exit__(false);
  }));

  bar.appendChild(actions);

  document.body.appendChild(bar);
  state.bar = bar;
  state.countNode = countNode;
  state.startBtn = startBtn;
  return bar;
}

// 打开下载文件夹：复用后端 /open_folder 接口，传 "." 打开下载根目录。
// 若已拿到具体 downloadDir 则优先用它（例如某个作者的子目录）。
function __wx_page_pick_open_folder__(btn) {
  if (typeof fetch !== 'function') return;
  var target = __wx_page_pick__.downloadDir || '.';
  var origText = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '打开中…'; }
  fetch('/__wx_channels_api/open_folder', {
    method: 'POST',
    headers: __wx_channels_batch_api_headers__(),
    body: JSON.stringify({ path: target })
  })
    .then(function (res) { return res.json().catch(function () { return null; }); })
    .then(function (data) {
      if (btn) {
        btn.disabled = false;
        if (data && data.success) {
          btn.textContent = '✓ 已打开';
        } else {
          btn.textContent = '打开失败';
          var reason = (data && (data.error || data.message)) || '未知原因';
          __wx_log({ level: 'warn', msg: '打开下载文件夹失败: ' + reason });
        }
        setTimeout(function () { if (btn) btn.textContent = origText; }, 1600);
      }
    })
    .catch(function (err) {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '打开失败';
        setTimeout(function () { if (btn) btn.textContent = origText; }, 1600);
      }
      __wx_log({ level: 'warn', msg: '打开下载文件夹失败: ' + (err.message || err) });
    });
}

function __wx_page_pick_poll__() {
  var state = __wx_page_pick__;
  if (state.pollTimer) return;
  __wx_page_pick_progress_row__();
  __wx_page_pick_set_progress__('正在启动下载…', 0, '', '');
  state.pollTimer = setInterval(function () {
    fetch('/__wx_channels_api/batch_progress', {
      method: 'POST',
      headers: __wx_channels_batch_api_headers__()
    })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (resp) {
        var data = resp && (resp.data || resp);
        if (!data) return;
        var total = data.total || 0;
        var done = data.done || 0;
        var failed = data.failed || 0;
        var skipped = data.skipped || 0;
        var running = data.running || 0;
        var finished = done + failed + skipped;
        var pct = total > 0 ? (finished / total) * 100 : 0;

        // 当前正在下载的任务（并发时展示第一个 + 数量）
        var currentTasks = data.currentTasks || [];
        var currentText = '';
        if (state.countNode) {
          state.countNode.textContent = '进度 ' + finished + '/' + total +
            (running ? '（下载中 ' + running + '）' : '');
        }
        if (currentTasks.length > 0) {
          var first = currentTasks[0];
          var partProgress = typeof first.progress === 'number' ? first.progress : 0;
          currentText = '正在下载：' + (first.title || first.id || '未命名') +
            (partProgress > 0 ? ' · ' + partProgress.toFixed(0) + '%' : '') +
            (currentTasks.length > 1 ? '（其余 ' + (currentTasks.length - 1) + ' 个并行）' : '');
          // 把正在下载任务的平均进度叠加到总进度，进度条更平滑
          if (running > 0) {
            var sum = 0;
            for (var i = 0; i < currentTasks.length; i++) {
              sum += typeof currentTasks[i].progress === 'number' ? currentTasks[i].progress : 0;
            }
            pct += (sum / currentTasks.length) * (running / total);
          }
        } else if (state.downloading && total > 0 && finished < total) {
          currentText = '队列处理中，请稍候…';
        }

        var dirText = state.downloadDir ? '保存到：' + state.downloadDir : '';
        __wx_page_pick_set_progress__(
          '已完成 ' + finished + '/' + total +
            (failed ? ' · 失败 ' + failed : '') +
            (skipped ? ' · 跳过 ' + skipped : ''),
          pct, currentText, dirText
        );

        if (total > 0 && finished >= total && running === 0) {
          clearInterval(state.pollTimer);
          state.pollTimer = null;
          state.downloading = false;
          __wx_page_pick_set_progress__(
            '✅ 全部完成：成功 ' + done + ' · 失败 ' + failed + ' · 跳过 ' + skipped,
            100, '共 ' + total + ' 个任务已处理完毕', dirText
          );
          if (state.startBtn) {
            state.startBtn.textContent = '开始下载';
            state.startBtn.disabled = false;
            state.startBtn.style.opacity = '1';
            state.startBtn.style.cursor = 'pointer';
          }
          __wx_log({
            level: 'info',
            msg: '✅ 批量下载完成：成功 ' + done + ' 个，失败 ' + failed + ' 个，跳过 ' + skipped + ' 个' +
              (state.downloadDir ? '，保存到 ' + state.downloadDir : '')
          });
        }
      })
      .catch(function (err) {
        console.warn('[页面点选] 进度查询失败:', err);
        if (state.countNode) state.countNode.textContent = '进度查询中…';
      });
  }, 1500);
}


// 进入点选模式；返回 false 表示页面结构没识别出来，调用方应回退到列表弹窗。
function __wx_page_pick_enter__(videos, title) {
  var nodes = __wx_page_pick_card_nodes__();
  if (!nodes.length) {
    console.log('[页面点选] 未找到视频卡片，回退列表模式');
    return false;
  }
  if (!videos || !videos.length) return false;

  __wx_page_pick_exit__(true);

  // 同一批数据不清空已有勾选：从列表弹窗切过来时保留用户已经选好的内容。
  var manager = __wx_batch_download_manager__;
  var sameSet = manager.videos.length === videos.length && videos.every(function (video, index) {
    return manager.videos[index] && manager.videos[index].id === video.id;
  });
  if (sameSet) {
    if (title) manager.title = title;
  } else {
    manager.setVideos(videos, title || '视频列表');
  }
  manager.isVisible = false;

  var cards = nodes.map(__wx_page_pick_describe__);
  var matched = __wx_page_pick_match__(cards, __wx_page_pick_videos__());
  var hit = matched.filter(function (id) { return !!id; }).length;
  if (hit === 0) {
    console.log('[页面点选] 卡片无法匹配到视频数据，回退列表模式');
    return false;
  }

  __wx_page_pick__.active = true;
  __wx_page_pick__.cards = cards.map(function (card, index) {
    card.videoId = matched[index] || '';
    return card;
  });
  __wx_page_pick_repaint__();
  __wx_page_pick_build_bar__();
  __wx_page_pick_update_bar__();

  // 拦截卡片点击：默认行为是打开视频，点选模式下改为切换选中；按住 Alt 仍然打开。
  __wx_page_pick__.docClick = function (event) {
    if (!__wx_page_pick__.active) return;
    var state = __wx_page_pick__;

    // 底部工具栏的按钮点击主动分发：微信视频号页面在捕获阶段可能先调用
    // stopImmediatePropagation，导致按钮的 onclick（冒泡阶段）永远收不到。
    // 这里在同一个捕获监听器里识别并立即执行，保证「退出/开始下载」等按钮始终可用。
    if (state.bar && typeof state.bar.contains === 'function' && state.bar.contains(event.target)) {
      var btn = event.target;
      while (btn && btn !== state.bar && !btn.id) btn = btn.parentNode;
      if (btn && btn !== state.bar && typeof btn.onclick === 'function') {
        event.preventDefault();
        event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        btn.onclick();
      }
      return;
    }

    var card = __wx_page_pick_find_card__(event.target);
    if (!card) return;
    if (event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    if (!card.videoId) {
      __wx_log({ level: 'warn', msg: '⚠️ 这条内容未能匹配到下载数据，暂不可选' });
      return;
    }
    var selected = !!__wx_batch_download_manager__.selectedItems[card.videoId];
    __wx_batch_download_manager__.toggleSelect(card.videoId, !selected);
    __wx_page_pick_repaint__();
  };
  document.addEventListener('click', __wx_page_pick__.docClick, true);

  // 滚动加载的新卡片自动补上勾选圈
  try {
    var grid = nodes[0].parentNode;
    if (grid && typeof MutationObserver === 'function') {
      var refreshTimer = null;
      // 只关心"新卡片节点"的加入；忽略我们给卡片加勾选圈/改样式造成的属性变动，
      // 否则会形成 变动->refresh->再变动 的死循环（之前勾选圈叠加的根因）。
      function isPickNoise(record) {
        if (record.type === 'attributes') return true; // style 变化一律忽略
        var added = record.addedNodes || [];
        var removed = record.removedNodes || [];
        for (var j = 0; j < added.length; j++) {
          if (added[j].nodeType === 1 &&
              (added[j].className === 'wx-page-pick-badge' || added[j].className === 'wx-page-pick-overlay')) {
            return true;
          }
        }
        for (var k = 0; k < removed.length; k++) {
          if (removed[k].nodeType === 1 &&
              (removed[k].className === 'wx-page-pick-badge' || removed[k].className === 'wx-page-pick-overlay')) {
            return true;
          }
        }
        return false;
      }
      __wx_page_pick__.observer = new MutationObserver(function (records) {
        var meaningful = false;
        for (var i = 0; i < records.length; i++) {
          if (!isPickNoise(records[i])) { meaningful = true; break; }
        }
        if (!meaningful) return;
        if (refreshTimer) return;
        refreshTimer = setTimeout(function () {
          refreshTimer = null;
          __wx_page_pick_refresh__();
        }, 200);
      });
      __wx_page_pick__.observer.observe(grid, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    }
  } catch (err) {
    console.warn('[页面点选] 监听列表变化失败:', err);
  }

  __wx_log({ level: 'info', msg: '🖱️ 已进入页面点选：卡片 ' + cards.length + ' 个，匹配 ' + hit + ' 个，点击缩略图即可勾选（Alt+点击仍可打开视频）' });
  return true;
}

function __wx_page_pick_exit__(keepSelection) {
  if (__wx_page_pick__.docClick) {
    document.removeEventListener('click', __wx_page_pick__.docClick, true);
    __wx_page_pick__.docClick = null;
  }
  if (__wx_page_pick__.observer) {
    __wx_page_pick__.observer.disconnect();
    __wx_page_pick__.observer = null;
  }
  if (__wx_page_pick__.pollTimer) {
    clearInterval(__wx_page_pick__.pollTimer);
    __wx_page_pick__.pollTimer = null;
  }
  for (var i = 0; i < __wx_page_pick__.cards.length; i++) {
    var card = __wx_page_pick__.cards[i];
    var el = card.el;
    // 按 DOM 查询清除，兼容 card 对象被 refresh 重建、引用丢失的情况
    var badges = el.querySelectorAll ? el.querySelectorAll('.wx-page-pick-badge') : [];
    for (var b = 0; b < badges.length; b++) {
      if (badges[b].parentNode) badges[b].parentNode.removeChild(badges[b]);
    }
    var overlays = el.querySelectorAll ? el.querySelectorAll('.wx-page-pick-overlay') : [];
    for (var o = 0; o < overlays.length; o++) {
      if (overlays[o].parentNode) overlays[o].parentNode.removeChild(overlays[o]);
    }
    if (card.badge && card.badge.parentNode) card.badge.parentNode.removeChild(card.badge);
    if (card.overlay && card.overlay.parentNode) card.overlay.parentNode.removeChild(card.overlay);
    card.badge = null;
    card.overlay = null;
    el.style.outline = '';
    el.style.outlineOffset = '';
  }
  __wx_page_pick__.cards = [];
  if (__wx_page_pick__.bar && __wx_page_pick__.bar.parentNode) {
    __wx_page_pick__.bar.parentNode.removeChild(__wx_page_pick__.bar);
  }
  __wx_page_pick__.bar = null;
  __wx_page_pick__.countNode = null;
  __wx_page_pick__.startBtn = null;
  __wx_page_pick__.progressRow = null;
  __wx_page_pick__.downloading = false;
  __wx_page_pick__.active = false;
  if (!keepSelection) {
    __wx_batch_download_manager__.selectedItems = {};
  }
}

console.log('[batch_download.js] 通用批量下载模块加载完成');
