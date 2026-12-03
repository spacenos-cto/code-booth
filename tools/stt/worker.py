"""Local speech-to-text for Code Booth (no internet after the first model download).

Reads one JSON request per line on stdin: {"id": ..., "path": "<audio file>"}
Writes one JSON reply per line on stdout: {"id": ..., "text": "..."} or {"id": ..., "error": "..."}
"""
import json, subprocess, sys

import numpy as np
from faster_whisper import WhisperModel

MODEL = sys.argv[1] if len(sys.argv) > 1 else "base.en"
model = WhisperModel(MODEL, device="cpu", compute_type="int8")
# Words a spoken booth rule uses: helps Whisper pick "press two" over "press to".
PROMPT = "When I press 2, the app repeats the last answer. Press 1. Press 8. Kiro."


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


print(json.dumps({"ready": True, "model": MODEL}), flush=True)
for line in sys.stdin:
    try:
        req = json.loads(line)
        segs, _ = model.transcribe(load(req["path"]), language="en", initial_prompt=PROMPT, vad_filter=True)
        print(json.dumps({"id": req.get("id"), "text": " ".join(s.text.strip() for s in segs).strip()}), flush=True)
    except Exception as e:  # keep serving
        print(json.dumps({"id": None if 'req' not in dir() else req.get("id"), "error": str(e)}), flush=True)
