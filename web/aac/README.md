# Blood AAC-LC encoder

`blood-aac.wasm` encodes 48 kHz stereo 16-bit PCM to AAC-LC raw access units for MP4 (AudioSpecificConfig `0x11 0x90`). The studio uses it when the browser has no WebCodecs AAC encoder, for example Chrome on Linux and Firefox. `docs/studio/aac.js` is the binding.

- 1024 sample frames, long sine windows, independent channels, no TNS. Each packet transforms the previous and current frame, so decoders delay the input by exactly 1024 samples. The MP4 edit list removes that delay.
- Scalefactors follow a simple masking estimate (12 dB per Bark upward, 27 dB downward, with a quiet hearing threshold). A rate loop keeps 192 kbps on average with a bit reservoir and never exceeds 6144 bits per channel per frame. Bandwidth is 16.5 kHz.
- Without block switching, sharp transients can show some pre-echo. Platform encoders used through WebCodecs do not have this limit.

Huffman tables in `books.blood` are the spectral and scalefactor codebooks of ISO/IEC 14496-3.

Rebuild with Blood 0.0.23 and `wasm-ld` via `web/aac/build.sh`. `web/tests/x_export.py` checks exports end to end.
