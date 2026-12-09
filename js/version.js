export const APP_VERSION = 'v1.7.0';
export const APP_RELEASE_DATE = '2026-12-08';

export const CHANGELOG = [
  {
    version: 'v1.7.0',
    date: '2026-12-08',
    title: 'Output Resolution Switch (1920×932 OEM & 1920×720 TOPOLOGICAL)',
    items: [
      'Added Output Resolution selector switching between 1920×932 (OEM cluster file spec, 2.06:1) and 1920×720 (TOPOLOGICAL docs spec, 2.67:1).',
      'Dynamically updates Cluster Viewport aspect ratio, Full Frame Crop Window, FFmpeg/AV1 encoder pipeline, and H.264 inspector validation.',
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
