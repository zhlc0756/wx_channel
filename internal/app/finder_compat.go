package app

import (
	"context"
	"fmt"
	"time"

	"wx_channel/internal/utils"
	"wx_channel/internal/wxcompat"

	"github.com/fatih/color"
)

// RunFinderCommand handles the one-shot `--finder-mode status|restore`
// commands and returns a process exit code.
func RunFinderCommand(mode, explicit string) int {
	paths, err := wxcompat.Discover(explicit)
	if err != nil {
		color.Yellow("%v\n", err)
		return 1
	}
	running := wxcompat.WeChatRunning()

	switch mode {
	case wxcompat.ModeStatus:
		states := wxcompat.Inspect(paths)
		printFinderStates(states)
		if running {
			color.Cyan("微信正在运行。\n")
		}
		for _, st := range states {
			if st.HandleFinder != nil && *st.HandleFinder {
				color.Yellow("存在未切换的配置，启动 wx_channel（finder_mode: web）即可自动处理。\n")
				return 0
			}
		}
		color.Green("✓ 视频号已处于网页兼容模式。\n")
		return 0
	case wxcompat.ModeRestore:
		if running {
			color.Red("请先完全退出微信（含托盘图标），再执行 restore。\n")
			return 1
		}
		states := wxcompat.Restore(paths)
		printFinderStates(states)
		color.Green("恢复完成。若不想下次启动再次切换，请在 config.yaml 设置 finder_mode: off\n")
		return exitCodeFor(states)
	}
	color.Red("不支持的命令: %s\n", mode)
	return 2
}

func printFinderStates(states []wxcompat.FileState) {
	for _, st := range states {
		val := "缺少开关"
		if st.HandleFinder != nil {
			val = fmt.Sprintf("handleFinder=%t", *st.HandleFinder)
		}
		flag := ""
		if st.Changed {
			flag = " [已修改]"
		}
		if st.HasBackup {
			flag += " [有备份]"
		}
		if st.Err != nil {
			color.Red("  ✗ %s: %v\n", st.Path, st.Err)
			continue
		}
		fmt.Printf("  • %s\n    %s%s\n", st.Path, val, flag)
	}
}

func exitCodeFor(states []wxcompat.FileState) int {
	for _, st := range states {
		if st.Err != nil {
			return 1
		}
	}
	return 0
}

// applyFinderCompat switches WeChat 4.2+ Channels back to the injectable web
// page at startup and keeps it that way while the proxy runs.
func (app *App) applyFinderCompat(ctx context.Context) {
	mode, err := wxcompat.NormalizeMode(app.Cfg.FinderMode)
	if err != nil {
		utils.Warn("⚠️ %v，已跳过视频号兼容处理", err)
		return
	}
	if mode != wxcompat.ModeWeb {
		utils.LogFileInfo("视频号兼容模式未启用 (finder_mode: %s)", mode)
		return
	}
	paths, err := wxcompat.Discover(app.Cfg.FinderConfig)
	if err != nil {
		utils.LogFileInfo("视频号兼容模式: %v", err)
		return
	}

	states := wxcompat.Apply(paths)
	changed, failed := 0, 0
	for _, st := range states {
		switch {
		case st.Err != nil:
			failed++
			utils.Warn("⚠️ 视频号兼容配置处理失败: %s: %v", st.Path, st.Err)
		case st.Changed:
			changed++
			utils.LogFileInfo("视频号兼容: 已设置 handleFinder=false: %s (备份: %s%s)", st.Path, st.Path, wxcompat.BackupSuffix)
		}
	}
	switch {
	case changed > 0 && wxcompat.WeChatRunning():
		utils.Warn("⚠️ 已切换视频号为网页兼容模式（%d 个配置），请【完全退出微信】后重新登录，再打开视频号", changed)
	case changed > 0:
		utils.Info("✓ 已切换视频号为网页兼容模式（%d 个配置），启动微信后打开视频号即可", changed)
	case failed == 0:
		utils.Info("✓ 视频号网页兼容模式已生效")
	}

	go wxcompat.Keep(ctx, app.Cfg.FinderConfig, 2*time.Minute, func(states []wxcompat.FileState) {
		for _, st := range states {
			if st.Err != nil {
				utils.Warn("⚠️ 视频号兼容配置处理失败: %s: %v", st.Path, st.Err)
				continue
			}
			utils.Warn("⚠️ 微信资源更新重置了视频号开关，已重新切换: %s。请重启微信后再打开视频号", st.Path)
		}
	})
}
