export const APP_VERSION = 'v1.7.0';
export const APP_RELEASE_DATE = '2026-12-09';

export const CHANGELOG = [
  {
    version: 'v1.7.0',
    date: '2026-12-09',
    title: 'Streamlined OEM-Locked UI & Restored Proven Bitstream Timing',
    items: [
      'Removed preset cards (Cluster Safe / OEM Carbon Copy / Anti-Choppy) and Advanced bitstream overrides so end users cannot misconfigure cluster specs.',
      'Locked all encodes to the proven OEM-matched profile: 1920×932 · 60fps · H.264 Main@L4.2 · 2.8M avg / 6M max · 6M buf · GOP 60 · yuv420p · 0 B-frames · No Audio.',
      'Removed force-cfr=1 / pic-struct=1 flags introduced in v1.4.0 to restore the proven v1.0–v1.3 playback timing (7–9s cluster runs).',
      'Kept only creative framing & timing controls: Crop/Pan, Playback Speed (1× / 1.5×–5× / Fit → Xs), and Clip Section (Start/End & quick lengths).',
    ],
  },
  {
    version: 'v1.6.0',
    date: '2026-12-08',
    title: 'Version Tracking & In-App Changelog',
    items: [
      'Added visible version badge in the top bar for instant build verification (local & GitHub Pages).',
      'Added clickable Changelog modal showing full revision history.',
      'Added CHANGELOG.md and centralized release metadata in js/version.js.',
    ],
  },
  {
    version: 'v1.5.0',
    date: '2026-12-08',
    title: 'Hardware AV1 (av01) Decoder Bridge',
    items: [
      'Added automatic Browser Hardware AV1 Decoder Bridge for YouTube 4K AV1 inputs.',
      'Extracts frames via browser GPU <video> + 1920×932 <canvas> into libx264 Main@L4.2.',
    ],
  },
  {
    version: 'v1.4.0',
    date: '2026-12-08',
    title: 'Anti-Choppy 30fps/24fps & VUI Timing Fix',
    items: [
      'Added Anti-Choppy (30fps) preset (2.0 Mbps, 2M VBV) and 24 fps option.',
      'Enabled force-cfr=1:pic-struct=1 to match OEM fixed_frame_rate_flag=1 and pic_struct_present_flag=1.',
      'Tightened VBV buffer on Cluster Safe to reduce keyframe spikes during cluster boot.',
    ],
  },
  {
    version: 'v1.3.0',
    date: '2026-12-07',
    title: 'Quick Duration Presets',
    items: [
      'Added 3s / 8s / 9s / 13s / Full quick clip length buttons.',
    ],
  },
  {
    version: 'v1.2.0',
    date: '2026-12-07',
    title: 'Live Output Estimate Bar',
    items: [
      'Added live 4-tile estimate bar: Final Video Length, Output Frames, Est. File Size, and Est. Encode Time (ETA).',
    ],
  },
  {
    version: 'v1.1.0',
    date: '2026-12-07',
    title: 'Live Playback Speed Preview',
    items: [
      'Synced preview video playbackRate with 1× Normal, 1.5×–5× Speed, and Fit → 3s modes.',
    ],
  },
  {
    version: 'v1.0.0',
    date: '2026-12-07',
    title: 'Initial Release',
    items: [
      '100% client-side 1920×932 H.264 Main@L4.2 encoder with zero-copy WORKERFS mounting.',
      'Pure-JS MP4 & H.264 SPS/PPS/VUI/HRD bitstream inspector (10 OEM checks).',
      'Interactive Cluster Viewport Preview, Cluster Mask, draggable Full Frame Crop Window, and Clip Trimmer.',
    ],
  },
];
