package app

const releaseHighlightsVersion = "5.7.23"

var releaseHighlights = [...]string{
	"微信 4.2+ 兼容 - 自动切换视频号网页兼容模式并备份原配置",
	"单视频进度浮窗 - 页面右下角实时展示下载进度、速度与解密状态",
	"保存路径提示 - 下载完成后直接显示完整路径，支持一键打开文件夹与复制",
	"断线兜底同步 - WebSocket 瞬断时自动轮询状态，防止进度假死",
	"兼容管理命令 - 新增 --finder-mode status/restore 检查与恢复开关",
}
