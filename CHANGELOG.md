# Changelog

All notable changes to **Cluster Video Forge** are documented in this file.

## [v1.7.0] — 2026-12-09
### Changed
- **Streamlined OEM-Locked Interface:** Removed the 3 bitrate/FPS preset cards (`Cluster Safe`, `OEM Carbon Copy`, `Anti-Choppy`) and the Advanced Bitstream Overrides panel so users can only adjust **Framing/Crop**, **Playback Speed / Fit Length**, and **Clip Section (Start/End & Duration)**.
- **Restored Proven Bitstream Spec:** Locked all encodes to the proven `v1.0–v1.3` OEM-matched profile (`1920×932`, `60 fps`, `H.264 Main@L4.2`, `2.8M avg / 6M max / 6M buf`, `GOP 60`, `yuv420p`, `0 B-frames`, no audio) and removed `force-cfr=1` / `pic-struct=1` introduced in `v1.4.0`.
- Added inline **Fit Output Length (sec)** input directly under `Fit → 3s` mode.

## [v1.6.0] — 2026-12-08
### Added
- Visible version badge (`v1.6.0`) in the top navigation bar so you can always verify which build is loaded locally or on GitHub Pages.
- Clickable in-app **Changelog & Version History** modal directly from the header version badge.
- `CHANGELOG.md` and `js/version.js` single-source release tracking.

## [v1.5.0] — 2026-12-08
### Added
- Automatic **Browser Hardware AV1 Decoder Bridge** (`transcodeViaBrowserDecode`) for YouTube 4K `av01` videos that single-threaded FFmpeg.wasm (`@ffmpeg/core@0.12.6`) cannot decode natively.
- Seamless fallback from browser GPU `<video>` + `1920×932` `<canvas>` frame extraction straight into `libx264` Main@L4.2 encoding.

## [v1.4.0] — 2026-12-08
### Added
- **Anti-Choppy (30fps)** preset (`2.0 Mbps` avg, `2M` VBV buffer, `GOP 30`) and `24 fps` option to eliminate VPU stutter/slow-motion on complex scenes.
### Fixed
- Enabled `force-cfr=1:pic-struct=1` in `x264` so VUI `fixed_frame_rate_flag=1` and `pic_struct_present_flag=1` match OEM `boot.mp4`.
- Tightened VBV buffers on `Cluster Safe` (`3M` buffer) to cap keyframe spikes on the booting cluster.

## [v1.3.0] — 2026-12-07
### Added
- Quick duration buttons (`3s`, `8s`, `9s`, `13s`, `Full`) in the Clip Section selector.

## [v1.2.0] — 2026-12-07
### Added
- Live 4-tile **Output Estimate Bar** showing Final Video Length, Output Frames, Est. File Size, and Est. Encode Time (ETA) as you adjust crop, trim, speed, or bitrate.

## [v1.1.0] — 2026-12-07
### Added
- **Live Playback Speed Preview** in the cluster viewport for `1× Normal`, `3× Speed` (`1.5×–5×`), and `Fit → 3s` modes.

## [v1.0.0] — 2026-12-07
### Added
- Initial release of **Cluster Video Forge**: 100% client-side, zero-install `1920×932` H.264 `Main@L4.2` (`yuv420p`, 0 B-frames, no audio, `+faststart`) encoder powered by FFmpeg.wasm with zero-copy `WORKERFS` mounting.
- Pure-JS MP4 container and H.264 SPS/PPS/VUI/HRD bitstream inspector scoring 10 OEM compliance checks.
- Interactive `1920×932` Cluster Viewport Preview with Cluster Mask toggle and draggable **Full Frame Crop Window**.
- Clip Start/End trimmer with "Set to Preview" and "Loop Section", plus `serve.py`, `start-mac.command`, and `start-windows.bat` launchers.
