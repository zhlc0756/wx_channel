package handlers

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"wx_channel/internal/config"

	"github.com/qtgolang/SunnyNet/SunnyNet"
	sunnyPublic "github.com/qtgolang/SunnyNet/public"
)

func TestSingleDownloadStorePrunesCompletedOnly(t *testing.T) {
	store := newSingleDownloadStore()
	store.set("active-1", SingleDownloadStatus{Title: "in progress", Status: "downloading", Percentage: 30})
	for i := 0; i < maxSingleDownloadHistory+5; i++ {
		store.set(fmt.Sprintf("done-%d", i), SingleDownloadStatus{Title: "done", Status: "completed", Percentage: 100})
	}
	if st, ok := store.get("active-1"); !ok || st.Status != "downloading" {
		t.Fatalf("active task should never be pruned: %+v, ok=%v", st, ok)
	}
	if len(store.items) > maxSingleDownloadHistory {
		t.Fatalf("store size %d exceeded cap %d", len(store.items), maxSingleDownloadHistory)
	}
}

func TestHandleDownloadStatus(t *testing.T) {
	cfg := config.Load()
	origToken := cfg.SecretToken
	cfg.SecretToken = "test-secret-token"
	t.Cleanup(func() { cfg.SecretToken = origToken })

	h := &UploadHandler{singleDownloads: newSingleDownloadStore()}
	h.singleDownloads.set("vid-123", SingleDownloadStatus{
		Title:        "示例视频",
		Status:       "completed",
		Percentage:   100,
		Path:         `D:\downloads\author\demo.mp4`,
		RelativePath: `author\demo.mp4`,
		Size:         3.5,
		Decrypted:    true,
	})

	// Unauthorized
	unauthReq := httptest.NewRequest(http.MethodGet, "/__wx_channels_api/download_status?videoId=vid-123", nil)
	unauthConn := &SunnyNet.HttpConn{Type: sunnyPublic.HttpSendRequest, Request: unauthReq}
	if !h.HandleDownloadStatus(unauthConn) || unauthConn.Response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for missing token, got %v", unauthConn.Response)
	}

	// Found
	req := httptest.NewRequest(http.MethodGet, "/__wx_channels_api/download_status?videoId=vid-123", nil)
	req.Header.Set("X-Local-Auth", "test-secret-token")
	conn := &SunnyNet.HttpConn{Type: sunnyPublic.HttpSendRequest, Request: req}
	if !h.HandleDownloadStatus(conn) || conn.Response.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %v", conn.Response)
	}
	body, _ := io.ReadAll(conn.Response.Body)
	var resp struct {
		Success bool                 `json:"success"`
		Found   bool                 `json:"found"`
		Data    SingleDownloadStatus `json:"data"`
	}
	if err := json.Unmarshal(body, &resp); err != nil {
		t.Fatalf("decode response: %v (%s)", err, body)
	}
	if !resp.Success || !resp.Found || resp.Data.Path != `D:\downloads\author\demo.mp4` || !resp.Data.Decrypted {
		t.Fatalf("unexpected payload: %+v", resp)
	}

	// Not found
	missReq := httptest.NewRequest(http.MethodGet, "/__wx_channels_api/download_status?videoId=unknown", nil)
	missReq.Header.Set("X-Local-Auth", "test-secret-token")
	missConn := &SunnyNet.HttpConn{Type: sunnyPublic.HttpSendRequest, Request: missReq}
	h.HandleDownloadStatus(missConn)
	missBody, _ := io.ReadAll(missConn.Response.Body)
	if !strings.Contains(string(missBody), `"found":false`) {
		t.Fatalf("expected found=false, got %s", missBody)
	}
}

func TestHandleOpenFolderValidatesDownloadsBase(t *testing.T) {
	downloadsDir := t.TempDir()
	authorDir := filepath.Join(downloadsDir, "作者A")
	if err := os.MkdirAll(authorDir, 0o755); err != nil {
		t.Fatal(err)
	}
	videoFile := filepath.Join(authorDir, "demo.mp4")
	if err := os.WriteFile(videoFile, []byte("mp4"), 0o644); err != nil {
		t.Fatal(err)
	}
	outsideFile := filepath.Join(t.TempDir(), "secret.txt")
	if err := os.WriteFile(outsideFile, []byte("nope"), 0o644); err != nil {
		t.Fatal(err)
	}

	cfg := config.Load()
	origDir, origToken := cfg.DownloadsDir, cfg.SecretToken
	cfg.DownloadsDir = downloadsDir
	cfg.SecretToken = "open-secret"
	t.Cleanup(func() {
		cfg.DownloadsDir = origDir
		cfg.SecretToken = origToken
	})

	var openedPath string
	origOpen := openFileExplorerFunc
	openFileExplorerFunc = func(p string) error {
		openedPath = p
		return nil
	}
	t.Cleanup(func() { openFileExplorerFunc = origOpen })

	h := &UploadHandler{}

	// Allowed path inside downloadsDir
	payload, _ := json.Marshal(map[string]string{"path": videoFile})
	req := httptest.NewRequest(http.MethodPost, "/__wx_channels_api/open_folder", strings.NewReader(string(payload)))
	req.Header.Set("X-Local-Auth", "open-secret")
	conn := &SunnyNet.HttpConn{Type: sunnyPublic.HttpSendRequest, Request: req}
	if !h.HandleOpenFolder(conn) || conn.Response.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(conn.Response.Body)
		t.Fatalf("expected 200, got %d: %s", conn.Response.StatusCode, body)
	}
	if filepath.Clean(openedPath) != filepath.Clean(videoFile) {
		t.Fatalf("opened %q, want %q", openedPath, videoFile)
	}

	// 相对路径（前端只拿到 relativePath 时）应能按下载根目录展开
	openedPath = ""
	relPayload, _ := json.Marshal(map[string]string{"path": filepath.Join("作者A", "demo.mp4")})
	relReq := httptest.NewRequest(http.MethodPost, "/__wx_channels_api/open_folder", strings.NewReader(string(relPayload)))
	relReq.Header.Set("X-Local-Auth", "open-secret")
	relConn := &SunnyNet.HttpConn{Type: sunnyPublic.HttpSendRequest, Request: relReq}
	if !h.HandleOpenFolder(relConn) || relConn.Response.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(relConn.Response.Body)
		t.Fatalf("relative path should open, got %d: %s", relConn.Response.StatusCode, body)
	}
	if filepath.Clean(openedPath) != filepath.Clean(videoFile) {
		t.Fatalf("opened %q, want %q", openedPath, videoFile)
	}

	// 相对路径也不能越界
	openedPath = ""
	escapePayload, _ := json.Marshal(map[string]string{"path": filepath.Join("..", "..", "secret.txt")})
	escapeReq := httptest.NewRequest(http.MethodPost, "/__wx_channels_api/open_folder", strings.NewReader(string(escapePayload)))
	escapeReq.Header.Set("X-Local-Auth", "open-secret")
	escapeConn := &SunnyNet.HttpConn{Type: sunnyPublic.HttpSendRequest, Request: escapeReq}
	h.HandleOpenFolder(escapeConn)
	if escapeConn.Response.StatusCode == http.StatusOK || openedPath != "" {
		t.Fatalf("escaping relative path must be rejected, got %d", escapeConn.Response.StatusCode)
	}

	// Rejected outside path
	openedPath = ""
	badPayload, _ := json.Marshal(map[string]string{"path": outsideFile})
	badReq := httptest.NewRequest(http.MethodPost, "/__wx_channels_api/open_folder", strings.NewReader(string(badPayload)))
	badReq.Header.Set("X-Local-Auth", "open-secret")
	badConn := &SunnyNet.HttpConn{Type: sunnyPublic.HttpSendRequest, Request: badReq}
	h.HandleOpenFolder(badConn)
	if badConn.Response.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for outside path, got %d", badConn.Response.StatusCode)
	}
	if openedPath != "" {
		t.Fatalf("outside path should not be opened: %q", openedPath)
	}
}
