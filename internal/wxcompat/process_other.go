//go:build !windows

package wxcompat

func weChatRunning() bool { return false }
