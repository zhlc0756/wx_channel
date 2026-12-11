# 微信视频号下载助手

<p align="center">
  <a href="https://github.com/zhlc0756/wx_channel/releases"><img src="https://img.shields.io/github/v/release/zhlc0756/wx_channel?style=flat-square&label=Version" alt="Release"></a>
  <a href="https://github.com/zhlc0756/wx_channel/releases"><img src="https://img.shields.io/github/release-date/zhlc0756/wx_channel?style=flat-square&label=Released" alt="Release Date"></a>
  <img src="https://img.shields.io/badge/Go-1.24+-00ADD8.svg?style=flat-square&logo=go">
  <img src="https://img.shields.io/badge/Platform-Windows-lightgrey.svg?style=flat-square">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/zhlc0756/wx_channel?style=flat-square" alt="License"></a>
</p>

<p align="center">
  <b>在微信视频号页面上直接下载视频，支持批量下载、加密视频自动解密与自动去重</b>
</p>

> 本项目基于原作者 [nobiyou](https://github.com/nobiyou) 的 [wx_channel](https://github.com/nobiyou/wx_channel) 修改而来，详见文末 [来源与致谢](#来源与致谢)。

## 目录

- [环境要求](#环境要求)
- [快速开始](#快速开始)
- [微信 4.2+ 兼容说明](#微信-42-兼容说明)
- [核心功能](#核心功能)
- [界面预览](#界面预览)
- [安装方式](#安装方式)
- [命令行与配置](#命令行与配置)
- [文档](#文档)
- [更新记录](#更新记录)
- [常见问题](#常见问题)
- [免责声明](#免责声明)
- [许可证](#许可证)
- [来源与致谢](#来源与致谢)

## 环境要求

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows 10 / 11 x64 |
| 微信 | 桌面版 4.x（4.2.1.11 已实测通过） |
| 权限 | 需要管理员权限（安装根证书、加载网络驱动） |
| 运行时依赖 | **无**。发布包为静态链接单文件，不需要额外的 VC++ / MinGW 运行库 |

## 快速开始

1. **下载并解压**

   到 [Releases](https://github.com/zhlc0756/wx_channel/releases) 下载最新的
   `wx_channel_vX.Y.Z.zip`，解压到有写权限的目录（不要放在 `C:\Program Files` 下，
   程序会在同级目录生成 `config.yaml`、`logs\`、`downloads\`）。

2. **完全退出微信**

   包括托盘图标。微信在运行时会占用配置文件，切换视频号渲染模式需要先退出。

3. **以管理员身份运行 `wx_channel.exe`**

   首次启动会自动：
   - 安装 SunnyNet 根证书（失败时按提示手动安装 `downloads/SunnyRoot.cer`）；
   - 把微信 `engineConfig.json` 的 `handleFinder` 切换为 `false`，并备份原文件；
   - 在 `2025` 端口启动代理，在 `2026` 启动 WebSocket。

4. **重新打开微信，进入「发现 → 视频号」**

   此时视频号是**网页版**，页面顶部会出现下载按钮，点开即可下载。

> 如果启动日志出现 `证书安装失败`，但紧接着有一行 `✓ 证书与网络链路正常`，
> 说明根证书此前已经装过，这条报错可以忽略。

## 微信 4.2+ 兼容说明

微信 4.2 起，视频号默认由本地 LiteApp（Radium/WMPF）渲染：页面 HTML/JS 从本地签名包加载，
**不经过网络**，因此代理侧没有可以改写的响应，注入脚本无从下手。表现就是「页面正常，
但没有下载按钮，代理日志里也看不到任何页面请求」。

本项目的做法是关掉这个开关，让视频号回到旧版网页渲染路径：

微信在 `engineConfig.json` 里用 `featureSwitch.handleFinder` 控制视频号由谁渲染：

```json
{
  "featureSwitch": {
    "handleFinder": false,
    "handleFinderLive": false
  }
}
```

`finder_mode` 默认值为 `web`，即启动时把 `handleFinder` 改成 `false`：

| 取值 | 行为 |
| --- | --- |
| `web`（默认） | 写入 `handleFinder=false`，让视频号走网页版；首次修改前备份为 `engineConfig.json.wx-channel.bak` |
| `off` / 空 | 不碰微信配置，保持 LiteApp 渲染（此时页面上不会有下载按钮） |
| `status` | 只检查当前状态并退出，不修改任何文件 |
| `restore` | 把备份里的原始开关写回去，恢复微信原生 LiteApp（需先退出微信） |

```bash
wx_channel --finder-mode status      # 检查是否已切换
wx_channel --finder-mode restore     # 恢复微信原生渲染
```

几点注意：

- **切换后必须重启微信**才生效。
- 微信资源更新有可能覆盖这个开关，程序会定时复查并在微信退出后自动重新写入。
- 该功能只在微信桌面版 4.x 上验证过，其它版本需要自行确认。
- 修改时的写入是原子的（临时文件 + rename），且只改这一个布尔值，不重排 JSON、
  不影响其它配置项。

## 核心功能

| 功能 | 说明 |
| --- | --- |
| 单视频下载 | 页面顶部按钮，一键下载当前视频 |
| 批量下载 | 个人主页、喜欢、收藏页支持批量勾选，视频 / 直播回放 / 图文分类筛选 |
| 加密视频解密 | 自动识别并原地解密，下载即可播放 |
| 图文打包 | 图文内容（`mediaType === 2`）可打包为 ZIP，含原图、背景音频与 `info.json` |
| 智能去重 | 按视频 ID 识别已下载内容，避免重复下载 |
| 断点续传 | 大文件支持断点续传，多连接并发下载 |
| 自动分类 | 按作者建立目录，文件名支持模板自定义 |
| 页面点选 | 批量下载可直接点视频缩略图勾选，`Alt`+点击仍可打开视频 |
| 批量自动编号 | 批量下载按发布时间倒序编号（`001` 最旧），文件名排序即时间顺序 |
| 下载记录 | 写入 SQLite 记录库，可导出 JSON / CSV |
| Web 控制台 | 浏览记录、下载记录、下载队列、批量提交、数据导出 |
| 评论抓取 | 通过本地 API 获取视频评论列表与回复分页 |

### 页面点选批量下载

在个人主页或「赞和收藏」页点「批量下载」，进入点选模式：直接点视频缩略图即可勾选，格子会加绿色描边并打勾，底部悬浮条显示已选数量与下载进度。

- 与列表弹窗共用同一份选中数据，两种方式可随时切换（弹窗右上角「页面点选」、悬浮条「列表」）
- 普通点击被拦截，不会误开播放器；按住 `Alt` 点击仍然打开视频
- 匹配靠封面地址与标题前缀双重校验，标题歧义时宁可不选；无法识别的卡片显示灰圈并提示不可选
- 页面结构识别失败会自动回退到列表弹窗，日志里会写明卡片数与匹配数

### 批量下载的文件编号

批量下载默认给文件名加补零序号，例如某位作者的 56 个视频：

```text
001_最早的一条_xWR111_720x1280.mp4
002_...
...
056_最新的一条_xWR111_720x1280.mp4
```

- 序号从列表最后一条（最旧）开始倒着编，因此**序号越大，视频越新**，按文件名排序就是发布时间顺序。
- 补零位数由本批任务总数决定，默认三位，超过 999 条自动加宽，同一批对齐。
- 只想给部分视频编号也没问题：编号基于本次选中的任务列表，未选中的视频不占号。
- 文件名模板支持 `{index}` 变量，可把序号放到任意位置，例如 `{index}_{date}_{title}`；模板里出现 `{index}` 时不再自动加前缀。
- 关闭方式：`config.yaml` 中设置 `download_batch_number: false`，单视频下载始终不带序号。

### 批量下载的清晰度

批量下载没有逐条选清晰度的入口，统一由 `batch_quality` 决定：

| 取值 | 行为 |
| --- | --- |
| `best`（默认） | 微信给了原画就下原画；没给原画就用码率最高的转码档，即单视频菜单里的「最高可用画质」 |
| `original` | 只下原画；微信没提供原画的视频直接跳过，打 `⏭️` 日志并计入「跳过」数量 |

判断依据是播放地址里有没有 `X-snsvideoflag=<档位>`：有就是转码档，没有视为原画流。想确认某条视频到底拿到什么，看下载记录里的「分辨率」字段即可。

## 界面预览

![主界面](assets/jietu.png)

Web 控制台（`http://localhost:2025/console`）：

| 亮色主题 | 暗色主题 |
| --- | --- |
| ![亮色](assets/liang.png) | ![暗色](assets/an.png) |

## 安装方式

### 方式一：下载预编译版本（推荐）

1. 到 [Releases](https://github.com/zhlc0756/wx_channel/releases) 下载 `wx_channel_vX.Y.Z.zip`
2. 解压后以管理员身份运行 `wx_channel.exe`
3. 用 `SHA256SUMS.txt` 核对文件完整性：

```powershell
Get-FileHash .\wx_channel.exe -Algorithm SHA256
```

### 方式二：从源码编译

需要 Go 1.24+ 与 MinGW-w64 GCC（cgo 依赖）。**必须带静态链接参数**，
否则产物会依赖 `libgcc_s_seh-1.dll` 等运行库，在没装 MinGW 的机器上无法启动：

```bash
git clone https://github.com/zhlc0756/wx_channel.git
cd wx_channel

CGO_ENABLED=1 CC=gcc \
  go build -trimpath -tags=zombiezen_sqlite \
  -ldflags "-s -w -linkmode external -extldflags -static" \
  -o wx_channel.exe .
```

编译后确认一下依赖是否干净：

```bash
objdump -p wx_channel.exe | grep "DLL Name"
# 期望只有 KERNEL32.dll / WS2_32.dll / msvcrt.dll
```

也可以直接用仓库内的脚本：`scripts/build-dual.ps1`（已包含上述静态链接参数）。

## 命令行与配置

```bash
wx_channel                       # 启动服务（默认端口 2025）
wx_channel -p 8080               # 指定代理端口
wx_channel --config my.yaml      # 指定配置文件
wx_channel --finder-mode status  # 检查视频号兼容开关
wx_channel --finder-mode restore # 恢复微信原生渲染
wx_channel version               # 打印版本
wx_channel update                # 检查更新
wx_channel uninstall             # 卸载根证书
```

`config.yaml` 常用项：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `port` | `2025` | 代理端口，Web 控制台为 `/<console>` |
| `download_dir` | `downloads` | 下载目录 |
| `finder_mode` | `web` | 视频号渲染模式，见上文 |
| `download_concurrency` | `5` | 批量下载的同时任务数 |
| `download_connections` | `8` | 单文件下载连接数 |
| `download_filename_template` | 空 | 自定义文件名模板 |
| `download_batch_number` | `true` | 批量下载文件名自动编号，`false` 关闭 |
| `batch_quality` | `best` | 批量下载清晰度：`best` 最高可用，`original` 只用原画 |
| `log_file` | `logs/wx_channel.log` | 日志路径，默认 5 MB 轮转 |
| `cloud_enabled` | 构建决定 | Insight 云端连接，普通发行版构建时关闭 |
| `radar_enabled` | `false` | 竞品监控雷达，默认关闭 |

完整配置见 [docs/CONFIGURATION.md](docs/CONFIGURATION.md)。

## 文档

- [安装指南](docs/INSTALLATION.md)
- [项目介绍](docs/INTRODUCTION.md)
- [配置说明](docs/CONFIGURATION.md)
- [批量下载指南](docs/BATCH_DOWNLOAD_GUIDE.md)
- [Web 控制台](docs/WEB_CONSOLE.md)
- [HTTP API](docs/API_README.md) / [API 快速开始](docs/API_QUICK_START.md)
- [MCP 视频数据访问要求](docs/MCP_VIDEO_DATA_ACCESS_REQUIREMENTS.md)
- [构建指南](docs/BUILD.md)
- [故障排除](docs/TROUBLESHOOTING.md)
- [全部文档索引](docs/INDEX.md)

## 更新记录

### v5.7.24

- **修复启动报错**：此前发布的 exe 以动态方式链接 MinGW 运行时，但压缩包未附带
  `libgcc_s_seh-1.dll`、`libstdc++-6.dll`、`libwinpthread-1.dll`，启动时直接弹框
  「无法继续执行代码」。本版改为静态链接，只依赖 Windows 系统库。
- **修发布流水线**：`release.yml` 的构建步骤补上 `-extldflags '-static'`，并新增
  构建期校验——产物若仍依赖上述 DLL 会直接构建失败，避免同类问题再次发布。
- 程序内版本号、启动横幅、Windows 文件属性与 CHANGELOG 同步为 5.7.24。

### v5.7.23

- 默认启用 `finder_mode: web`（微信 4.2+ 视频号网页兼容），启动时不再加载 LiteApp 原生 DLL。
- 视频号图文内容支持打包下载（图片 + 背景音频 + `info.json`）。
- 批量下载弹窗拆分为「视频 / 直播回放 / 图文」三个分类标签页。

完整历史见 [CHANGELOG.md](CHANGELOG.md)。

## 常见问题

**启动报「由于找不到 libgcc_s_seh-1.dll，无法继续执行代码」**

v5.7.24 之前的版本存在此问题，升级到最新版即可。如果暂时不能升级，把
`libgcc_s_seh-1.dll`、`libstdc++-6.dll`、`libwinpthread-1.dll` 三个文件放到 exe 同级目录
（注意第三个是前两个的依赖，只补前两个仍然无法启动）。

**日志里提示「证书安装失败」**

如果下一行是 `✓ 证书与网络链路正常`，说明根证书此前已安装，可以忽略。
否则手动双击 `downloads/SunnyRoot.cer`，选择「本地计算机 → 受信任的根证书颁发机构」。

**从「发现 → 视频号」进去，还是小程序样式、没有下载按钮**

说明 `handleFinder` 没被切换或没生效。执行 `wx_channel --finder-mode status` 检查；
确认 `finder_mode: web`，并**完全退出微信后重新打开**。

**下载的视频打不开 / 时长不对**

多半是 CDN 链接过期导致下载被截断。回到视频号页面重新打开该视频后再下载一次。

**端口 2025 被占用**

改端口启动：`wx_channel -p 8080`，同时把 `config.yaml` 里的 `port` 改掉。

## 免责声明

本工具仅供学习和研究使用。请遵守相关法律法规，尊重内容创作者的版权。
使用本工具下载的内容请勿用于商业用途或非法传播。

## 许可证

本项目采用 [MIT License](LICENSE)。

## 来源与致谢

**本项目基于原作者 [nobiyou](https://github.com/nobiyou) 的
[wx_channel](https://github.com/nobiyou/wx_channel) 修改而来，不是从零开始的独立实现。**

代理拦截、视频地址解析、加密解密、批量下载、Web 控制台等核心能力均由上游项目完成，
本仓库是在其基础上做兼容适配与发布维护。

按 MIT 许可要求，原始版权声明予以保留：

```
MIT License

Copyright (c) 2025 nobiyou
```

本仓库相对上游的主要改动：

| 改动 | 说明 |
| --- | --- |
| 新增微信 4.2+ 兼容 | `internal/wxcompat`：读写微信 `engineConfig.json` 的 `featureSwitch.handleFinder`，让视频号回到网页渲染路径；提供 `--finder-mode web/off/status/restore`，含原值备份与定时复查 |
| 修复发布包启动失败 | 发布流水线补上静态链接参数，产物不再依赖 MinGW 运行时；新增构建期校验防止回退 |
| 版本与文档维护 | README 重整、CHANGELOG 补充、版本号与 Windows 文件属性同步 |

如果你只需要最上游的原始实现，请访问 [nobiyou/wx_channel](https://github.com/nobiyou/wx_channel)；
本仓库引入的问题与改动请在本仓库提 Issue。
