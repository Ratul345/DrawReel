# DrawReel: guide for AI agents

DrawReel is a Windows app that makes animated story videos from code: tall 9:16 (1080x1920) or wide 16:9 (1920x1080).
You can make a new video or edit an existing one. The user sees your changes live in the app.

## Tools
Use whichever you have. Both do the same things.
- Command line: `drawreel-cli.exe` in the DrawReel folder (`drawreel-cli help`).
- MCP server: `drawreel-cli.exe mcp` (tools: guide, list_projects, new_project, read_project, write_project, check, preview, speech_times, thumbnail, export, open_in_app).

## Work loop
1. `drawreel-cli new <dir> [title] [9:16|16:9]` creates an EMPTY project (no phrases, `S = {}`; you write both) for a new video (it also appears on the app's home screen; `drawreel-cli projects` lists recent ones), or read the existing `project.json` and `scenes.js`.
2. Edit the files.
3. `drawreel-cli check <dir>` and fix every error.
4. `drawreel-cli sheet <dir>` and LOOK at `out/sheet.jpg`. Also look at single frames (`drawreel-cli frame <dir> 3 8.5`).
   Fix drawing mistakes: extra or missing limbs, things covering faces, text covering art, objects off screen.
5. `drawreel-cli export <dir>` only when the user wants the final MP4 (`out/<name>_studio.mp4`).

Do not post or upload anything unless the user asks.

## Project folder
    project.json   text, timing, settings
    scenes.js      the drawing code
    voices/        narration audio (optional)
    fonts/         font file (optional)
    out/           everything rendered

## project.json
Only `phrases` is required. Missing settings get sensible defaults.

    {
      "title": "...", "name": "file_name_without_spaces", "fps": 30, "tail": 1.6,
      "format": "9:16",                   // or "16:9"
      "scenes": "scenes.js",
      "voice": "voices/story.mp3",        // "" = no narration yet
      "font": "",                         // optional "fonts/X.ttf", loaded as family 'FreeSans'
      "audio":   { "voice": 100, "music": 100, "duck": true },
      "caption": { "show": true, "y": 345, "size": 66, "highlight": "#FFD43B", "bg": 86 },
      "label":   { "show": true, "y": 200, "size": 44 },
      "thumb":   { "title": "", "y": 560, "size": 100 },
      "phrases": [
        { "text": "one spoken sentence", "label": "short section name", "scene": "shotName", "start": 0.0, "end": 2.4 }
      ]
    }

(Real files are plain JSON, without comments.)

- One phrase = one shot. `scene` must be a key of `S` in scenes.js.
- `start`/`end` are seconds. Leave them out of ALL phrases to have them estimated from text length.
  With a voice file, run `drawreel-cli speech <dir>` and set them from the spoken spans.
  The app can add a voice to an empty project (saved as `voices/voice_*.mp3|wav|m4a|ogg`): keep that `"voice"` value and time the lines to it.
- Change the picture every 3 to 5 seconds.
- 9:16: keep `caption.y` near the top. Never place it in the bottom 35% of the screen: Reels buttons cover it.
- 16:9: defaults are caption y 960 (near the bottom), label y 90, thumb y 420.
- To make a 16:9 version of a 9:16 video, copy the project to a new folder, set `"format": "16:9"`, remove
  `caption`, `label`, `thumb.y` and `edits`, and redraw the shots for the wide frame. Changing the format alone
  does not rearrange the drawing.
- Music is synthesised by the app (soft piano and strings). Only its volume is set here.

## scenes.js
Plain JavaScript, run with three variables already defined: `c` (CanvasRenderingContext2D), `W` and `H` (1080x1920, or 1920x1080 for 16:9).
It must define these three names:

    const F = size => `700 ${size}px 'Nirmala UI'`;        // font used for subtitles
    function fillR(x, y, w, h, radius, color) { ... }      // filled rounded rectangle
    const S = { shotName(t, p) { ... }, other(t, p) { ... } };

- `t` is seconds from the start of the video, `p` is seconds since this shot began.
- Draw the whole frame every call, from `t` and `p` only (no stored state, no Math.random):
  the same time must always give the same picture.
- Paint the background past the edges (for example from -700 to W+700): the camera zooms slightly.
- 9:16: keep art between y=500 and y=1700. Subtitles sit above it.
- 16:9: keep art between y=150 and y=880. The label sits above it, subtitles below.
- Save and restore the canvas state around transforms.
- No network, no images from the web, no DOM, no timers.

### Let the user fix your drawing by hand
In the app the user can click any drawing and move, resize, turn or hide it. That works per
`function name(x, y, ...)` call, so:
- Draw every character, prop and movable body part (head, each hand, each eye) with its own top-level
  `function` declaration (not an arrow function or inline code), with x and y as the first two arguments.
- The user's fixes are saved in `project.json` under `"edits"`. Keep that field when you rewrite the file.
  Keys depend on call order (`rabbit#0/ell#2`), so if you change the drawing code of a shot, check it with
  `drawreel-cli sheet`, and remove only the entries of `edits` that no longer fit.
