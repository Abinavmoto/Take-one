# Online interview review

Local search, transcription, theme suggestions and draft editing work without a model account. Online review is optional. It can rank selected excerpts and suggest tighter or wider boundaries. It cannot change captions, execute tools, edit a timeline directly, export, or publish.

## Use the control

1. Open **Interviews**, load timed subtitles or index local speech. Choose a result. Use **Keep** on other suggestions if you want to compare several answers.
2. Select **Review online request**. The current range and up to four other kept ranges appear with nearby lines when available. Every line starts unchecked. Select only lines you want to share. Read and redact the text. Redactions apply to every copy of the same line in this request. Editing these fields leaves local captions intact. No automatic removal of names is implied.
3. Choose a language, a short brief, a provider, a trusted chat-completions relay URL and its model ID. If required, paste a temporary scoped relay token. **Never paste a provider API key.** Verify the relay, provider, price and data policy independently. The cost and retention field is your local note. Without that information Studio displays unknown terms. Neither service is configured or contacted by default.
4. Choose **Preview request**. Check the recipient, model, language, text, count and byte size. Expand **Read the exact request body** to inspect the complete JSON, including the fixed prompt. The bearer header, if used, is disclosed separately and omitted from the text preview. Choose **Change request** for edits or **Keep local** to discard.
5. Check the approval box and choose **Approve & send once**. One approval covers one POST. A browser may first make an OPTIONS permission check without any transcript. There is no redirect, retry or alternate destination. Cancelling after dispatch cannot recall data.
6. Compare the suggested range with the original, listen to both, and check the reason and warning. **Reject suggestions** preserves your selection. **Use range** copies one checked pair of local source boundaries into the review panel. You can still change those points. The usual context check applies before saving or editing the draft. Undo in the timeline reverses opening the new edit.
7. **Local send history** retains the last 20 receipt IDs, relay origins, model IDs, timestamps and outcomes at this browser address. Use **Clear receipts** to remove them. No grant, body, project path, transcript, or model reply is written into receipts. Removing receipts cannot delete any copies held by your provider.

## Service contract

Studio is the client. Supply an existing trusted relay that supports JSON chat completions and keeps provider credentials on the server. Studio has no built-in provider, cloud account or forwarding server. Use a normalized HTTPS endpoint ending in `/chat/completions`, such as `https://relay.example/v1/chat/completions`. For a local companion only, HTTP is permitted on `127.0.0.1` or `localhost` with an explicit port. Credentials in URLs, fragments and queries are rejected.

A cross-origin relay needs to allow the exact Studio origin, POST and the Content-Type header, plus Authorization for a temporary grant. Restrict the relay to authorized users and approved models. The adapter omits cookies and the referrer. Never put private information in the model ID or URL. Use a relay that does not retry or log request bodies. Studio can enforce only its own network behavior. A third party can see network metadata, selected lines, the brief and the protocol fields. No media, file names, absolute offsets or project identifiers are included by Studio.

The wire body contains `model`, `stream: false`, `response_format: {"type":"json_object"}` and two messages. The user message contains a serialized task, brief, language and candidates with integer ordinal IDs, lengths in 30 fps frames and text. Return one completed assistant message under `choices[0].message.content` with `finish_reason` set to `stop`. The content must be a JSON string encoding a proposal like this one.

```json
{"picks":[{"op":"select","candidate":1,"first":2,"last":4,"theme":"engineering","reason":"tradeoff","risk":"qualification"}]}
```

The response body is limited to 64 KiB. The inner proposal is limited to 8 KiB. Blood validates the inner bytes before any range can be used. Lists allow one to five picks, at most one per candidate. Endpoints are inclusive original line IDs. Only consecutive checked lines in one indexed section qualify. Silence gaps over eight seconds are disallowed. Unknown fields, operations, duplicate keys, unsupported values, claims about source timestamps and invalid ranges fail closed. The model supplies a bounded reason and risk code. All displayed quotations and source times come from the local index.

The review engine accepts at most 120 selected lines across five candidates, 2,048 UTF-8 bytes per line, 32 KiB total line text and a 1,024-byte brief. The UI rejects selections covering every transcript line. These limits do not sanitize text that a person manually pastes into the brief or line fields. The one-use ticket binds the reviewed bytes, recipient, model, form, source mapping, project and transcript state, a fresh nonce and the browser session. Preview expires after five minutes. The adapter stops waiting after 45 seconds. The range choice expires ten minutes from send. A changed project or transcript, failed request, cancellation or reload requires a fresh review. A local history entry indicates dispatch, not provider acceptance.

## Rebuild and test

Use Blood 0.0.23 with Clang and wasm-ld. Run the commands from the repository root. The two other new modules use the same toolchain.

```sh
root="$PWD"
export BLOOD_CALLS=off
(cd web/review/src && blood build review.prepare --target wasm32-unknown-unknown --emit cdylib --release -o "$root/docs/studio/blood-review.wasm")
(cd web/delivery/src && blood build delivery.plan --target wasm32-unknown-unknown --emit cdylib --release -o "$root/docs/studio/blood-delivery.wasm")
(cd web/audio/capture && blood build capture.begin --target wasm32-unknown-unknown --emit cdylib --release -o "$root/docs/studio/blood-capture.wasm")
node --test web/review/check.mjs web/delivery/test.mjs tests/web/capture_clock.mjs
export CHROMIUM=/path/to/chromium
python3 web/review/browser.py /path/to/local-video-over-40-seconds.webm
python3 web/delivery/browser.py
python3 tests/web/audio_recovery.py
```

The browser test supplies its own synthetic subtitles, runs an isolated loopback responder and blocks other destinations. It does not need a provider key. A passing test verifies boundaries and workflow, without measuring a real provider's editorial quality.
