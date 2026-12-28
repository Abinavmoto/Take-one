# Take One import relay

The studio is a static page. Browsers can download a direct media file when that host sends CORS headers. YouTube and X post pages do not. This optional Cloudflare Worker looks up a public post, picks a video file, and streams the bytes back with CORS headers.

It is locked to the studio origin and to X / YouTube media hosts. It is not an open proxy.

## What it does

| Path | Purpose |
| --- | --- |
| `GET /health` | Liveness check |
| `GET /resolve?url=` | Turn a YouTube, X or allowed media URL into a filename, media URL and caption list |
| `GET /media?url=` | Stream an allowed media URL with CORS headers |
| `GET /captions?url=` | Fetch a YouTube timed-text track and return SRT |

Allowed browser origins:

- `https://abinavmoto.github.io`
- any `http://127.0.0.1` or `http://localhost` origin, so a local studio can use the same relay
- extra origins in `ALLOWED_ORIGINS`

Allowed upstream hosts: `video.twimg.com` and other `*.twimg.com` media, `*.googlevideo.com`, and YouTube caption hosts.

## Deploy with Wrangler

Cloudflare's free Workers plan is enough for personal use. As of the Workers free tier notes, that plan includes 100,000 requests per day and a small CPU budget per request. Streaming the video body does not count as CPU wait time, but looking up YouTube or X still uses CPU. A long 512 MiB download is one request.

```sh
cd relay
npx wrangler@4 login
npx wrangler deploy
```

Wrangler prints a URL such as `https://takeone-relay.<account>.workers.dev`. Paste that URL into the studio **Relay URL** field. The studio stores it in `localStorage`.

To allow another studio origin, for example a fork's GitHub Pages site:

```sh
npx wrangler deploy --var ALLOWED_ORIGINS:https://abinavmoto.github.io,https://example.github.io
```

Or edit `ALLOWED_ORIGINS` in `wrangler.toml`.

Local preview:

```sh
npx wrangler dev --var REQUIRE_ORIGIN:0 --var ALLOW_LOCAL_MEDIA:1
```

## Limits

- Public posts only. Private, protected, age-gated and removed posts fail with a clear error.
- YouTube lookup uses the undocumented InnerTube player API. ANDROID is tried first because it currently returns unsigned MP4 links. YouTube can change client versions, require a PO token, or answer `LOGIN_REQUIRED` from some networks. When that happens the relay reports the failure; it cannot keep working without an update.
- X lookup uses the signed syndication endpoint, then guest GraphQL if syndication fails. Both are unofficial and can change.
- Files over 512 MiB are refused.
- The worker does not log in, bypass DRM, or fetch arbitrary websites.
- Import only videos you own or have rights to.
