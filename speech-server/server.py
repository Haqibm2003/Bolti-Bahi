"""
Bolti Bahi speech server (optional): speech recognition on the group's own computer.

The app records one utterance and posts it here:

    POST /transcribe?lang=hi-IN      body: the audio (webm/opus, ogg, wav, ...)
    ->   {"alternatives": ["सविता बचत सौ"], "language": "hi"}

    GET  /health                     -> {"ok": true, "engine": "whisper", "model": "small"}

Nothing is stored: the audio is decoded in memory, transcribed and dropped. Text is not logged.

Engines (BOLTI_ENGINE):
  whisper         faster-whisper, every app language (default). BOLTI_MODEL: tiny, base, small, medium, large-v3.
  indicconformer  AI4Bharat IndicConformer 600M multilingual, trained on Indian speech; better Hindi,
                  needs torch + transformers and accepting the model's terms on Hugging Face.

Models download on first start, into the Hugging Face cache. Run: see README.md.
"""
from __future__ import annotations

import io
import logging
import os
import threading
from typing import Callable

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware

ENGINE = os.environ.get("BOLTI_ENGINE", "whisper").lower()
MODEL = os.environ.get("BOLTI_MODEL", "small")
DEVICE = os.environ.get("BOLTI_DEVICE", "auto")
# Origins allowed to call the server; '*' is fine on a private network. Comma separated.
ORIGINS = [o.strip() for o in os.environ.get("BOLTI_ALLOW_ORIGINS", "*").split(",") if o.strip()]
MAX_BYTES = int(os.environ.get("BOLTI_MAX_BYTES", str(5 * 1024 * 1024)))
SAMPLE_RATE = 16_000

# The app's languages; anything else is refused rather than guessed.
LANGUAGES = {"hi", "mr", "ta", "te", "ml", "en"}

log = logging.getLogger("bolti-speech")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


def decode(audio: bytes):
    """Any container the browser records -> 16 kHz mono float32, in memory (PyAV, bundled with faster-whisper)."""
    from faster_whisper.audio import decode_audio

    return decode_audio(io.BytesIO(audio), sampling_rate=SAMPLE_RATE)


def whisper_engine() -> Callable[[bytes, str], list[str]]:
    from faster_whisper import WhisperModel

    model = WhisperModel(MODEL, device=DEVICE, compute_type="int8" if DEVICE in ("auto", "cpu") else "float16")

    def transcribe(audio: bytes, lang: str) -> list[str]:
        segments, _ = model.transcribe(
            decode(audio),
            language=lang,
            beam_size=5,
            vad_filter=True,
            condition_on_previous_text=False,
            # Steers the spelling towards the words the app listens for.
            initial_prompt=PROMPTS.get(lang),
        )
        text = " ".join(s.text.strip() for s in segments).strip()
        return [text] if text else []

    return transcribe


def indicconformer_engine() -> Callable[[bytes, str], list[str]]:
    import torch
    from transformers import AutoModel

    # trust_remote_code runs the model's own loading code from Hugging Face: review it first.
    model = AutoModel.from_pretrained("ai4bharat/indic-conformer-600m-multilingual", trust_remote_code=True)

    def transcribe(audio: bytes, lang: str) -> list[str]:
        if lang == "en":
            raise HTTPException(422, "IndicConformer has no English; use the whisper engine")
        wav = torch.from_numpy(decode(audio)).unsqueeze(0)
        with torch.inference_mode():
            heard = [str(model(wav, lang, "rnnt")).strip(), str(model(wav, lang, "ctc")).strip()]
        # Two decoders give two hearings; the app picks whichever makes most sense.
        return list(dict.fromkeys(t for t in heard if t))

    return transcribe


PROMPTS = {
    "hi": "बैठक शुरू करो। सविता, बचत सौ, किस्त पाँच सौ। रेखा को पाँच हज़ार का कर्ज़। गीता नहीं आई। हाँ। नहीं।",
    "mr": "सभा सुरू करा. सविता, बचत शंभर, हप्ता पाचशे. रेखाला पाच हजार कर्ज. गीता आली नाही. होय. नाही.",
    "ta": "கூட்டம் தொடங்கு. சவிதா, சேமிப்பு நூறு, தவணை ஐநூறு. கீதா வரவில்லை. ஆமாம். இல்லை.",
    "te": "సమావేశం ప్రారంభించు. సవిత, పొదుపు వంద, వాయిదా ఐదు వందలు. గీత రాలేదు. అవును. కాదు.",
    "ml": "യോഗം തുടങ്ങുക. സവിത, സമ്പാദ്യം നൂറ്, തവണ അഞ്ഞൂറ്. ഗീത വന്നില്ല. അതെ. ഇല്ല.",
}

ENGINES = {"whisper": whisper_engine, "indicconformer": indicconformer_engine}
if ENGINE not in ENGINES:
    raise SystemExit(f"BOLTI_ENGINE must be one of {', '.join(ENGINES)}, not {ENGINE!r}")

log.info("loading %s (%s)", ENGINE, MODEL if ENGINE == "whisper" else "indic-conformer-600m-multilingual")
recognise = ENGINES[ENGINE]()
lock = threading.Lock()  # one utterance at a time: a meeting has one microphone

app = FastAPI(title="Bolti Bahi speech server", docs_url=None, redoc_url=None)
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["GET", "POST"], allow_headers=["Content-Type"])


@app.middleware("http")
async def private_network(request: Request, call_next):
    """Chrome asks before an https page may call a computer on the local network; say yes."""
    response = await call_next(request)
    if request.headers.get("access-control-request-private-network") == "true":
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


@app.get("/health")
def health() -> dict:
    return {"ok": True, "engine": ENGINE, "model": MODEL if ENGINE == "whisper" else "indic-conformer-600m-multilingual"}


@app.post("/transcribe")
async def transcribe(request: Request, lang: str = Query("hi-IN")) -> dict:
    code = lang.split("-")[0].lower()
    if code not in LANGUAGES:
        raise HTTPException(422, f"language {lang!r} is not one of the app's")
    audio = await request.body()
    if not audio:
        return {"alternatives": [], "language": code}
    if len(audio) > MAX_BYTES:
        raise HTTPException(413, "audio too long")
    try:
        with lock:
            alternatives = recognise(audio, code)
    except HTTPException:
        raise
    except Exception as error:  # a broken recording must not take the server down
        log.warning("could not transcribe %d bytes: %s", len(audio), type(error).__name__)
        raise HTTPException(400, "could not read the audio") from None
    log.info("%s: %d bytes -> %d alternative(s)", code, len(audio), len(alternatives))
    return {"alternatives": alternatives, "language": code}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=os.environ.get("BOLTI_HOST", "0.0.0.0"), port=int(os.environ.get("BOLTI_PORT", "8765")))
