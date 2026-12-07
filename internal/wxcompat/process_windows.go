//go:build windows

package wxcompat

import (
	"os/exec"
	"strings"
	"syscall"
)

func weChatRunning() bool {
	cmd := exec.Command("tasklist.exe", "/FI", "IMAGENAME eq Weixin.exe", "/NH", "/FO", "CSV")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.Output()
	if err != nil {
		return false
	}
	return strings.Contains(strings.ToLower(string(out)), `"weixin.exe"`)
}
