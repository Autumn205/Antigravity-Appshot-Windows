# 构建、测试和反馈

## 源码分工

| 位置 | 用途 |
| --- | --- |
| `src/` | C# 快捷键、前台窗口捕获、UI Automation、Windows OCR、闪光音效和备用设置窗口 |
| `sidecars/capture/main.mjs` | 连接经校验的反重力本机调试目标，协调截图和输入焦点 |
| `sidecars/capture/card.js` | 处理草稿、附件、历史快照卡片和预览 |
| `sidecars/capture/panel.js` | 在独立脚本环境中提供内嵌设置 |
| `sidecars/capture/snapshot.py` | 通过进程管道接收数据，在内存中生成单文件图文快照 |
| `scripts/` | 编译、主程序签名检查、安装路径、配置和状态诊断 |
| `vendor/` | Brian Mulder 的文字过滤代码和上游 MIT 许可 |

## 本地构建

按 [README](README.md) 准备桌面环境。在项目根目录打开 Windows PowerShell 5.1，运行下列命令。编译产物位于 `dist/appshot-ctrl`。单独编译不会注册插件。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tests\Verify.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tests\ShortcutTests.ps1
```

`Verify.ps1` 检查快捷键防重复、文字过滤、脚本语法和系统 OCR。`ShortcutTests.ps1` 在隔离的测试窗口里短暂注册组合键，覆盖冲突、回滚、持久化和深浅色设置。测试期间不要操作这些窗口。

## 图文、界面和安装测试

以下示例使用首页创建的虚拟环境。已有兼容环境时可将 `APPSHOT_PYTHON` 指向它。额外测试依赖为 pypdf、Playwright 和本机 Edge。网页测试在模拟输入框中运行，不会发送真实消息。

```powershell
$env:APPSHOT_PYTHON = "$env:LOCALAPPDATA\Antigravity-Appshot-Python\Scripts\python.exe"
& $env:APPSHOT_PYTHON -m pip install "pypdf>=6,<7"
& $env:APPSHOT_PYTHON -I -B -X utf8 .\tests\VerifySnapshot.py
npm install --no-save --package-lock=false playwright
node .\tests\QuickReturn.mjs
node .\tests\HistoryAndTarget.mjs
node .\tests\SentCards.mjs
node .\tests\Panel.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tests\Install.ps1
```

- `VerifySnapshot.py` 检查图片像素、中文、文字分页、附件内容恢复和体积超限处理。
- `QuickReturn.mjs` 检查输入焦点、落位动画、连续打字、输入法、发送保护和中途取消。
- `HistoryAndTarget.mjs` 检查历史卡片、连续两次读取失败后恢复时的逐帧显示、普通附件、60 秒边界、草稿保护和对话变化。
- `SentCards.mjs` 覆盖两种历史附件样式、对话延迟显示、宽图布局、点击预览、手动重试、快速关闭、批量重建、流式文件体积限制及原生文件回退。它使用合成图片并拦截外部请求。
- `Panel.mjs` 检查相机面板定位、快捷键录制、关闭和保存。设置 `APPSHOT_UI_CHECK=1` 可将测试界面保存到 `dist/build`。
- `Install.ps1` 使用 `dist/build` 下的临时用户目录，安装、更新、校验副本再卸载。需要真实、有效的 Google 桌面程序签名以及装有 pypdf 的 Python 环境。若反重力安装在自定义位置，可追加 `-AntigravityPath 'D:\Apps\Antigravity\Antigravity.exe'`。脚本不会启动反重力。

`tests/Fixture.cs` 和 `tests/AG-CTRL-TEST/` 是单独的桌面联调样例。上面的测试不会运行它们。手动编译运行 Fixture 会模拟左右 Ctrl，可能会向正在使用的反重力草稿添加测试窗口的快照。请先切换到专用的空白测试对话。

## 提交修改

1. 说明复现步骤、改动目标和实际跑过的测试。界面有变化时请附使用示例数据的截图。
2. 保留「不自动发送、保留草稿、不覆盖剪贴板、目标不明则取消」的行为。务必同时检查截图与文本的处理路径。
3. 不要提交用户目录、调试地址、聊天记录、真实快照、密钥、状态文件或本机构建产物。修改复用代码时保留上游许可。
4. 发布前同步 `plugin.json` 和 `sidecars/capture/card.js` 中的版本，使用干净源码重新构建并运行安装回归测试。

[反馈问题](https://github.com/Autumn205/Antigravity-Appshot-Windows/issues/new/choose)时请只附脱敏后的诊断文字。公开 Issue 所有人均可查看。
