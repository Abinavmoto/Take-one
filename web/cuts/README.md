# From a recording to an editable short

[Open Make shorts](https://abinavmoto.github.io/Take-one/docs/studio/?shorts=1) in a current desktop browser. The same tool is under **File → Make shorts**. Keep your source files. Save the final movie before replacing an edit. The editor stores one project and its preceding timeline locally, subject to browser storage quotas.

## Index an entire interview

Choose **Interviews** in Studio or **Index full interview** within Make shorts for a searchable, resumable local index. Use a local checkout for features that are still on a development branch. The [interview guide](INTERVIEWS.md) covers speech packs, offline recovery, context review, independent timelines and batch exports. The steps below describe the separate, quick range editor.

## Start with an interview

1. Select **Talk or machine**. Choose an existing video or use **+** next to **Main video**. A time range is measured in seconds from the beginning of the recording. Play the range to listen to the original audio. You can also pause and use **Set in here** and **Set out here**.
2. Choose **Motivational**, **Engineering** or **Story**. Pick a target of 15, 30, 45, 60 or 90 seconds. Use **Focus words** to supply your own keywords instead of the preset vocabulary.
3. **Load SRT** searches timed subtitles across the original file. For speech recognition, choose English or Tamil and press **Find highlights**. The first run needs a [speech pack](../transcription/). For a manual trim, set the in and out points and leave the transcript selector on **Manual range**.
4. Choose one of up to five suggestions. They are continuous excerpts. The scorer uses pauses, sentence boundaries, keyword matches, speaking density and distance from the target length. A natural stopping point can make the excerpt longer or shorter than requested. Check the speaker's meaning in the surrounding footage. Review uncertain phrases and listen to each proposed filler cut. Only checked fillers are removed. SRT filler removal needs separately timed filler cues.
5. Choose Cinematic, Kinetic or Clean. Cinematic adjusts contrast and saturation, adds animated captions when a transcript is present and places short dips at eligible cuts. Kinetic uses animated captions without the grade. Clean uses conventional captions. An opening title, signature and cutaway are optional. Select relevant B-roll sources to insert a muted shot ranked for visual detail, motion and exposure. The ranking cannot check factual relevance.
6. **Build timeline** makes an editable draft. Check the preview, spelling, timing, crop, levels and attribution. Undo or **File → Restore previous edit** returns to the earlier timeline. Use **Export** for 16:9, 9:16 or both. Every encoder writes H.264 with AAC-LC audio unless ALAC is chosen, and Compact fits X's upload limits. Test the file with the publishing platform before posting.
7. Reopen **Make shorts** and select **Reuse last suggestions** for a second cut from the same source. Suggested ranges are available in the same tab until reload. After reload, the edit keeps the source range and timeline clips. To search again, reload the SRT or use the local speech pack.

### Long recordings in the quick range editor

The browser needs to support the original container and codecs. Video metadata is accepted up to eight hours. A timeline can hold an hour. For files over 512 MiB or 15 minutes, the studio avoids decoding the entire soundtrack into RAM. Use **Make shorts**, select a window of up to five minutes, and keep the tab active while Web Audio reads it at playback speed. The in-point may vary by device latency. Dropping these sources into Studio opens the interview index. You can still choose a short manual range in **Make shorts**. Monitor storage before saving large source files. The separate microphone route supports audio up to one hour and 512 MiB, subject to available memory.

A timed SRT is the quickest way to find moments throughout a long recording. Use time-ordered, nonoverlapping cues. The search supports 16,000 cues and a 5 MB SRT. Local speech search scans up to ten minutes from the selected in point, or five minutes when extracting a long video's audio. Move the in point to scan the next window. **Build timeline** with a language selected can also transcribe the exact in/out range. No remote transcription service is involved.

## Record a walkthrough

Use **Record** for the screen, camera and microphone. Stop the take, select its screen clip, then open **Make shorts → Screen + webcam**. Sources from that take retain their shared clock. For separate files, use **+** for each input. The screen clock is zero. For a camera that starts 0.4 seconds later, enter `0.4`. For a microphone started two seconds earlier, enter `-2`. The webcam is muted and a separate mic replaces the embedded source track. Partial overlaps can leave silence or gaps. Review the mix on the timeline.

Use **Shorten detected speech pauses** for speech recordings. It removes internal gaps between confident voiced sections, protects overlapping caption cues and leaves a continuous clip if nothing is detected. Every approved removal applies to the screen, webcam, microphone and captions. Move the webcam to the other corner in Inspector. **Fit** shows the entire image with padding when needed. **Fill** covers the inset and crops its edges. Covryn and manual framing use the same source time in the preview and the exported movie. Keep code and controls inside the framing guides for a vertical version.

## Explain a machine

Select a video clip and choose **Track subject**. Drag a region around a distinctive detail, set the zoom and run the [Covryn tracker](../tracking/). The automatic option picks a visually prominent detail. It has no knowledge of what a particular component or person is. Review every shot after occlusions. **Split scenes** splits the selected clip at proposed shot boundaries.

Open **Motion graphics** for animated type, a tracking arrow, a manual dimension, chart, code highlight, architecture diagram, signature, wipe or dip. Place the playhead at a cut to add a transition. Set the arrow to follow the track. A dimension is a supplied label, never a measurement inferred from pixels. See the [motion controls](../motion/).

## Implementation and checks

The Blood kernels rank candidate windows and compute the complement of approved time cuts. Blood also supplies the video filter, image matching, tracking, motion curves, geometry, speech front end, shot scoring and compressed H.264/MP4 output. JavaScript connects those kernels to the browser UI, Web Audio, file APIs, media decoding, canvas, and optional speech engines. The sequential WebM path handles supported VP8/VP9 files under a 192 MiB pool budget. Other files use native video seeking, which can be slow for long groups of pictures.

From the repository root with Blood 0.0.23, Node 24 and Python Playwright available, run

```sh
web/cuts/build.sh
node --test web/cuts/check.mjs web/tracking/kernel.test.mjs web/motion/test.mjs web/transcription/check.mjs
CHROMIUM=/path/to/chromium python3 web/tests/shorts.py /tmp/edits /path/to/fixture.webm /path/to/mic.wav
CHROMIUM=/path/to/chromium python3 web/tests/shorts_speech.py /path/to/speech-fixtures /path/to/fixture.webm
```

The browser test uses a 12–20 second video twice and a separate mic file of at least ten seconds. It verifies the editing paths using synthetic timed text, signed offsets, a camera inset, B-roll, tracking, save/reload, undo, caption cuts, a 90-frame export and a mobile layout check. It does not validate live camera hardware. See the [real 1080p production test](../RESULTS.md).
