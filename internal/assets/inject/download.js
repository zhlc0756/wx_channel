/**
 * @file 下载功能模块
 */
console.log('[download.js] 加载下载模块');

function __wx_channels_parse_video_size__(value) {
  if (typeof value === 'number') {
    return isFinite(value) && value > 0 ? Math.round(value) : 0;
  }

  var text = String(value || '').trim();
  if (!text) return 0;

  var match = text.match(/^([0-9]+(?:\.[0-9]+)?)\s*(B|KB|MB|GB)?$/i);
  if (!match) return 0;

  var number = Number(match[1]);
  if (!isFinite(number) || number <= 0) return 0;

  var unit = (match[2] || 'B').toUpperCase();
  var multiplier = unit === 'GB' ? 1024 * 1024 * 1024
    : unit === 'MB' ? 1024 * 1024
      : unit === 'KB' ? 1024
        : 1;
  return Math.round(number * multiplier);
}

function __wx_channels_get_expected_video_size__(profile) {
  if (!profile) return 0;

  var media = profile.media || {};
  var candidates = [
    media.fullFileSize,
    media.duplicateFileSize,
    profile.fullFileSize,
    media.fileSize,
    media.cdnFileSize,
    profile.fileSize,
    profile.size
  ];

  for (var i = 0; i < candidates.length; i++) {
    var size = __wx_channels_parse_video_size__(candidates[i]);
    if (size > 0) return size;
  }
  return 0;
}

// ==================== 下载函数 ====================

// 浏览器直连无法获知用户实际的下载目录，因此使用与后端相同的标题预算；
// 后端会在已知作者目录后进一步按完整路径收紧预算。
var __WX_CHANNELS_MAX_DOWNLOAD_FILENAME_BODY_UTF16__ = 180;

function __wx_channels_clean_download_filename__(filename) {
  var cleaned = String(filename == null ? '' : filename)
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#34;/gi, '"')
    .replace(/&[a-zA-Z0-9#]+;/g, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_')
    .trim()
    .replace(/[ .]+$/g, '');

  return cleaned || ('video_' + Date.now());
}

function __wx_channels_truncate_download_filename_utf16__(value, maxUnits) {
  var text = String(value == null ? '' : value);
  if (maxUnits <= 0) return '';
  if (text.length <= maxUnits) return text;

  var end = maxUnits;
  var code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

function __wx_channels_prepare_download_filename__(filename, requiredSuffix, extension) {
  var cleaned = __wx_channels_clean_download_filename__(filename);
  var suffix = String(requiredSuffix || '');
  var ext = String(extension || '');
  var lowerCleaned = cleaned.toLowerCase();
  var lowerExt = ext.toLowerCase();

  if (ext && lowerCleaned.slice(-lowerExt.length) === lowerExt) {
    cleaned = cleaned.slice(0, cleaned.length - ext.length);
  }

  var base = cleaned;
  if (suffix && base.slice(-suffix.length) !== suffix) suffix = '';

  var title = suffix ? base.slice(0, base.length - suffix.length) : base;
  title = __wx_channels_truncate_download_filename_utf16__(
    title,
    __WX_CHANNELS_MAX_DOWNLOAD_FILENAME_BODY_UTF16__
  ).replace(/[ .]+$/g, '');

  if (!title && !suffix) title = 'video';
  return title + suffix;
}

/** 下载图片 */
async function __wx_channels_download3(profile, filename) {
  console.log("__wx_channels_download3");
  await __wx_load_script("https://res.wx.qq.com/t/wx_fed/cdn_libs/res/FileSaver.min.js");
  await __wx_load_script("https://res.wx.qq.com/t/wx_fed/cdn_libs/res/jszip.min.js");

  var zip = new JSZip();
  zip.file("contact.txt", JSON.stringify(profile.contact, null, 2));
  var folder = zip.folder("images");

  var fetchPromises = profile.files.map(function (f, index) {
    return fetch(f.url).then(function (response) {
      return response.blob();
    }).then(function (blob) {
      folder.file((index + 1) + ".png", blob);
    });
  });

  try {
    await Promise.all(fetchPromises);
    var content = await zip.generateAsync({ type: "blob" });
    saveAs(content, filename + ".zip");
  } catch (err) {
    __wx_log({ msg: "下载失败\n" + err.message });
  }
}

function __wx_channels_export_current_raw_json__() {
  var store = window.__wx_channels_store__ || {};
  var profile = store.profile || null;
  var rawFeed = store.rawFeed || null;
  var rawProfile = store.rawProfile || profile || null;

  if (!rawFeed && !rawProfile) {
    __wx_log({ level: 'error', msg: '❌ 当前没有可导出的原始视频数据' });
    alert('当前没有可导出的原始视频数据');
    return;
  }

  var payload = {
    exportedAt: new Date().toISOString(),
    pageUrl: location.href,
    profile: rawProfile,
    rawFeed: rawFeed
  };

  var title = (profile && (profile.title || profile.id)) || 'current_video';
  var safeTitle = String(title)
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'current_video';

  var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = safeTitle + '_raw.json';
  a.click();
  URL.revokeObjectURL(url);

  __wx_log({ msg: '📤 已导出当前视频原始数据 JSON' });
}

function __wx_channels_get_true_original_url__(profile) {
  if (!profile) return '';

  var media = profile.media || {};
  var candidates = [
    media.fullUrl,
    media.fullURL,
    profile.fullUrl,
    profile.fullURL
  ];

  for (var i = 0; i < candidates.length; i++) {
    var candidate = String(candidates[i] || '').trim();
    if (/^https?:\/\//i.test(candidate)) return candidate;
  }
  return '';
}

function __wx_channels_build_original_video_url__(rawUrl) {
  var source = String(rawUrl || '').trim();
  if (!source) return '';

  var baseOrigin = window.location && window.location.origin ? window.location.origin : 'http://localhost';
  var parsed = null;
  try {
    parsed = new URL(source, baseOrigin);
  } catch (err) {
    try {
      parsed = new URL(decodeURIComponent(source), baseOrigin);
    } catch (decodeErr) {
      __wx_log({ level: 'warn', msg: '⚠️ 原始视频链接归一化失败<' + (decodeErr && decodeErr.message ? decodeErr.message : decodeErr) + '>' });
      return source;
    }
  }

  // The complete signed query is required by the video endpoint. Keep every
  // parameter and only remove the legacy rendition marker.
  parsed.searchParams.delete('X-snsvideoflag');
  return parsed.toString();
}

function __wx_channels_get_original_video_url__(profile) {
  if (!profile) return '';

  var candidate = __wx_channels_get_true_original_url__(profile) || __wx_channels_select_video_url__(profile);
  if (!/^https?:\/\//i.test(String(candidate || '').trim())) return '';
  return __wx_channels_build_original_video_url__(candidate);
}

function __wx_channels_has_true_original__(profile) {
  // A signed playable URL is only a rendition entry point. Treat it as the
  // original stream when the page exposes an explicit fullUrl; otherwise the
  // caller must select a concrete media.spec such as xWT111.
  var candidate = __wx_channels_get_true_original_url__(profile);
  return /^https?:\/\//i.test(String(candidate || '').trim());
}

function __wx_channels_get_best_available_spec__(profile) {
  var specs = profile && Array.isArray(profile.spec) ? profile.spec : [];
  var best = null;
  var bestScore = -1;
  var bestIndex = -1;

  for (var i = 0; i < specs.length; i++) {
    var spec = specs[i];
    if (!spec || !spec.fileFormat) continue;

    var videoBitrate = Number(spec.videoBitrate || 0);
    var audioBitrate = Number(spec.audioBitrate || 0);
    var bitRate = videoBitrate + audioBitrate;
    if (bitRate <= 0) bitRate = Number(spec.bitRate || 0);

    var score = bitRate > 0 ? bitRate : 0;
    // The upstream feed orders specs from highest to lowest when bitrate
    // metadata is absent. Keep that ordering as the stable tie-breaker.
    if (!best || score > bestScore || (score === bestScore && i < bestIndex)) {
      best = spec;
      bestScore = score;
      bestIndex = i;
    }
  }

  return best;
}

function __wx_channels_primary_download_label__(profile) {
  if (__wx_channels_has_true_original__(profile)) return '原始视频';

  var best = __wx_channels_get_best_available_spec__(profile);
  if (best && best.fileFormat) return '最高可用画质 (' + best.fileFormat + ')';
  return '原始流不可用';
}

function __wx_channels_append_query_param__(url, key, value) {
  if (!url || !key) return url || '';

  var separator = url.indexOf('?') >= 0 ? '&' : '?';
  return url + separator + key + '=' + encodeURIComponent(value);
}

function __wx_channels_remove_legacy_original_marker__(rawUrl) {
  var source = String(rawUrl || '').trim();
  if (!source || source.indexOf('X-snsvideoflag=original') < 0) return source;

  try {
    var baseOrigin = window.location && window.location.origin ? window.location.origin : 'http://localhost';
    var parsed = new URL(source, baseOrigin);
    if (parsed.searchParams.get('X-snsvideoflag') !== 'original') return source;
    parsed.searchParams.delete('X-snsvideoflag');
    return parsed.toString();
  } catch (err) {
    __wx_log({ level: 'warn', msg: '⚠️ 旧版原始视频标记清理失败<' + (err && err.message ? err.message : err) + '>' });
    return source;
  }
}

function __wx_channels_get_profile_video_dimensions__(profile) {
  var media = profile && profile.media ? profile.media : {};
  var width = Number((profile && profile.width) || media.fullWidth || media.width || 0);
  var height = Number((profile && profile.height) || media.fullHeight || media.height || 0);

  return {
    width: width > 0 ? width : 0,
    height: height > 0 ? height : 0
  };
}

function __wx_channels_join_video_url_parts__(baseUrl, urlToken) {
  var base = String(baseUrl || '').trim();
  var token = String(urlToken || '').trim();
  if (!base) return token;
  if (!token) return base;
  if (/^https?:\/\//i.test(token)) return token;
  if (/%(?:26|3d|3f)/i.test(token)) {
    // Decode only query structure markers. Decoding the complete fragment
    // would turn escaped signature bytes such as %2F into different text.
    token = token
      .replace(/%26/gi, '&')
      .replace(/%3d/gi, '=')
      .replace(/%3f/gi, '?');
  }
  if (/^https?:\/\//i.test(token)) return token;

  var fragment = '';
  var fragmentIndex = base.indexOf('#');
  if (fragmentIndex >= 0) {
    fragment = base.substring(fragmentIndex);
    base = base.substring(0, fragmentIndex);
  }
  var query = token.replace(/^[?&]+/, '');
  if (!query) return base + fragment;
  var separator = base.indexOf('?') >= 0 ? '&' : '?';
  if (/[?&]$/.test(base)) separator = '';
  return base + separator + query + fragment;
}

function __wx_channels_video_url_score__(rawUrl) {
  var source = String(rawUrl || '').trim();
  if (!source) return 0;

  var signatureKeys = {
    encfilekey: true,
    token: true,
    basedata: true,
    sign: true,
    web: true,
    extg: true,
    svrbypass: true,
    svrnonce: true
  };

  try {
    var baseOrigin = window.location && window.location.origin ? window.location.origin : 'http://localhost';
    var parsed = new URL(source, baseOrigin);
    var score = 0;
    parsed.searchParams.forEach(function (value, key) {
      if (!value || key === 'X-snsvideoflag') return;
      score += signatureKeys[key] ? 100 : 1;
    });
    return score;
  } catch (err) {
    var query = source.indexOf('?') >= 0 ? source.substring(source.indexOf('?') + 1) : '';
    return query ? query.split('&').filter(function (part) { return part; }).length : 0;
  }
}

function __wx_channels_select_video_url__(profile) {
  if (!profile) return '';

  var candidates = [];
  function addCandidate(value) {
    var candidate = String(value || '').trim();
    if (candidate) candidates.push(candidate);
  }

  addCandidate(profile.url);
  addCandidate(__wx_channels_join_video_url_parts__(profile.originalUrl || profile.original_url, profile.urlToken || profile.url_token || profile.urltoken));
  addCandidate(profile.originalUrl || profile.original_url);

  var media = profile.media || {};
  addCandidate(media.url);
  addCandidate(__wx_channels_join_video_url_parts__(media.url, media.urlToken || media.url_token || media.urltoken));
  addCandidate(media.fullUrl || media.fullURL || media.full_url);
  addCandidate(profile.fullUrl || profile.fullURL || profile.full_url);

  var selected = '';
  var selectedScore = 0;
  for (var i = 0; i < candidates.length; i++) {
    var score = __wx_channels_video_url_score__(candidates[i]);
    if (!selected || score > selectedScore) {
      selected = candidates[i];
      selectedScore = score;
    }
  }
  return selected;
}

function __wx_channels_normalize_video_download__(profile, spec) {
  var normalized = {
    mode: 'original',
    url: '',
    resolution: '',
    width: 0,
    height: 0,
    fileFormat: '',
    qualityInfo: '',
    spec: spec || null
  };

  if (!profile) {
    return normalized;
  }

  var originalCandidate = __wx_channels_remove_legacy_original_marker__(
    __wx_channels_select_video_url__(profile)
  );
  normalized.url = __wx_channels_get_original_video_url__(profile);

  var explicitSpec = spec && spec.fileFormat && String(spec.fileFormat).toLowerCase() !== 'original' ? spec : null;
  if (explicitSpec) {
    normalized.mode = 'specific';
    normalized.fileFormat = explicitSpec.fileFormat || '';
    normalized.width = Number(explicitSpec.width || 0);
    normalized.height = Number(explicitSpec.height || 0);
    normalized.qualityInfo = normalized.fileFormat;

    if (normalized.width > 0 && normalized.height > 0) {
      normalized.resolution = normalized.width + 'x' + normalized.height;
      normalized.qualityInfo += '_' + normalized.resolution;
    }

    normalized.url = __wx_channels_append_query_param__(originalCandidate, 'X-snsvideoflag', normalized.fileFormat);
    return normalized;
  }

  var originalDimensions = __wx_channels_get_profile_video_dimensions__(profile);
  normalized.width = originalDimensions.width;
  normalized.height = originalDimensions.height;
  if (normalized.width > 0 && normalized.height > 0) {
    normalized.resolution = normalized.width + 'x' + normalized.height;
  }

  return normalized;
}

function __wx_channels_normalize_batch_video_download__(profile) {
  var spec = null;
  if (!__wx_channels_has_true_original__(profile)) {
    spec = __wx_channels_get_best_available_spec__(profile);
  }
  return __wx_channels_normalize_video_download__(profile, spec);
}

async function __wx_channels_download_via_backend__(profile, filename, normalized) {
  var authorName = profile.nickname || (profile.contact && profile.contact.nickname) || '未知作者';
  var hasKey = !!(profile.key && profile.key.length > 0);
  var expectedSize = normalized.mode === 'original'
    ? __wx_channels_get_expected_video_size__(profile)
    : 0;
  var requestData = {
    videoUrl: normalized.url,
    videoId: profile.id || '',
    // 文件名是落盘投影，数据库和下载记录应保留原始标题。
    title: profile.title || profile.id || filename,
    author: authorName,
    sourceUrl: location.href,
    userAgent: navigator.userAgent || '',
    headers: {
      'Referer': location.href,
      'Origin': location.origin || 'https://channels.weixin.qq.com'
    },
    key: profile.key || '',
    forceSave: false,
    resolution: normalized.resolution,
    width: normalized.width,
    height: normalized.height,
    fileFormat: normalized.fileFormat,
    expectedSize: expectedSize,
    metricsSource: profile.metricsSource || '',
    metricsObservedAt: profile.metricsObservedAt || '',
    metricValues: {
      playCount: profile.playCount,
      likeCount: profile.likeCount,
      commentCount: profile.commentCount,
      favCount: profile.favCount,
      forwardCount: profile.forwardCount
    },
    likeCount: profile.likeCount || 0,
    commentCount: profile.commentCount || 0,
    forwardCount: profile.forwardCount || 0,
    favCount: profile.favCount || 0
  };

  var headers = { 'Content-Type': 'application/json' };
  if (window.__WX_LOCAL_TOKEN__) {
    headers['X-Local-Auth'] = window.__WX_LOCAL_TOKEN__;
  }

  var initialTaskId = requestData.videoId || ('dl_tmp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
  var ui = typeof __wx_single_download_ui__ !== 'undefined' ? __wx_single_download_ui__ : null;
  if (ui) {
    ui.begin(initialTaskId, {
      title: requestData.title || filename,
      author: authorName
    });
  }

  __wx_log({ level: 'info', msg: '🚀 使用 Gopeed 后端下载: ' + filename.substring(0, 30) + '...' });
  var response;
  try {
    response = await fetch('/__wx_channels_api/download_video', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(requestData)
    });
  } catch (netErr) {
    if (ui) {
      ui.fail(initialTaskId, (netErr && netErr.message) || '网络请求失败');
    }
    throw netErr;
  }

  var data = null;
  try {
    data = await response.json();
  } catch (err) {
    if (ui) {
      ui.fail(initialTaskId, '后端下载响应不是有效 JSON');
    }
    throw new Error('后端下载响应不是有效 JSON');
  }

  if (!response.ok || !data || !data.success) {
    var errMsg = (data && (data.error || data.message)) || ('HTTP ' + response.status);
    if (ui) {
      ui.fail(initialTaskId, errMsg);
    }
    throw new Error(errMsg);
  }

  var effectiveTaskId = (data.videoId && String(data.videoId)) || initialTaskId;
  if (ui) {
    if (effectiveTaskId !== initialTaskId) {
      ui.rebind(initialTaskId, effectiveTaskId);
    }
    if (data.skipped) {
      ui.complete(effectiveTaskId, {
        title: requestData.title || filename,
        path: data.path || '',
        relativePath: data.relativePath || '',
        size: data.size || 0,
        skipped: true,
        decrypted: hasKey
      });
    } else if (data.started) {
      ui.markStarted(effectiveTaskId, {
        saveDir: data.saveDir || ''
      });
    } else {
      ui.complete(effectiveTaskId, {
        title: requestData.title || filename,
        path: data.path || '',
        relativePath: data.relativePath || '',
        size: data.size || 0,
        skipped: false,
        decrypted: hasKey
      });
    }
  }

  var msg = data.skipped
    ? '⏭️ 文件已存在，跳过下载'
    : (data.started ? '⏳ 后端下载任务已在后台启动' : (hasKey ? '✓ 视频已下载并解密' : '✓ 视频已下载'));
  __wx_log({ level: 'info', msg: msg });
  return data;
}

// ==================== 单视频下载进度浮窗 ====================
var __wx_single_download_ui__ = (function () {
  var PANEL_ID = 'wx-single-download-panel';
  var MAX_ITEMS = 5;
  var POLL_INTERVAL_MS = 1200;
  var STALE_WS_MS = 800;

  var state = {
    tasks: Object.create(null),
    order: [],
    listenersBound: false,
    pollTimer: null
  };

  function hasFullDOM() {
    return typeof document !== 'undefined' &&
      document &&
      document.body &&
      typeof document.createElement === 'function' &&
      typeof document.getElementById === 'function';
  }

  function formatMB(bytes) {
    if (!bytes || bytes <= 0) return '0.0 MB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function formatSpeed(bytesPerSec) {
    if (!bytesPerSec || bytesPerSec <= 0) return '';
    if (bytesPerSec >= 1024 * 1024) {
      return (bytesPerSec / (1024 * 1024)).toFixed(1) + ' MB/s';
    }
    if (bytesPerSec >= 1024) {
      return (bytesPerSec / 1024).toFixed(0) + ' KB/s';
    }
    return Math.round(bytesPerSec) + ' B/s';
  }

  function buildAuthHeaders(jsonContent) {
    var h = {};
    if (jsonContent) h['Content-Type'] = 'application/json';
    if (typeof window !== 'undefined' && window.__WX_LOCAL_TOKEN__) {
      h['X-Local-Auth'] = window.__WX_LOCAL_TOKEN__;
    }
    return h;
  }

  function bindGlobalListeners() {
    if (state.listenersBound) return;
    if (typeof document === 'undefined' || !document || typeof document.addEventListener !== 'function') {
      return;
    }
    state.listenersBound = true;

    document.addEventListener('wx_download_progress', function (e) {
      var detail = e && e.detail;
      if (!detail || !detail.videoId) return;
      var task = state.tasks[detail.videoId];
      if (!task || task.status === 'completed' || task.status === 'failed' || task.status === 'canceled') {
        return;
      }
      var pct = Number(detail.percentage);
      if (isNaN(pct)) pct = task.percentage || 0;
      if (pct < 0) pct = 0;
      if (pct > 100) pct = 100;

      task.status = detail.stage === 'decrypting' ? 'decrypting' : 'downloading';
      task.percentage = pct;
      task.downloaded = Number(detail.downloaded != null ? detail.downloaded : detail.current) || 0;
      task.total = Number(detail.total) || 0;
      task.speed = Number(detail.speed) || 0;
      task.lastUpdateAt = Date.now();
      render();
    });

    document.addEventListener('wx_download_complete', function (e) {
      var detail = e && e.detail;
      if (!detail || !detail.videoId) return;
      if (!state.tasks[detail.videoId]) return;
      complete(detail.videoId, detail);
    });

    document.addEventListener('wx_download_failed', function (e) {
      var detail = e && e.detail;
      if (!detail || !detail.videoId) return;
      if (!state.tasks[detail.videoId]) return;
      fail(detail.videoId, detail.error || '下载失败', Boolean(detail.canceled));
    });
  }

  function ensurePollLoop() {
    if (state.pollTimer || typeof setInterval !== 'function' || typeof fetch !== 'function') return;
    state.pollTimer = setInterval(pollActiveTasks, POLL_INTERVAL_MS);
  }

  function stopPollLoopIfIdle() {
    if (!state.pollTimer) return;
    for (var i = 0; i < state.order.length; i++) {
      var t = state.tasks[state.order[i]];
      if (t && (t.status === 'downloading' || t.status === 'decrypting')) {
        return;
      }
    }
    if (typeof clearInterval === 'function') {
      clearInterval(state.pollTimer);
    }
    state.pollTimer = null;
  }

  function pollActiveTasks() {
    var now = Date.now();
    var hasActive = false;
    for (var i = 0; i < state.order.length; i++) {
      var id = state.order[i];
      var t = state.tasks[id];
      if (!t || (t.status !== 'downloading' && t.status !== 'decrypting')) continue;
      hasActive = true;
      if (!t.backendStarted || t.polling) continue;
      if (now - (t.lastUpdateAt || 0) < STALE_WS_MS) continue;
      pollSingleTask(id, t);
    }
    if (!hasActive) {
      stopPollLoopIfIdle();
    }
  }

  function pollSingleTask(id, task) {
    task.polling = true;
    fetch('/__wx_channels_api/download_status?videoId=' + encodeURIComponent(id), {
      method: 'GET',
      headers: buildAuthHeaders(false)
    })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (resp) {
        task.polling = false;
        if (!resp || !resp.success || !resp.found || !resp.data) return;
        var d = resp.data;
        if (!state.tasks[id]) return;
        if (d.status === 'completed') {
          complete(id, d);
        } else if (d.status === 'failed' || d.status === 'canceled') {
          fail(id, d.error || (d.status === 'canceled' ? '已取消下载' : '下载失败'), d.status === 'canceled');
        } else {
          task.status = d.status === 'decrypting' ? 'decrypting' : 'downloading';
          task.percentage = Number(d.percentage) || task.percentage || 0;
          task.downloaded = Number(d.downloaded) || task.downloaded || 0;
          task.total = Number(d.total) || task.total || 0;
          task.speed = Number(d.speed) || 0;
          task.lastUpdateAt = Date.now();
          render();
        }
      })
      .catch(function () {
        task.polling = false;
      });
  }

  function trimTasks() {
    while (state.order.length > MAX_ITEMS) {
      var removeIdx = -1;
      for (var i = state.order.length - 1; i >= 0; i--) {
        var t = state.tasks[state.order[i]];
        if (!t || (t.status !== 'downloading' && t.status !== 'decrypting')) {
          removeIdx = i;
          break;
        }
      }
      if (removeIdx === -1) break;
      var oldId = state.order.splice(removeIdx, 1)[0];
      delete state.tasks[oldId];
    }
  }

  function begin(id, info) {
    bindGlobalListeners();
    info = info || {};
    state.tasks[id] = {
      id: id,
      title: info.title || '视频下载',
      author: info.author || '',
      status: 'downloading',
      percentage: 0,
      downloaded: 0,
      total: 0,
      speed: 0,
      path: '',
      relativePath: '',
      saveDir: '',
      size: 0,
      decrypted: false,
      skipped: false,
      error: '',
      backendStarted: false,
      polling: false,
      lastUpdateAt: Date.now()
    };
    var idx = state.order.indexOf(id);
    if (idx >= 0) state.order.splice(idx, 1);
    state.order.unshift(id);
    trimTasks();
    render();
  }

  function rebind(oldId, newId) {
    if (!oldId || !newId || oldId === newId) return;
    var task = state.tasks[oldId];
    if (!task) return;
    delete state.tasks[oldId];
    task.id = newId;
    state.tasks[newId] = task;
    var existingNew = state.order.indexOf(newId);
    if (existingNew >= 0) state.order.splice(existingNew, 1);
    var idx = state.order.indexOf(oldId);
    if (idx >= 0) {
      state.order[idx] = newId;
    } else {
      state.order.unshift(newId);
    }
    render();
  }

  function markStarted(id, info) {
    var task = state.tasks[id];
    if (!task) return;
    if (info && info.saveDir) task.saveDir = info.saveDir;
    task.backendStarted = true;
    task.lastUpdateAt = Date.now();
    ensurePollLoop();
    render();
  }

  function complete(id, info) {
    var task = state.tasks[id];
    if (!task) return;
    info = info || {};
    task.status = 'completed';
    task.percentage = 100;
    if (info.title) task.title = info.title;
    task.path = info.path || task.path || '';
    task.relativePath = info.relativePath || task.relativePath || '';
    task.size = Number(info.size) || task.size || 0;
    task.decrypted = Boolean(info.decrypted);
    task.skipped = Boolean(info.skipped);
    task.lastUpdateAt = Date.now();
    stopPollLoopIfIdle();
    render();
  }

  function fail(id, errMsg, canceled) {
    var task = state.tasks[id];
    if (!task) return;
    task.status = canceled ? 'canceled' : 'failed';
    task.error = errMsg || (canceled ? '已取消下载' : '下载失败');
    task.lastUpdateAt = Date.now();
    stopPollLoopIfIdle();
    render();
  }

  function dismiss(id) {
    delete state.tasks[id];
    var idx = state.order.indexOf(id);
    if (idx >= 0) state.order.splice(idx, 1);
    stopPollLoopIfIdle();
    render();
  }

  function clearFinished() {
    var keep = [];
    for (var i = 0; i < state.order.length; i++) {
      var id = state.order[i];
      var t = state.tasks[id];
      if (t && (t.status === 'downloading' || t.status === 'decrypting')) {
        keep.push(id);
      } else {
        delete state.tasks[id];
      }
    }
    state.order = keep;
    render();
  }

  function cancelTask(id) {
    var task = state.tasks[id];
    if (!task) return;
    task.status = 'canceled';
    task.error = '已取消下载';
    render();
    stopPollLoopIfIdle();
    if (typeof fetch === 'function') {
      fetch('/__wx_channels_api/cancel_download', {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ videoId: id })
      }).catch(function () {});
    }
  }

  function openFolder(targetPath, btn) {
    if (!targetPath || typeof fetch !== 'function') return;
    var origText = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '打开中...';
    }
    fetch('/__wx_channels_api/open_folder', {
      method: 'POST',
      headers: buildAuthHeaders(true),
      body: JSON.stringify({ path: targetPath })
    })
      .then(function (res) { return res.json().catch(function () { return null; }); })
      .then(function (data) {
        if (!btn) return;
        btn.disabled = false;
        if (data && data.success) {
          btn.textContent = '已打开';
          btn.title = '在资源管理器中打开：' + targetPath;
        } else {
          var reason = (data && (data.error || data.message)) || '未知原因';
          btn.textContent = '打开失败';
          btn.title = '打开失败：' + reason + '（路径：' + targetPath + '）';
          if (typeof __wx_log === 'function') {
            __wx_log({ level: 'warn', msg: '打开文件夹失败: ' + reason + ' | ' + targetPath });
          }
        }
        setTimeout(function () {
          if (btn) btn.textContent = origText;
        }, 1600);
      })
      .catch(function () {
        if (btn) {
          btn.disabled = false;
          btn.textContent = origText;
        }
      });
  }

  function copyText(text, btn) {
    if (!text) return;
    var markCopied = function () {
      if (!btn) return;
      var orig = btn.textContent;
      btn.textContent = '已复制 ✓';
      setTimeout(function () {
        if (btn) btn.textContent = orig;
      }, 1500);
    };
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(markCopied).catch(function () {
        fallbackCopy(text, markCopied);
      });
      return;
    }
    fallbackCopy(text, markCopied);
  }

  function fallbackCopy(text, done) {
    if (!hasFullDOM()) return;
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      if (typeof document.execCommand === 'function') {
        document.execCommand('copy');
      }
      if (typeof ta.remove === 'function') ta.remove();
      if (done) done();
    } catch (e) {}
  }

  function makeEl(tag, css, text) {
    var el = document.createElement(tag);
    if (css && el.style) el.style.cssText = css;
    if (text != null) el.textContent = text;
    return el;
  }

  function render() {
    if (!hasFullDOM()) return;
    var existing = document.getElementById(PANEL_ID);
    if (state.order.length === 0) {
      if (existing && typeof existing.remove === 'function') existing.remove();
      return;
    }

    var panel = existing;
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PANEL_ID;
      panel.style.cssText =
        'position:fixed;right:20px;bottom:24px;width:360px;max-width:calc(100vw - 32px);' +
        'max-height:70vh;overflow-y:auto;z-index:2147483000;' +
        'background:rgba(22,23,27,0.94);color:#f3f4f6;' +
        'border:1px solid rgba(255,255,255,0.12);border-radius:12px;' +
        'box-shadow:0 12px 32px rgba(0,0,0,0.48);backdrop-filter:blur(10px);' +
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;' +
        'font-size:12px;line-height:1.45;padding:10px 12px;box-sizing:border-box;';
      document.body.appendChild(panel);
    }

    // 重绘内部节点（仅用 DOM API 与 textContent，防 XSS）
    panel.textContent = '';

    var header = makeEl(
      'div',
      'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.08);'
    );
    var headerTitle = makeEl('span', 'font-weight:600;font-size:13px;color:#fff;', '视频下载进度');
    header.appendChild(headerTitle);

    var finishedCount = 0;
    for (var k = 0; k < state.order.length; k++) {
      var tk = state.tasks[state.order[k]];
      if (tk && tk.status !== 'downloading' && tk.status !== 'decrypting') finishedCount++;
    }
    if (finishedCount > 0) {
      var clearBtn = makeEl(
        'button',
        'background:transparent;border:none;color:#9ca3af;cursor:pointer;font-size:11px;padding:2px 6px;border-radius:4px;',
        '清空已完成'
      );
      clearBtn.type = 'button';
      clearBtn.onclick = clearFinished;
      header.appendChild(clearBtn);
    }
    panel.appendChild(header);

    for (var i = 0; i < state.order.length; i++) {
      var task = state.tasks[state.order[i]];
      if (!task) continue;
      panel.appendChild(renderTaskCard(task));
    }
  }

  function renderTaskCard(task) {
    var card = makeEl(
      'div',
      'background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:8px 10px;margin-bottom:8px;'
    );
    card.setAttribute('data-task-id', task.id);

    // 标题行
    var topRow = makeEl('div', 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;');
    var titleEl = makeEl(
      'div',
      'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;color:#f9fafb;font-size:12px;',
      task.title
    );
    titleEl.title = task.title;
    topRow.appendChild(titleEl);

    var closeBtn = makeEl(
      'button',
      'background:transparent;border:none;color:#9ca3af;cursor:pointer;font-size:14px;line-height:1;padding:0 4px;',
      '×'
    );
    closeBtn.type = 'button';
    closeBtn.title = '关闭';
    closeBtn.onclick = function () { dismiss(task.id); };
    topRow.appendChild(closeBtn);
    card.appendChild(topRow);

    // 进度条
    var track = makeEl(
      'div',
      'width:100%;height:6px;background:rgba(255,255,255,0.12);border-radius:999px;overflow:hidden;margin-bottom:6px;'
    );
    var barColor = '#07c160';
    if (task.status === 'decrypting') barColor = '#f59e0b';
    else if (task.status === 'failed' || task.status === 'canceled') barColor = '#ef4444';
    var barWidth = task.status === 'completed' ? 100 : Math.max(0, Math.min(100, task.percentage || 0));
    if (task.status === 'downloading' && barWidth === 0) barWidth = 4; // 启动阶段给可见反馈
    var fill = makeEl(
      'div',
      'height:100%;border-radius:999px;transition:width 0.2s ease;background:' + barColor + ';width:' + barWidth.toFixed(1) + '%;'
    );
    track.appendChild(fill);
    card.appendChild(track);

    // 状态行
    var statusRow = makeEl('div', 'display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:#d1d5db;');
    var statusText = makeEl('span', 'flex:1;min-width:0;');

    if (task.status === 'downloading') {
      var parts = ['下载中 ' + (task.percentage || 0).toFixed(1) + '%'];
      if (task.total > 0) {
        parts.push(formatMB(task.downloaded) + ' / ' + formatMB(task.total));
      } else if (task.downloaded > 0) {
        parts.push(formatMB(task.downloaded));
      }
      var spd = formatSpeed(task.speed);
      if (spd) parts.push(spd);
      statusText.textContent = parts.join(' · ');
      statusRow.appendChild(statusText);

      var cancelBtn = makeEl(
        'button',
        'background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.45);color:#fca5a5;cursor:pointer;font-size:11px;padding:1px 8px;border-radius:4px;',
        '取消'
      );
      cancelBtn.type = 'button';
      cancelBtn.onclick = function () { cancelTask(task.id); };
      statusRow.appendChild(cancelBtn);
    } else if (task.status === 'decrypting') {
      statusText.style.color = '#fbbf24';
      statusText.textContent = '正在解密视频... (100%)';
      statusRow.appendChild(statusText);
    } else if (task.status === 'completed') {
      statusText.style.color = '#4ade80';
      var doneLabel = task.skipped
        ? '⏭️ 文件已存在（已跳过）'
        : (task.decrypted ? '✓ 下载完成（已解密）' : '✓ 下载完成');
      if (task.size > 0) {
        doneLabel += ' · ' + Number(task.size).toFixed(2) + ' MB';
      }
      statusText.textContent = doneLabel;
      statusRow.appendChild(statusText);
    } else {
      statusText.style.color = '#f87171';
      statusText.textContent = (task.status === 'canceled' ? '⏹️ ' : '❌ ') + (task.error || '下载失败');
      statusRow.appendChild(statusText);
    }
    card.appendChild(statusRow);

    // 完成后展示完整保存路径 + 打开文件夹 / 复制路径
    var displayPath = task.path || task.relativePath || '';
    if (task.status === 'completed' && displayPath) {
      var pathBox = makeEl(
        'div',
        'margin-top:6px;padding:5px 7px;background:rgba(0,0,0,0.35);border-radius:6px;' +
        'font-family:Consolas,Menlo,monospace;font-size:11px;color:#e5e7eb;' +
        'word-break:break-all;user-select:all;',
        displayPath
      );
      pathBox.title = displayPath;
      card.appendChild(pathBox);

      var actionRow = makeEl('div', 'display:flex;align-items:center;gap:6px;margin-top:6px;');
      var openBtn = makeEl(
        'button',
        'background:#07c160;border:none;color:#fff;cursor:pointer;font-size:11px;padding:3px 10px;border-radius:5px;font-weight:500;',
        '打开文件夹'
      );
      openBtn.type = 'button';
      openBtn.onclick = function () { openFolder(displayPath, openBtn); };
      actionRow.appendChild(openBtn);

      var copyBtn = makeEl(
        'button',
        'background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.18);color:#f3f4f6;cursor:pointer;font-size:11px;padding:3px 10px;border-radius:5px;',
        '复制路径'
      );
      copyBtn.type = 'button';
      copyBtn.onclick = function () { copyText(displayPath, copyBtn); };
      actionRow.appendChild(copyBtn);

      card.appendChild(actionRow);
    }

    return card;
  }

  return {
    begin: begin,
    rebind: rebind,
    markStarted: markStarted,
    complete: complete,
    fail: fail,
    dismiss: dismiss,
    clearFinished: clearFinished,
    _state: state
  };
})();

// ==================== 点击下载处理 ====================
async function __wx_channels_handle_click_download__(spec) {
  var profile = __wx_channels_store__.profile;
  if (!profile) {
    alert("检测不到视频，请将本工具更新到最新版");
    return;
  }

  var hasTrueOriginal = __wx_channels_has_true_original__(profile);
  if (!spec && !hasTrueOriginal) {
    spec = __wx_channels_get_best_available_spec__(profile);
    if (!spec) {
      __wx_log({ level: 'error', msg: '❌ 微信当前未提供原始流或可用画质' });
      alert('微信当前未提供原始视频流，无法下载');
      return;
    }
    __wx_log({ level: 'warn', msg: '⚠️ 微信未提供原始流，改用最高可用画质<' + spec.fileFormat + '>' });
  }

  var filename = profile.title || profile.id || String(new Date().valueOf());
  var _profile = Object.assign({}, profile);
  var normalized = __wx_channels_normalize_video_download__(profile, spec);
  _profile.url = normalized.url;
  var qualitySuffix = '';

  if (normalized.qualityInfo) {
    qualitySuffix = "_" + __wx_channels_clean_download_filename__(normalized.qualityInfo);
    filename = filename + qualitySuffix;
  }

  __wx_log({ level: 'info', msg: '下载模式<' + normalized.mode + '>' });
  __wx_log({ level: 'debug', msg: '视频链接<' + _profile.url + '>' });

  if (_profile.type === "picture") {
    filename = __wx_channels_prepare_download_filename__(filename, '', '');
    __wx_log({ level: 'info', msg: '下载文件名<' + filename + '>' });
    __wx_channels_download3(_profile, filename);
    return;
  }

  filename = __wx_channels_prepare_download_filename__(filename, qualitySuffix, '.mp4');
  __wx_log({ level: 'info', msg: '下载文件名<' + filename + '>' });

  if (!_profile.url) {
    alert("视频URL为空，无法下载");
    return;
  }

  try {
    await __wx_channels_download_via_backend__(_profile, filename, normalized);
  } catch (error) {
    __wx_log({ level: 'error', msg: '❌ 下载视频失败: ' + (error && error.message ? error.message : error) });
    alert('下载失败: ' + (error && error.message ? error.message : error));
  }
}

// ==================== 封面下载 ====================
async function __wx_channels_handle_download_cover() {
  var profile = __wx_channels_store__.profile;
  if (!profile) {
    alert("未找到视频信息");
    return;
  }

  var coverUrl = profile.thumbUrl || profile.fullThumbUrl || profile.coverUrl;
  if (!coverUrl) {
    alert("未找到封面图片");
    return;
  }

  __wx_log({ level: 'info', msg: '正在保存封面到服务器...' });

  var requestData = {
    coverUrl: coverUrl,
    videoId: profile.id || '',
    title: profile.title || '',
    author: profile.nickname || (profile.contact && profile.contact.nickname) || '未知作者',
    forceSave: false
  };

  var headers = { 'Content-Type': 'application/json' };
  if (window.__WX_LOCAL_TOKEN__) {
    headers['X-Local-Auth'] = window.__WX_LOCAL_TOKEN__;
  }

  fetch('/__wx_channels_api/save_cover', {
    method: 'POST',
    headers: headers,
    body: JSON.stringify(requestData)
  })
    .then(function (response) { return response.json(); })
    .then(function (data) {
      if (data.success) {
        __wx_log({ level: 'info', msg: '✓ ' + (data.message || '封面已保存') });
      } else {
        __wx_log({ level: 'error', msg: '❌ ' + (data.error || '保存封面失败') });
        alert('保存封面失败: ' + (data.error || '未知错误'));
      }
    })
    .catch(function (error) {
      __wx_log({ level: 'error', msg: '❌ 保存封面失败: ' + error.message });
      alert("保存封面失败: " + error.message);
    });
}

console.log('[download.js] 下载模块加载完成');
