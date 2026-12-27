# Antigravity Appshot for Windows

**同时按下 <kbd>左 Ctrl</kbd> + <kbd>右 Ctrl</kbd>，把当前窗口和可读取的文字放进 Antigravity 对话草稿。** 你可以检查内容、补充问题，再自己点击发送。

[下载 Windows 版](https://github.com/Autumn205/Antigravity-Appshot-Windows/releases/latest) · [图文教程](使用说明.md) · [English](README.en.md) · [反馈问题](https://github.com/Autumn205/Antigravity-Appshot-Windows/issues/new/choose) · [MIT 许可](LICENSE)

![在编辑器看到报错后，同时按左右 Ctrl。快照卡片会出现在反重力输入框内，原有提问仍然保留。](docs/images/overview.png)

*图中使用示例代码和模拟输入框，卡片、预览和设置由插件实际渲染。*

## 能帮你做什么

- **解释报错**　截下编辑器或终端，模型可以同时看到行号、界面和可读取的错误文字。
- **比较多个窗口**　截完第一张，等卡片出现后切到另一个窗口再截。已输入的文字和前一张快照都会保留。
- **检查发送内容**　点击缩略图切换截图和纯文本。发现敏感内容时，点「移除快照」一起删除图文。
- **自己决定去哪个对话**　默认始终追加到当前对话。也可以设成空闲超过 60 秒、草稿为空时，下次截图新建对话。

每次快照占一个附件位。有文字时，底层文件是图文 PDF，第一页放截图，后续页放文字。没有文字时只附图片。插件不改系统剪贴板，不会自动发送消息。

**发送后也能点开卡片，查看原图和文字。** 从 v1.5.3 起，插件能识别反重力的两种文件显示方式。原图还在加载时先显示缩略图。如果加载失败，点「重新加载」即可。旧对话中的快照只要原附件仍可读取，就无需重新发送。

<img src="docs/images/sent.png" width="403" alt="示例对话中，已发送的快照展示编辑器窗口和应用名称，下面是用户的问题">

## 第一次安装

面向 **Windows 11 x64 和 Google Antigravity 桌面版**。已在桌面版 2.42.0 环境测试，并在 2.43.1 上验证安装、连接、相机入口和本机附件读取。卡片回归测试使用隔离的模拟对话。第三方项目，依赖桌面端界面和本机调试接口。升级后可能需要适配。当前界面为简体中文。

1. 安装并打开一次 [Antigravity 桌面版](https://antigravity.google/)。准备 [Node.js](https://nodejs.org/en/download) 22 或更高版本，推荐 24，以及带 Pillow 和 ReportLab 的 Python。系统需要微软雅黑或宋体。
2. 在 [Releases](https://github.com/Autumn205/Antigravity-Appshot-Windows/releases/latest) 下载 `Antigravity-Appshot-Windows-版本号.zip`，完整解压到有写入权限的本地文件夹。没有 Python 依赖时，先展开下面的步骤。
3. 双击 `Install.cmd`。它在本机编译并安装，看到 `Appshot installed` 后保存工作，完全退出反重力。
4. 双击 `Start.cmd`，打开一个可以输入消息的对话。运行 `Check.cmd`，看到「已就绪」就可以截图。
5. 在记事本里输入一行测试文字，同时按住左右 Ctrl，再全部松开。反重力会回到前台。点开卡片检查内容，再点「移除快照」，无需发送就能完成试用。

<details>
<summary><strong>没有 Python 环境？点这里查看准备步骤</strong></summary>

安装 [Python 3.12 x64](https://www.python.org/downloads/windows/) 并保留 Python 启动器。打开解压后的文件夹，在资源管理器地址栏输入 `cmd`，回车。逐行执行以下命令，安装到单独的虚拟环境。

```bat
py -3.12 -m venv "%LOCALAPPDATA%\Antigravity-Appshot-Python"
"%LOCALAPPDATA%\Antigravity-Appshot-Python\Scripts\python.exe" -m pip install -r requirements.txt
```

看到安装成功后双击 `Install.cmd`。如果已装有可用的 Codex Python 运行环境，安装器也会尝试复用它。插件可独立于 Codex 运行。

</details>

> [!IMPORTANT]
> `Start.cmd` 为本次运行开启本机调试。仅在可信电脑上使用，其他本机程序也可能通过调试端口访问应用。普通启动方式不受更改。部分应用会提供滚动区域外的文字，截图像素不会自动打码。**发送前请同时检查截图和纯文本**。附件进入草稿后由 Antigravity 管理，可能保存或同步。

## 相机设置

点击输入框「＋」旁的相机。点「修改」录入快捷键，选择目标对话，再点「保存」。按 Esc 或点外部空白处即可放弃未保存的更改。

<img src="docs/images/settings.png" alt="内嵌快照设置，包含快捷键录制、当前对话、60 秒后新建、恢复默认、取消和保存" width="420">

| 想做什么 | 使用哪个文件 |
| --- | --- |
| 安装或更新 | `Install.cmd`，更新保留快捷键及对话偏好 |
| 启动带插件连接的反重力 | `Start.cmd`，请先完全退出已运行的实例 |
| 查看连接和快捷键状态 | `Check.cmd` |
| 内嵌设置不可用时调整快捷键 | `Settings.cmd` |
| 移除插件及其偏好 | `Uninstall.cmd`，已有对话和已发送的附件保留 |

## 了解更多

- [完整使用教程和故障排查](使用说明.md) · [构建、测试与贡献](CONTRIBUTING.md)
- 使用 [Google Antigravity Sidecars](https://antigravity.google/docs/sidecars/) 启动。交互灵感来自 [Appshots](https://learn.chatgpt.com/docs/appshots)。本项目由社区维护，与 Google 和 OpenAI 没有隶属关系。
- 项目使用 [MIT 许可](LICENSE)。感谢 Brian Mulder 的 [Windows AppShots](https://github.com/brianmulder/windows-appshots/tree/273a1412487e7643aaef9d3918687556c3b4fb84)。文字过滤和窗口捕获相关代码沿用其 [MIT 许可](vendor/LICENSE)。
