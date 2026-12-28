# Index a full interview

Open **File → Interview index & batch export** or **Make shorts → Index full interview**. Use a desktop Chromium browser. The local launcher is `python3 scripts/interview.py` from the repository root. On Mac, **Start Interviews.command** starts the same Python 3 server. If the browser does not open, visit [the local editor](http://127.0.0.1:8765/studio/?interview=1). Keep the server running. Browser storage belongs to that browser profile and origin, including the port.

## First pass

1. **Choose video** and select the original recording. The source stays on the device. Studio verifies a file by hashing fixed 4 MiB slices and hashing the ordered results. Large videos may take a moment to verify. **Local files and recovery → Link original file** can remember a handle when supported.
2. With subtitles, choose **Load SRT**. Use up to 5 MB and 16,000 ordered nonoverlapping cues within the video. This bypasses recognition. **Fill SRT gaps** is optional. It runs the selected language over the recording and adds only speech cues entirely outside the supplied captions.
3. Without subtitles, choose English or Tamil, then **Index full interview**. The first use fetches a verified [speech pack](../transcription/README.md). For offline use choose all the pack files under **Local files and recovery** before indexing. No external inference service is used. Keep the tab open. If the reader reports playback speed, keep the tab active. It needs at least the playback duration plus overlap.
4. **Pause** finishes the current two-minute core. **Stop** abandons uncommitted work. After reopening, pick the saved interview and relink the same video if asked. Click **Resume index**. Only a browser with access to this origin's database can resume those checkpoints. A second tab cannot index the same key at the same time.
5. Search as results arrive. Coverage is the sum of completed core durations. Gaps are reported in **Local files and recovery**. Resume retries them. A confirmed silent interval is a completed checkpoint. The first estimate appears after three completed cores and varies with speech density.

## Review and edit

- Enter an exact phrase, even across caption lines. Clear the search for **Motivational** and **Engineering** picks. Adjust the target of 15, 30, 45, 60 or 90 seconds. **Focus words** replace theme vocabulary. **Transcript** lists lines in source order. Dismissed suggestions stay searchable.
- Review the original recording with **Play cut** or **±15 s**. Use **Include lead-in** or **Extend to pause** as needed. In and out are seconds from the start of the original. The limit of 296 seconds leaves two seconds of audio handles on either side. The out-point is exclusive.
- Correct a caption or add a speaker label in the review pane. The label stays in the index. Neither pack identifies speakers or supplies reliable sentence punctuation. Amber lines indicate low confidence or a join to check. Technical terms, measurements, negations and qualifications deserve a listen. Suggestions can miss context. The score is a heuristic, never a probability of accuracy or popularity.
- Filler cuts are opt-in for time-aligned speech. Leave them unchecked to preserve the entire excerpt. **Silent** deliberately mutes the draft. **Covryn** tracks visual detail only on the selected cut. It does not identify the speaker.
- **Save draft** keeps an independent timeline without switching projects. **Edit timeline** opens a copy for normal Studio edits. Open a saved draft to update that edit. Changes to the index do not alter saved timelines. Switch between 9:16 and 16:9 to set different static pans and zooms. Animation keys and cuts are shared. The original two-hour asset is never inserted as a two-hour project.

## Delivery and recovery

Select reviewed drafts under **Drafts & export**. Choose a view or both views, resolution and encoder. One movie renders at a time. Blood writes H.264 with ALAC. Compact uses browser H.264 and can use AAC on supported hosts. Check platform playback before publishing.

Choose the same writable directory after interruption. Studio verifies a completed movie's byte count and content digest before skipping it. An interrupted movie restarts. Modified drafts require fresh approval. A batch writes per-movie JSON, SRT when captions exist and a run manifest. If folder access is unavailable, download each movie and sidecars before continuing. This fallback has a 512 MiB cap per movie and no on-disk verification.

**Back up index** saves the current visible text, words and draft snapshots in JSON. **Load index or draft** checks the matching video and restores a transcript as timed subtitles with new independent draft copies. Backups exclude model files, original media and raw recognition checkpoints. Relinked JSON drafts support the interview source and generated text only. Keep the Studio project when using other linked assets. Keep the media on disk, especially videos over 512 MiB, which Studio relinks instead of copying into the autosave. Clearing site data can remove all local work.

## Implementation notes

- The dedicated reader supports common single-audio MP4/AAC-LC and WebM/Opus. Multi-track, laced, fragmented or unsupported streams can fall back to native playback if available. Complex timing, missing samples and unsupported formats can require a different source. The existing independent microphone and webcam workflow stays under **Make shorts**.
- Speech uses the same Blood 48 → 16 kHz filter, caption grouping and filler bounds as the existing panel. The external Vosk or Tamil ONNX worker stays warm for a job. Each 120-second core receives up to three seconds of context at each edge. Time-aligned token matching reconciles joins before scoring. Unresolved joins are flagged for review. An interval with missing data never authorizes splicing unrelated passages.
- Verified raw windows live in IndexedDB under file digest, pack hashes, language, reader and preprocessing version, channel policy, frame rate and core geometry. Recompute merged words and search postings from those records without reopening the model. SRT text and corrections, drafts and verified output receipts are stored separately. The media and speech packs stay outside drafts.
- Both themes reuse Blood candidate scores. The reranker weighs the Blood score (30%), beginning, ending and duration (30%), theme terms and structure (20%), available speech confidence (10%) and clean boundaries (10%). It normalizes when confidence is absent. It rejects duplicate or overlapping suggestions within a theme. It can return fewer than five results.
- Two hours of 48 kHz stereo Float32 would occupy 2.57 GiB. A padded 126-second stereo buffer is 46.1 MiB. Transfer, resampling, the model, browser and rendering have additional costs. See [measured results](../RESULTS.md) for the tested workload and limitations.
