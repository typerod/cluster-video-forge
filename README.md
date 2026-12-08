# Cluster Video Forge

A universal, zero-install, 100% browser-based web app that inspects any video's H.264 bitstream and re-encodes it into an **exact OEM-compatible `boot.mp4` / `shutdown.mp4`** for 1920×932 Honda digital instrument clusters.

## Why It Fixes Green / Purple Macroblock Corruption
Embedded automotive cluster hardware decoders (VPUs) choke on default H.264 exports (High Profile, B-frames, `refs > 2`, weighted prediction, VFR, audio tracks, or high single-frame VBV bursts). Cluster Video Forge locks every critical H.264 SPS/PPS/VUI/HRD and MP4 container parameter to match the original OEM `boot.mp4` and `shutdown.mp4`:

- **Resolution**: `1920 × 932` (coded `1920 × 944`, bottom crop `12 px`), square pixels (`1:1`), progressive
- **Codec**: H.264 / AVC (`avc1`), **Main Profile @ Level 4.2** (no 8×8 DCT)
- **Pixel Format**: **8-bit YUV 4:2:0 (`yuv420p`)**, Limited/TV range (`16–235`)
- **Frame Structure**: **0 B-frames** (strict I + P slices, no `ctts`), `refs = 2`, `weightp = 0`, `slices = 1`, CABAC, `aud=1`, `repeat-headers=1`, `nal-hrd=vbr`
- **Timing & GOP**: **60.000 fps CFR**, fixed `60`-frame closed GOP (IDR every 1.0s), `3.00s` (`180` frames), track timescale `60000`
- **Container & Audio**: MP4 (`mp42`), **`+faststart`** (`moov` before `mdat`), **video-only (no audio track)**
- **Built-in Bitstream Verifier**: Instantly parses the MP4 boxes and H.264 SPS/PPS/slices of both your input and encoded output to prove 10/10 green checks before you flash to the cluster.

## How to Run (Any OS)

### Local Launch
- **macOS**: Double-click `start-mac.command` (or run `python3 serve.py` in Terminal)
- **Windows**: Double-click `start-windows.bat` (or run `python serve.py`)
- **Linux**: Run `python3 serve.py`

Your browser opens automatically at `http://127.0.0.1:8765/`.

### Deploy as a Static Website (Zero Backend!)
Because this app uses single-threaded `@ffmpeg/core` WebAssembly (no `SharedArrayBuffer` / COOP-COEP headers required), you can host the folder directly on **GitHub Pages**, **Netlify**, **Cloudflare Pages**, or **Vercel** as plain static files. All video processing happens locally in the user's browser — files never leave the device.
