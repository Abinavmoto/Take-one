# The local editing workspace

Run **Start Studio.command** on a Mac with Python 3 or run `python3 scripts/interview.py --studio` at the repository root. Use a current Chromium browser on [localhost](http://127.0.0.1:8765/studio/). Keep the terminal and tab running during recognition or rendering.

## Turn one recording into several edits

1. Choose **Projects → New project**. Name the timeline in the header. Import your video and optionally its timed SRT together. Long recordings open Interviews automatically. For a shorter recording choose **Interviews** and select a source.
2. Load subtitles or run the local English or Tamil pack. Pause finishes the current two-minute checkpoint. Reopen in the same browser profile and relink the original file if requested. See the [interview guide](cuts/INTERVIEWS.md) for storage, index backup and recovery.
3. Compare **Motivational** and **Engineering**. Keep or pass on a suggestion separately for each theme. Exact phrase search remains available. Listen to the surrounding answer and check who spoke, numbers, qualifications and missing context. Correct transcript lines before saving new drafts.
4. Name and save independent drafts. In **Drafts & export**, open a draft for editing, create another version of the idea with a new name or revisit its history. Opening an edit brings its source offsets and editable captions into the workspace. Each draft has its own saved history. Edits to the transcript do not rewrite existing captions.
5. Use the bottom bar to move between tools. Check the wide and vertical layouts separately. Use **Deliver → Drafts & export** for the interview queue. Review each draft again after a change. Reuse the same destination folder to resume a batch. The browser can only verify finished files when it has folder access.

## Shared timeline

| Workspace | What you can do |
| --- | --- |
| Projects | Open another local project, save an independent copy, name a version or restore an earlier version. A restore becomes the current edit while retaining later versions in history. |
| Media | Import video, sound, pictures, OBJ (with MTL), GLB, glTF and timed subtitles, reopen an index or record a take. |
| Cut | Compare the raw picture with the program frame. The source time uses the original recording. The large monitor uses timeline time. Jump via captions, mark **In** and **Out** and keep the range across all tracks. Out includes the displayed frame and shows the next frame as the exclusive end. |
| Edit | Choose a clip and link overlapping picture, audio and caption clips. Moving, splitting, duplicating and removing a group uses one undo step. Edge trims remain individual. Ripple delete closes the selected time span across **every** track, including hidden tracks. Use Undo to reverse it. |
| Effects | Add a motion graphic, title or 3D design. Keyframe the selected clip or follow a visual detail with Covryn. |
| Color | Inspect the sampled program RGB histogram and adjust brightness, contrast and saturation. Preview bypass affects only the selected clip and always leaves the exported grade intact. |
| Audio | Control track gain, mute and solo for both playback and export. Use the Inspector for clip volume. Review pauses, transcribe, generate a voice-over from a script, or record a voice-over. |
| Deliver | Save a frame, subtitles, a single MP4 or both views. Open the interview queue for reviewed drafts. Blood encodes H.264 and packages the movie locally. |

On a narrow display the **More** menu contains Effects, Color, Audio and Deliver. Use the media and Inspector buttons above the viewer to reopen a panel. Use Escape to dismiss it. Resize the timeline by dragging its separator or focusing it and using the up and down arrow keys.

**Shortcuts** include Space for playback, left and right arrows for individual frames, I and O for range boundaries, S to split, Shift+L to link, Shift+Delete to ripple delete, and Ctrl or Command with S for Projects, D to duplicate, Z to undo and Shift+Z to redo.

## Optional model review

Select a result and choose **Review online request** in Interviews. Tick only the lines you want to send. Redacting one line updates repeated copies of it in this request. Verify the recipient, relay, model, brief and line text in the preview. The service needs a [configured chat-completions relay](review/README.md). No provider is selected by default. Choosing **Keep local** returns to the local results. After sending, play both versions. **Use range** sets the In and Out controls. Check context and choose **Edit timeline** or **Save draft** independently.

## Screen, webcam and separate mic

Open **Make shorts → Screen + webcam** and choose the main screen file, optional camera and separate microphone. The microphone takes over the source sound. Use a negative offset for an input started early and a positive offset for one started late. Check how much of the retained timeline each file covers. A file that misses the entire edit must be realigned or removed. Partial coverage shows a warning. Listen for any missing audio before exporting. Save, reopen and check framing and sound in both views.

## Recording under load

In **Record**, choose **Reduce video load** to request a screen up to 1280 × 720 at up to 15 fps and a lower-resolution camera. The browser decides the actual stream settings. If incoming timestamps confirm more than 80 ms of missing sound, a warning names the affected input while recording. On Stop, Studio also checks for a missing tail. Click **Audio gap** in the viewer to inspect the take, including after a reload. Silence preserves synchronization where packets never arrived. Listen back before exporting. If gaps persist, record sound separately and import the WAV. This diagnostic requires timestamped input, which some browsers do not provide.

Select a recorded Voice clip in Edit. **Replace voice from WAV** takes a clean, aligned, full-length integer PCM recording with the original channel count. Include the sections already removed from the edit. All pieces using that source switch together, retaining trims, offsets and volume. Undo restores the old source. For independent start times, use the separate mic offset in Make shorts. See the [capture guide](audio/capture/README.md) for accepted files and timing limits.

## Verified delivery

The queue checks the draft and approval again as each job runs. If the draft changes, review the new version before resuming. Reopen the same output folder to reuse completed files. Studio checks the source, revision, frame map, output settings, file size and digest. Damaged movies are rendered under a fresh name. Missing or changed Studio subtitle and draft sidecars are regenerated. Keep hand-edited sidecars elsewhere. The downloads fallback cannot verify an existing folder.

## Version and source rules

- Normal edits are saved to the browser after a short idle interval. Wait for **Saved locally** before closing. The most recent 20 automatic versions and all named versions are retained per project. Project copies receive independent identifiers. Checkpoint snapshots share a single stored blob for matching source fingerprints. Studio reads the original single-project browser save and adopts it on the first successful save.
- A new edit in a second tab cannot silently replace a newer project head. Use **Projects → Save a copy** if the browser reports a conflict. Desktop project history, undo in the active timeline and the interview draft list serve different purposes. Opening projects resets the active undo stack.
- The first aspect change fits 3D model clips to the new frame and moves titles and callouts into the title-safe area. Later switches restore the framing saved for that view. Pan, scale, Fit or Fill, inset, caption positions, size and animation keys may still differ between 16:9 and 9:16. Use **Copy to** in the Inspector when you want to synchronize one clip. Timing, media, text, color and audio stay shared. Press **G** for safe-area guides; they are preview-only.
- Keep the original files. Interviews above 512 MiB use verified relinking. Browser site data is local to the exact browser profile and address. Removing site data removes projects, recognition checkpoints and cached packs. After migration, older Studio previews cannot read the new project history. An interview index backup is separate from a full project with additional assets.
- The editable timeline runs at 30 fps and is limited to one hour. Keep indexed excerpts within a 296-second source span for bounded audio. A two-hour interview is a searchable source. The workspace does not create a two-hour master.
