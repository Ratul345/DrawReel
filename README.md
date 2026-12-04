<p align="center"><img src="assets/logo.svg" width="96" alt="DrawReel logo"></p>

<h1 align="center">DrawReel</h1>

<p align="center">A small Windows video editor for videos that are drawn with code.<br>
<a href="README.bn.md">বাংলা</a></p>

<p align="center"><img src="assets/trailer.webp" width="720" alt="DrawReel trailer"><br>
<a href="https://github.com/Ratul345/DrawReel/raw/main/assets/trailer.mp4">Download the trailer with sound</a></p>

You, or an AI agent, write the lines and the drawing code. DrawReel previews it, lets you fix things by hand, and exports an MP4. It is built with Tauri 2 and Rust, with no web framework.

## Why it exists

DrawReel was built so that small fixes do not need the AI agent. Move a drawing, change a line or adjust the timing yourself in the app, and save your tokens for the big jobs.

## What it does

- Tall 9:16 (Reels, Shorts) and wide 16:9 (YouTube) videos
- Timeline with split, copy, trim, snapping, undo and redo
- Click any drawing to move, resize, turn or hide it
- Subtitles, section labels and thumbnails
- Built-in synthesised background music that ducks under the voice
- A command line and an MCP server, so AI agents can make and edit videos
- English or Bangla interface (View menu)

## What you need

- Windows 10 or 11 with WebView2
- [FFmpeg](https://ffmpeg.org/) on `PATH` (not included)
- To build: [Rust](https://rustup.rs/) and the Visual Studio C++ build tools

## Download

Get the latest zip from [Releases](https://github.com/Ratul345/DrawReel/releases/latest), extract it and run `DrawReel.exe`.

## Build and run

```powershell
.\build.ps1
```

```powershell
.\DrawReel.exe
```

Keep `DrawReel.exe` and `drawreel-cli.exe` in the same folder. The files in `ui/` are embedded in the app, so build again after changing them.

## Use it with an AI agent

Open the **MCP** menu in the app and copy the setup for your agent. For Claude Code, run this from the DrawReel folder:

```powershell
claude mcp add --scope user drawreel -- "$PWD\drawreel-cli.exe" mcp
```

`drawreel-cli.exe help` lists the commands. Agents read [ai/AGENTS.md](ai/AGENTS.md).

## A video project

A folder with `project.json` (lines, timing, settings), `scenes.js` (drawing code), `voices/` and optionally `fonts/`. Exports go to `out/`.

## Safety

A project's `scenes.js` is program code and runs when the project is opened. It is not sandboxed yet. **Only open projects from people you trust.**

## Source layout

| Folder | What is in it |
|---|---|
| `ui/` | The editor: HTML, CSS and plain JavaScript |
| `src-tauri/` | The Rust app and the command line tool |
| `ai/` | Agent guide and starter project |
| `assets/` | Logo |

## Not done yet

Sandbox for project code, installer, code signing.

## License

[MIT](LICENSE). Voices, fonts and music you add to a project keep their own licences.
