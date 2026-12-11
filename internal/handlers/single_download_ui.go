package handlers

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"wx_channel/internal/utils"

	"github.com/qtgolang/SunnyNet/SunnyNet"
)

// SingleDownloadStatus tracks the latest progress and result of a single-video
// backend download so the page overlay can poll as a fallback if WebSocket
// reconnects mid-download.
type SingleDownloadStatus struct {
	VideoID      string  `json:"videoId"`
	Title        string  `json:"title"`
	Status       string  `json:"status"` // downloading | decrypting | completed | failed | canceled
	Percentage   float64 `json:"percentage"`
	Downloaded   int64   `json:"downloaded"`
	Total        int64   `json:"total"`
	Speed        float64 `json:"speed"`
	Path         string  `json:"path,omitempty"`
	RelativePath string  `json:"relativePath,omitempty"`
	Size         float64 `json:"size,omitempty"`
	Decrypted    bool    `json:"decrypted,omitempty"`
	Error        string  `json:"error,omitempty"`
	UpdatedAt    int64   `json:"updatedAt"`
}

type singleDownloadStore struct {
	mu    sync.Mutex
	items map[string]*SingleDownloadStatus
}

const maxSingleDownloadHistory = 64

func newSingleDownloadStore() *singleDownloadStore {
	return &singleDownloadStore{
		items: make(map[string]*SingleDownloadStatus),
	}
}

func (s *singleDownloadStore) set(id string, st SingleDownloadStatus) {
	id = strings.TrimSpace(id)
	if id == "" {
		return
	}
	st.VideoID = id
	st.UpdatedAt = time.Now().UnixMilli()

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.items == nil {
		s.items = make(map[string]*SingleDownloadStatus)
	}
	copyVal := st
	s.items[id] = &copyVal

	if len(s.items) > maxSingleDownloadHistory {
		s.pruneLocked()
	}
}

func (s *singleDownloadStore) update(id string, fn func(*SingleDownloadStatus)) {
	id = strings.TrimSpace(id)
	if id == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.items == nil {
		s.items = make(map[string]*SingleDownloadStatus)
	}
	cur, ok := s.items[id]
	if !ok {
		cur = &SingleDownloadStatus{VideoID: id}
		s.items[id] = cur
	}
	fn(cur)
	cur.UpdatedAt = time.Now().UnixMilli()

	if len(s.items) > maxSingleDownloadHistory {
		s.pruneLocked()
	}
}

func (s *singleDownloadStore) get(id string) (SingleDownloadStatus, bool) {
	id = strings.TrimSpace(id)
	if id == "" {
		return SingleDownloadStatus{}, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.items == nil {
		return SingleDownloadStatus{}, false
	}
	st, ok := s.items[id]
	if !ok || st == nil {
		return SingleDownloadStatus{}, false
	}
	return *st, true
}

func (s *singleDownloadStore) pruneLocked() {
	var oldestKey string
	var oldestTime int64
	for k, v := range s.items {
		if v == nil || v.Status == "downloading" || v.Status == "decrypting" {
			continue
		}
		if oldestKey == "" || v.UpdatedAt < oldestTime {
			oldestKey = k
			oldestTime = v.UpdatedAt
		}
	}
	if oldestKey != "" {
		delete(s.items, oldestKey)
	}
}

// openFileExplorerFunc allows tests to stub opening the OS file manager.
var openFileExplorerFunc = openFileExplorer

func (h *UploadHandler) ensureSingleStore() *singleDownloadStore {
	if h.singleDownloads == nil {
		h.singleDownloads = newSingleDownloadStore()
	}
	return h.singleDownloads
}

// HandleDownloadStatus 处理 GET /__wx_channels_api/download_status?videoId=...
func (h *UploadHandler) HandleDownloadStatus(Conn *SunnyNet.HttpConn) bool {
	if Conn.Request.URL.Path != "/__wx_channels_api/download_status" {
		return false
	}
	if Conn.Request.Method != http.MethodGet {
		h.sendJSONResponse(Conn, http.StatusMethodNotAllowed, map[string]interface{}{
			"success": false,
			"error":   "method not allowed",
		})
		return true
	}
	if h.getConfig().SecretToken != "" && Conn.Request.Header.Get("X-Local-Auth") != h.getConfig().SecretToken {
		h.sendJSONResponse(Conn, http.StatusUnauthorized, map[string]interface{}{
			"success": false,
			"error":   "unauthorized",
		})
		return true
	}

	videoID := strings.TrimSpace(Conn.Request.URL.Query().Get("videoId"))
	if videoID == "" {
		h.sendJSONResponse(Conn, http.StatusBadRequest, map[string]interface{}{
			"success": false,
			"error":   "missing videoId",
		})
		return true
	}

	st, ok := h.ensureSingleStore().get(videoID)
	if !ok {
		h.sendJSONResponse(Conn, http.StatusOK, map[string]interface{}{
			"success": true,
			"found":   false,
		})
		return true
	}

	h.sendJSONResponse(Conn, http.StatusOK, map[string]interface{}{
		"success": true,
		"found":   true,
		"data":    st,
	})
	return true
}

// HandleOpenFolder 处理 POST /__wx_channels_api/open_folder
// 仅允许打开下载目录内的文件或目录（复用 validatePathInBase 防越界）。
func (h *UploadHandler) HandleOpenFolder(Conn *SunnyNet.HttpConn) bool {
	if Conn.Request.URL.Path != "/__wx_channels_api/open_folder" {
		return false
	}
	if Conn.Request.Method != http.MethodPost {
		h.sendJSONResponse(Conn, http.StatusMethodNotAllowed, map[string]interface{}{
			"success": false,
			"error":   "method not allowed",
		})
		return true
	}
	if h.getConfig().SecretToken != "" && Conn.Request.Header.Get("X-Local-Auth") != h.getConfig().SecretToken {
		h.sendJSONResponse(Conn, http.StatusUnauthorized, map[string]interface{}{
			"success": false,
			"error":   "unauthorized",
		})
		return true
	}

	body, err := io.ReadAll(io.LimitReader(Conn.Request.Body, 16*1024))
	_ = Conn.Request.Body.Close()
	if err != nil {
		h.sendJSONResponse(Conn, http.StatusBadRequest, map[string]interface{}{
			"success": false,
			"error":   "failed to read request body",
		})
		return true
	}

	var req struct {
		Path string `json:"path"`
	}
	if err := json.Unmarshal(body, &req); err != nil {
		h.sendJSONResponse(Conn, http.StatusBadRequest, map[string]interface{}{
			"success": false,
			"error":   "invalid json",
		})
		return true
	}
	target := strings.TrimSpace(req.Path)
	if target == "" {
		h.sendJSONResponse(Conn, http.StatusBadRequest, map[string]interface{}{
			"success": false,
			"error":   "path is required",
		})
		return true
	}

	downloadsDir, err := h.getConfig().GetResolvedDownloadsDir()
	if err != nil {
		h.sendJSONResponse(Conn, http.StatusInternalServerError, map[string]interface{}{
			"success": false,
			"error":   "failed to resolve downloads directory",
		})
		return true
	}

	// 前端可能只拿到相对路径，按下载根目录展开后再校验
	target = resolveDownloadTarget(downloadsDir, target)

	absPath, err := validatePathInBase(downloadsDir, target, true)
	if err != nil {
		status := http.StatusBadRequest
		msg := err.Error()
		if pe, ok := err.(*pathValidationError); ok {
			status = pe.status
			msg = pe.msg
		}
		utils.Warn("📂 [打开文件夹] 失败: 请求=%q 下载目录=%q 原因=%s", target, downloadsDir, msg)
		h.sendJSONResponse(Conn, status, map[string]interface{}{
			"success": false,
			"error":   msg,
			"path":    target,
		})
		return true
	}

	if err := openFileExplorerFunc(absPath); err != nil {
		utils.Error("📂 [打开文件夹] 调用资源管理器失败: %s => %v", absPath, err)
		h.sendJSONResponse(Conn, http.StatusInternalServerError, map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("failed to open folder: %v", err),
		})
		return true
	}
	utils.Info("📂 [打开文件夹] 已打开: %s", absPath)

	h.sendJSONResponse(Conn, http.StatusOK, map[string]interface{}{
		"success": true,
		"path":    filepath.Clean(absPath),
	})
	return true
}
