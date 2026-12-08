# Bolti Bahi speech server (optional)

Speech recognition on the group's own computer instead of the browser's cloud service.
Use it when the meeting place has no internet, when audio must not leave the group, or on a
browser with no speech recognition of its own (Firefox).

The app works without it. Nothing here runs unless you start it.

## What it does

```
POST /transcribe?lang=hi-IN   body: one recorded utterance (webm/opus from the browser)
  -> {"alternatives": ["सविता बचत सौ"], "language": "hi"}
GET  /health
  -> {"ok": true, "engine": "whisper", "model": "small"}
```

Audio is decoded in memory, transcribed and dropped. Nothing is written to disk; the log shows
sizes and counts, never what was said.

## Run it

With Docker, from the repository root (the model, about 0.5 GB for `small`, downloads on first start):

```powershell
docker compose --profile speech up --build
```

Or with Python 3.10+:

```powershell
cd speech-server
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python server.py
```

Then in the app: **सेटिंग → अपना आवाज़ सर्वर** → `http://localhost:8765` → **जाँचें और जोड़ें**.
The mic now listens through the server. **हटाएँ** goes back to the browser's recogniser.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `BOLTI_ENGINE` | `whisper` | `whisper` (faster-whisper, every app language) or `indicconformer` |
| `BOLTI_MODEL` | `small` | Whisper size: `tiny`, `base`, `small`, `medium`, `large-v3`. Bigger hears better and runs slower. |
| `BOLTI_DEVICE` | `auto` | `cpu`, `cuda` or `auto` |
| `BOLTI_PORT` | `8765` | Port |
| `BOLTI_ALLOW_ORIGINS` | `*` | Origins allowed to call it, comma separated, e.g. `https://bolti-bahi.example.org` |
| `BOLTI_MAX_BYTES` | 5 MB | Largest upload accepted |

`indicconformer` uses AI4Bharat's IndicConformer 600M multilingual model, trained on Indian speech.
It needs `torch` and `transformers` (uncomment them in `requirements.txt`), acceptance of the model's
terms on Hugging Face, and `trust_remote_code`, which runs the model's own loading code: read it first.
It returns two hearings (RNNT and CTC decoders); the app picks the one that makes most sense.

## Phones

Browsers allow the microphone only on `https://` pages (or `localhost`), and an `https://` page
can only call an `https://` server. So:

- **Laptop demo:** run the app and the server on the same laptop: `http://localhost:3000` and
  `http://localhost:8765`. This works as is.
- **Phone:** open the app over `https://` and give the server an `https://` address too, for
  example with a reverse proxy that has a certificate (Caddy: `caddy reverse-proxy --from asr.example.org --to :8765`)
  or a private tunnel such as Tailscale. Set `BOLTI_ALLOW_ORIGINS` to the app's address.

Chrome asks before an `https://` page calls a computer on the local network; the server answers
yes (`Access-Control-Allow-Private-Network`).
