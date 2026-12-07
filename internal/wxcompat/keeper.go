package wxcompat

import (
	"context"
	"time"
)

// WeChatRunning reports whether Weixin.exe is running. It is a variable so
// tests can stub it.
var WeChatRunning = weChatRunning

// Keep re-applies web mode periodically so a WeChat resource update (which
// may unpack a fresh engineConfig version directory) does not silently turn
// the LiteApp path back on. onChange receives only files that were rewritten
// or failed.
func Keep(ctx context.Context, explicit string, interval time.Duration, onChange func([]FileState)) {
	if interval <= 0 {
		interval = 2 * time.Minute
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			paths, err := Discover(explicit)
			if err != nil {
				continue
			}
			var notable []FileState
			for _, st := range Apply(paths) {
				if st.Changed || st.Err != nil {
					notable = append(notable, st)
				}
			}
			if len(notable) > 0 && onChange != nil {
				onChange(notable)
			}
		}
	}
}
