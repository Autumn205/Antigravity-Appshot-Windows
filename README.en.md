# Antigravity Appshot for Windows

[简体中文](README.md) · [Get the latest release](https://github.com/Autumn205/Antigravity-Appshot-Windows/releases/latest) · [Illustrated guide in Chinese](使用说明.md) · [MIT License](LICENSE)

Press **left Ctrl and right Ctrl together** in an application to bring its window and available text into your current Google Antigravity draft. Release both keys before capturing again. Review the result and send it yourself.

![Example with a Python error on the left and an Appshot card in a draft on the right](docs/images/overview.png)

The example uses a simulated editor and composer with the actual Appshot card. The plugin interface is currently in Simplified Chinese.

## What you get

- A window capture without selecting a rectangle or replacing the clipboard.
- One attachment per capture. With text available, the first PDF page holds the screenshot and the following pages contain searchable text. Otherwise the attachment is an image. The model may describe a PDF even when the local card shows a thumbnail.
- Click a card for the screenshot and extracted text. You can remove it or add more captures without losing your draft.
- Sent snapshots keep a thumbnail while the original loads. As of v1.5.3 both static and clickable file blocks are supported. If an original is slow or unavailable, use **重新加载** (retry). The plugin only opens the PDF viewer when you explicitly choose **打开原文件** (open original). Ordinary PDFs keep their native appearance.
- The camera next to **+** opens settings. Change the global shortcut or enable a new conversation on the next capture after more than 60 seconds of inactivity. A nonempty draft keeps the current conversation. The default always uses the current chat.

## Setup

Tested on Windows 11 x64 with Antigravity desktop 2.42.0, Windows PowerShell 5.1, .NET Framework 4.8, Node.js 24 and Python 3.12. Installation, connection, the camera button and local attachment access were also checked on desktop 2.43.1. Card regression tests use isolated conversations. Requires Node.js 22 or later and a Chinese system font such as Microsoft YaHei or SimSun. This independent project uses desktop internals that may change with updates.

1. Open [Antigravity desktop](https://antigravity.google/) at least once. Install [Node.js](https://nodejs.org/en/download) and [Python 3.12](https://www.python.org/downloads/windows/) if needed.
2. Download `Antigravity-Appshot-Windows-<version>.zip` from [Releases](https://github.com/Autumn205/Antigravity-Appshot-Windows/releases/latest). Extract it to a writable local directory. In Command Prompt, open that directory and prepare the PDF runtime. You can skip these commands if a compatible interpreter with the required libraries is already available.

```bat
py -3.12 -m venv "%LOCALAPPDATA%\Antigravity-Appshot-Python"
"%LOCALAPPDATA%\Antigravity-Appshot-Python\Scripts\python.exe" -m pip install -r requirements.txt
```

3. Run `Install.cmd`. It compiles the native helper locally and registers a Sidecar in your user profile. Once you see `Appshot installed`, save your work and fully quit Antigravity.
4. Use `Start.cmd` to launch the desktop app with local debugging. Open a conversation and run `Check.cmd`. The ready message starts with `已就绪`.
5. Try a harmless text sample in Notepad. Press both Ctrl keys, open the card in Antigravity and inspect **屏幕截图** (screenshot) and **纯文本** (text). Choose **移除快照** to remove it without sending.

| File | Purpose |
| --- | --- |
| `Install.cmd` | Install or update in place, preserving preferences |
| `Start.cmd` | Start the signed desktop app with local debugging for this session |
| `Check.cmd` | Inspect the plugin status |
| `Settings.cmd` | Open the standalone settings fallback |
| `Uninstall.cmd` | Remove the plugin and its settings while keeping your conversations |

New installs use `%LOCALAPPDATA%\Antigravity-Appshot` and a loader under `%USERPROFILE%\.gemini\config\plugins\appshot-ctrl`. Keep the extracted folder for the launch and removal scripts. Set `APPSHOT_PYTHON` to a full interpreter path if needed. For custom app locations, use `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\manage.ps1 -AntigravityPath "D:\Apps\Antigravity\Antigravity.exe"`.

## Privacy and trust

`Start.cmd` enables local debugging with `--remote-debugging-port=0`. Other local processes may be able to control the app through that port. Use a trusted machine and never forward the port. To run without debugging, fully quit the app and use a regular launcher without the flag. Appshot needs debugging to connect.

Accessible text may include off-screen content. Text filtering has limits. Screenshot pixels are not redacted. Inspect both tabs before sending. The plugin processes captures locally. Antigravity manages attachments once they are added to a draft and may save or sync them.

This is a community plugin, unaffiliated with Google or OpenAI. It uses [Antigravity Sidecars](https://antigravity.google/docs/sidecars/) and includes code adapted from [Brian Mulder's Windows AppShots](https://github.com/brianmulder/windows-appshots/tree/273a1412487e7643aaef9d3918687556c3b4fb84) under the [original MIT license](vendor/LICENSE).
