# 汽水舞台（Windows）

## 安装顺序

两个 zip 文件都**无需解压**，直接在 Folia 里导入即可，请按顺序导入：

1. 先导入 **[qishui-1.0.2.zip](https://github.com/amos101799/qishui-stage/releases/download/v1.1.0/qishui-1.0.2.zip)**（汽水音乐 1.0.2 音源，点击即可下载），安装并启用；
2. 再导入 **[soda-stage-1.1.0.zip](https://github.com/amos101799/qishui-stage/releases/download/v1.1.0/soda-stage-1.1.0.zip)**（汽水舞台，本仓库的模组，点击即可下载），安装并启用。

两个安装包也可以在本仓库的 [Releases](https://github.com/amos101799/qishui-stage/releases) 里下载。导入后在设置 → 音源 → 接管与覆盖确认已使用官方汽水音乐 1.0.2。

2026-12-13 本地改版，基于 [SMTC Bridge 0.5.0](https://github.com/furry-maimai-fork/smtc-bridge/tree/cc95367a1e2746e4c8503f3ca7f9901d600bb39f)，作者 furry-maimai-fork。沿用 AGPL-3.0，包内含完整源码和许可证。改动包括只连接汽水、加入播放按钮、独立命令和模组标识。原版市场签名仅适用于原版。
  
1.1.0 适配 Windows Folia 0.8.2（2ac1f62）和汽水音乐 3.9.0。安装并启用本模组，在设置 → 音源 → 接管与覆盖确认已使用官方汽水音乐 1.0.2。在汽水歌单、探索或搜索结果直接点播。完整音频由 Folia 播放，受限或试听时通过 luna 协议让汽水电脑版按曲目 ID 播放。客户端未打开会提示，30 秒内打开可自动接续，超时请求 Folia 下一首。播放权限由汽水账号决定。

此版使用 Folia 0.8.2 的内部音源注册接口，升级 Folia 后需要重新核对兼容性。停用模组并重启 Folia 可恢复原音源行为。在设置 → 连接与集成 → 直播与舞台 → 舞台模式选择 Stage API，可另行使用手动舞台模式。
按 P 打开右侧面板，选汽水控制。按 Ctrl+K 搜索汽水舞台也能切歌、暂停或重新匹配歌词。歌曲权限和音质由汽水电脑版管理。
自动歌词用歌名、歌手向在线歌词源匹配。在面板里可搜索其他版本，微调歌词时间。请让此模组独占舞台推送，以免多个来源争用。
