# Use Take One with Codex

The server speaks MCP over standard input and output. Its executable is written in Blood with the pinned `mcp.stdio`, `mcp` and `jsonrpc` packages. It listens on no network port. The only required executable for inspection is `take-one-mcp`. Editing and rendering run the local Bloodline editor.

## Connect in one command

On an Apple Silicon Mac, finish **Setup.command** and install the Codex CLI. From the repository root, choose one command. To try the server with a private, read-only copy of Narrate, run

```sh
bash mcp/connect.sh --demo
```

For editing and rendering on a fresh copy of Narrate, choose this command instead.

```sh
bash mcp/connect.sh --demo --trusted
```

The demo uses original Blood animation and eight caption blocks. It copies only the sample source files and creates an empty media folder. The script builds the server if necessary, checks the project, and registers the local executable with Codex using standard input and output. It does not open the editor or contact a model. It prints the demo's path under `projects/`. Open that exact folder in Take One to follow edits. Keep the repository and project in place. No API key is needed for the server.

Start a fresh Codex session and ask “Use Take One to list my clips and show me the first three captions.” The default mode reads the saved manifest and exposes only `timeline` and `captions`. The project is fixed at launch. Tool arguments cannot select another project.

## Connect your own project

Trusted mode can edit your project and run local Blood scripts through the editor. Review the project first. Use a copy for experiments. To connect an existing project, point to the directory containing its `project.json`.

```sh
bash mcp/connect.sh --project "$HOME/Movies/My First Cut" --trusted
```

An existing registration is left untouched by default. Inspect it with `codex mcp get take-one`. To deliberately switch the registered project, append `--replace` to your chosen command. Codex may reset per-server settings when replacing that entry. The old project stays on disk.

With the editor closed, Bloodline edits the project and saves it directly. With the same project open, the CLI sends the edit to its tab, then the server requests a save if one is pending. The inspection tools read saved files. Finish manual drags and wait for autosave before querying. If an edit reports an uncertain save, inspect the timeline before repeating it. Render commands use the local Apple media stack and need a working Mac graphics session.

For exports longer than a minute, set `tool_timeout_sec = 600` under the existing `[mcp_servers.take-one]` entry in `~/.codex/config.toml`. See [Codex MCP setup](https://developers.openai.com/codex/mcp/). The server runs one editor command at a time with a nine-minute timeout. After a timeout, check the timeline and output directory before trying again. To disconnect, run `codex mcp remove take-one`.

| Tool | Example arguments | Result |
| --- | --- | --- |
| `timeline` | `{}` | Saved project dimensions, tracks and clips with controls |
| `captions` | `{}` | Caption IDs, text, time ranges and highlight phrases |
| `set_caption` | `{"id":"cc-1","text":"Watch the truck."}` | Replaces the whole caption, clearing old word timing and line two. Supply `highlight` only for clips exposing Highlight |
| `move_clip` | `{"id":"cc-1","at":0.2}` | Changes the start on the same track if there is space |
| `trim_clip` | `{"id":"cc-1","start":0.1,"end":2.0}` | Keeps a subrange using absolute seconds |
| `add_voiceover` | `{"file":"mic.m4a","at":0}` | Adds an existing file in media/ on a new back track |
| `mute_clip` | `{"id":"guide","muted":true}` | Silences a guide or a video clip's audio |
| `reframe_clip` | `{"id":"recording","scale":1.18,"x":0,"y":-484}` | Adjusts a placed media clip. Camera moves inside a Blood script belong in that script |
| `check_project` | `{}` | Compiles local scripts and checks for errors |
| `render_still` | `{"at":1.5}` | Writes a PNG and returns its path |
| `export_video` | `{}` | Writes an MP4 with sound and returns its path |

IDs vary per project. Inspect first. The demo draws the truck from code. To try `reframe_clip`, add a video to your project and use its clip ID. Try “Use Take One to shorten the first caption, check the project and render a frame at one second. Show me the image before exporting.”

**Local scope.** The server reads a regular project.json file up to 4 MiB, accepts no shell text or output paths, and only adds individual local audio files under media/. It creates timestamped outputs beside project.json. It never enables film permissions or launches task providers. Code in a trusted project can run with the editor’s permissions. Your Codex client can pass tool results, including text and local paths, to the configured model. Use an offline workflow if those details must stay on the machine.

## Build and test

The first build fetches the Blood source archive pinned by Bloodshot and verifies its SHA-256 digest. Subsequent builds reuse the extracted packages. To build offline, supply `BLOOD_SOURCE_ARCHIVE` pointing to that exact archive, and `BLOOD` pointing to an absolute path to the Blood 0.0.23 compiler. The output directory can be changed with `TAKE_ONE_TARGET`.

```sh
bash mcp/build.sh
python3 mcp/test_server.py
# On an Apple Silicon Mac with the editor built and the Narrate example available
TAKE_ONE_NATIVE_TEST=1 python3 mcp/test_server.py
```

Python is only used by the test client. The suite exercises the compiled server, a temporary editor fixture for both live and closed sessions, malformed requests, filenames with spaces, Tamil captions, invalid arguments, permissions and process failures. When Codex is on PATH, another test checks connection, refusal and explicit replacement using a temporary `CODEX_HOME`. The optional Mac test edits a temporary project copy and checks actual PNG and MP4 headers.
