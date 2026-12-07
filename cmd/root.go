package cmd

import (
	"fmt"
	"os"
	"wx_channel/internal/app"
	"wx_channel/internal/config"
	"wx_channel/internal/wxcompat"

	"github.com/spf13/cobra"
	"github.com/spf13/viper"
)

var (
	cfgFile      string
	port         int
	dev          string
	finderMode   string
	finderConfig string
)

var rootCmd = &cobra.Command{
	Use:   "wx_channel",
	Short: "WeChat Channel Video Downloader",
	Long:  `A tool to download videos from WeChat Channels with auto-decryption and de-duplication.`,
	Run: func(cmd *cobra.Command, args []string) {
		cfg := config.Load()
		// 应用标志到配置
		if port != 0 {
			cfg.SetPort(port)
		}
		// 命令行优先于环境变量和 YAML
		if cmd.Flags().Changed("finder-config") {
			cfg.FinderConfig = finderConfig
		}
		if cmd.Flags().Changed("finder-mode") {
			mode, err := wxcompat.NormalizeMode(finderMode)
			if err != nil {
				fmt.Println(err)
				os.Exit(2)
			}
			if mode == wxcompat.ModeStatus || mode == wxcompat.ModeRestore {
				os.Exit(app.RunFinderCommand(mode, cfg.FinderConfig))
			}
			cfg.FinderMode = mode
		}

		// 创建并运行应用
		application := app.NewApp(cfg)
		application.Run()
	},
}

func Execute() {
	// 允许在 Windows 上直接双击运行（禁用 Mousetrap 检测）
	cobra.MousetrapHelpText = ""

	if err := rootCmd.Execute(); err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
}

func init() {
	cobra.OnInitialize(initConfig)

	// 持久化标志
	rootCmd.PersistentFlags().StringVar(&cfgFile, "config", "", "config file (default is $HOME/.wx_channel/config.yaml)")
	rootCmd.PersistentFlags().IntVarP(&port, "port", "p", 0, "Proxy server network port")
	rootCmd.PersistentFlags().StringVarP(&dev, "dev", "d", "", "Proxy server network device")
	rootCmd.Flags().StringVar(&finderMode, "finder-mode", "", "微信 4.2+ 视频号兼容: web | off | status(检查后退出) | restore(恢复原开关后退出)")
	rootCmd.Flags().StringVar(&finderConfig, "finder-config", "", "engineConfig.json 路径，留空自动查找")

	// 绑定标志到 viper
	_ = viper.BindPFlag("port", rootCmd.PersistentFlags().Lookup("port"))
	_ = viper.BindPFlag("dev", rootCmd.PersistentFlags().Lookup("dev"))
}

func initConfig() {
	if cfgFile != "" {
		viper.SetConfigFile(cfgFile)
	}
	// 配置加载由 config.Load() 在 rootCmd.Run 中完成
}
