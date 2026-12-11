package app

const releaseHighlightsVersion = "5.7.24"

var releaseHighlights = [...]string{
	"修复启动报错 - 重新以静态链接编译，不再依赖 libgcc_s_seh-1.dll / libstdc++-6.dll / libwinpthread-1.dll",
	"单文件零依赖 - 独立 exe 与压缩包内 exe 均可直接运行，无需额外放置 DLL",
	"构建参数修正 - 按 scripts/build-dual.ps1 中的 -extldflags '-static' 重新编译，补齐此前遗漏的静态链接",
	"版本信息统一 - 程序内版本号、更新要点与 Windows 文件属性同步为 5.7.24",
}
