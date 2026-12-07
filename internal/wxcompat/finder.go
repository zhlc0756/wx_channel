// Package wxcompat keeps the WeChat 4.2+ Channels (视频号) page on the legacy
// web path so the proxy can inject the download UI.
//
// WeChat 4.2.x ships a LiteApp switch (featureSwitch.handleFinder) in
// engineConfig.json. When it is true, Channels is rendered by the native
// LiteApp runtime and the web-finder bundles never pass through the proxy,
// so no download button appears. Setting it to false restores the web page.
package wxcompat

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// Mode values accepted by finder_mode / --finder-mode.
const (
	ModeOff     = "off"     // leave WeChat untouched
	ModeWeb     = "web"     // force handleFinder=false
	ModeStatus  = "status"  // report only
	ModeRestore = "restore" // put the original value back
)

// BackupSuffix is appended to the original file name for the one-time backup.
const BackupSuffix = ".wx-channel.bak"

// discoveryPattern is relative to %APPDATA%\Tencent\xwechat.
var discoveryPattern = filepath.Join("radium", "users", "*", "xworker", "liteapp", "local", "packages", "*", "engineConfig", "*", "dist", "engineConfig.json")

var handleFinderPattern = regexp.MustCompile(`("handleFinder"\s*:\s*)(true|false)`)

// NormalizeMode maps user input to a known mode. Empty means off.
func NormalizeMode(raw string) (string, error) {
	switch m := strings.ToLower(strings.TrimSpace(raw)); m {
	case "", ModeOff, "false", "0", "none":
		return ModeOff, nil
	case ModeWeb, "on", "true", "1":
		return ModeWeb, nil
	case ModeStatus, ModeRestore:
		return m, nil
	default:
		return "", fmt.Errorf("未知的 finder_mode %q（可选 web / off / status / restore）", raw)
	}
}

// FileState describes one engineConfig.json.
type FileState struct {
	Path         string
	HandleFinder *bool // nil when the key is absent
	HasBackup    bool
	Changed      bool // set by Apply/Restore when the file was rewritten
	Err          error
}

// Compatible reports whether the file already keeps Channels on the web path.
func (s FileState) Compatible() bool {
	return s.Err == nil && s.HandleFinder != nil && !*s.HandleFinder
}

// DefaultRoot returns %APPDATA%\Tencent\xwechat.
func DefaultRoot() (string, error) {
	appData := os.Getenv("APPDATA")
	if appData == "" {
		return "", errors.New("未找到 APPDATA 环境变量")
	}
	return filepath.Join(appData, "Tencent", "xwechat"), nil
}

// Discover finds engineConfig.json files. explicit may be a file path, a
// directory to search under (xwechat root or a single user dir), or empty
// for the current Windows user's default location.
func Discover(explicit string) ([]string, error) {
	explicit = strings.Trim(strings.TrimSpace(explicit), `"`)
	if explicit != "" {
		info, err := os.Stat(explicit)
		if err != nil {
			return nil, fmt.Errorf("finder_config 路径不可用: %w", err)
		}
		if !info.IsDir() {
			return []string{explicit}, nil
		}
		return discoverUnder(explicit)
	}
	root, err := DefaultRoot()
	if err != nil {
		return nil, err
	}
	return discoverUnder(root)
}

func discoverUnder(dir string) ([]string, error) {
	found := map[string]struct{}{}
	patterns := []string{
		filepath.Join(dir, discoveryPattern),
		// dir is a single radium user directory
		filepath.Join(dir, "xworker", "liteapp", "local", "packages", "*", "engineConfig", "*", "dist", "engineConfig.json"),
	}
	for _, p := range patterns {
		matches, err := filepath.Glob(p)
		if err != nil {
			return nil, err
		}
		for _, m := range matches {
			found[m] = struct{}{}
		}
	}
	out := make([]string, 0, len(found))
	for p := range found {
		out = append(out, p)
	}
	sort.Strings(out)
	if len(out) == 0 {
		return nil, fmt.Errorf("在 %s 下未找到 engineConfig.json（微信 4.2 以下版本无需处理）", dir)
	}
	return out, nil
}

// Inspect reads the current state of each file without modifying anything.
func Inspect(paths []string) []FileState {
	states := make([]FileState, 0, len(paths))
	for _, p := range paths {
		st := FileState{Path: p, HasBackup: fileExists(p + BackupSuffix)}
		data, err := os.ReadFile(p)
		if err != nil {
			st.Err = err
		} else {
			st.HandleFinder, st.Err = readHandleFinder(data)
		}
		states = append(states, st)
	}
	return states
}

// Apply forces handleFinder=false, keeping a one-time backup of the original.
func Apply(paths []string) []FileState {
	states := Inspect(paths)
	for i := range states {
		st := &states[i]
		if st.Err != nil || st.HandleFinder == nil || !*st.HandleFinder {
			continue
		}
		if !st.HasBackup {
			if err := copyFile(st.Path, st.Path+BackupSuffix); err != nil {
				st.Err = fmt.Errorf("备份失败，未修改: %w", err)
				continue
			}
			st.HasBackup = true
		}
		if err := setHandleFinder(st.Path, false); err != nil {
			st.Err = err
			continue
		}
		v := false
		st.HandleFinder, st.Changed = &v, true
	}
	return states
}

// Restore writes the backed-up handleFinder value back (other keys in the
// current file are preserved) and removes the backup.
func Restore(paths []string) []FileState {
	states := Inspect(paths)
	for i := range states {
		st := &states[i]
		if st.Err != nil || !st.HasBackup {
			continue
		}
		backup := st.Path + BackupSuffix
		data, err := os.ReadFile(backup)
		if err != nil {
			st.Err = err
			continue
		}
		orig, err := readHandleFinder(data)
		if err != nil || orig == nil {
			st.Err = fmt.Errorf("备份文件无效: %v", err)
			continue
		}
		if st.HandleFinder == nil || *st.HandleFinder != *orig {
			if err := setHandleFinder(st.Path, *orig); err != nil {
				st.Err = err
				continue
			}
			st.Changed = true
		}
		st.HandleFinder = orig
		if err := os.Remove(backup); err != nil {
			st.Err = fmt.Errorf("已恢复，但删除备份失败: %w", err)
			continue
		}
		st.HasBackup = false
	}
	return states
}

func readHandleFinder(data []byte) (*bool, error) {
	var doc struct {
		FeatureSwitch map[string]json.RawMessage `json:"featureSwitch"`
	}
	if err := json.Unmarshal(trimBOM(data), &doc); err != nil {
		return nil, fmt.Errorf("JSON 解析失败: %w", err)
	}
	raw, ok := doc.FeatureSwitch["handleFinder"]
	if !ok {
		return nil, nil
	}
	var v bool
	if err := json.Unmarshal(raw, &v); err != nil {
		return nil, fmt.Errorf("handleFinder 不是布尔值: %s", string(raw))
	}
	return &v, nil
}

// setHandleFinder rewrites only the boolean literal so formatting and any
// other settings stay byte-for-byte identical.
func setHandleFinder(path string, value bool) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if n := len(handleFinderPattern.FindAllIndex(data, -1)); n != 1 {
		return fmt.Errorf("handleFinder 出现 %d 次，为安全起见不修改", n)
	}
	updated := handleFinderPattern.ReplaceAll(data, []byte(fmt.Sprintf("${1}%t", value)))
	got, err := readHandleFinder(updated)
	if err != nil || got == nil || *got != value {
		return fmt.Errorf("修改后校验失败，未写入: %v", err)
	}
	return writeFileAtomic(path, updated)
}

func writeFileAtomic(path string, data []byte) error {
	mode := os.FileMode(0o644)
	if info, err := os.Stat(path); err == nil {
		mode = info.Mode().Perm()
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".engineConfig-*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	_ = os.Chmod(tmpName, mode)
	return os.Rename(tmpName, path)
}

func copyFile(src, dst string) error {
	data, err := os.ReadFile(src)
	if err != nil {
		return err
	}
	return os.WriteFile(dst, data, 0o644)
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

func trimBOM(b []byte) []byte {
	return []byte(strings.TrimPrefix(string(b), "\ufeff"))
}
