/**
 * Browser-side FFmpeg.wasm Cluster Video Encoder
 * Uses single-threaded @ffmpeg/core (zero COOP/COEP SharedArrayBuffer requirement)
 * and WORKERFS zero-copy mounting so large 4K files encode cleanly on any OS.
 */

const CDN_SOURCES = [
  {
    name: 'jsDelivr',
    ffmpegBase: 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm',
    coreBase: 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm',
  },
  {
    name: 'unpkg',
    ffmpegBase: 'https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/esm',
    coreBase: 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm',
  },
];

export const PRESETS = {
  'cluster-safe': {
    id: 'cluster-safe',
    name: 'Cluster Safe (Recommended)',
    tagline: 'OEM Main@L4.2 bitstream with tight VBV buffer (keeps keyframes ~25–35 KB) to prevent green corruption & stutter.',
    fps: 60,
    targetKbps: 2800,
    maxKbps: 5000,
    bufKbits: 3000,
    gop: 60,
    x264Preset: 'veryfast',
  },
  'oem-exact': {
    id: 'oem-exact',
    name: 'OEM Exact Carbon Copy',
    tagline: 'Matches original Honda boot.mp4 / shutdown.mp4 HRD ceiling (15 Mbps maxrate, 22,496 kb buffer) byte-for-byte.',
    fps: 60,
    targetKbps: 2800,
    maxKbps: 15000,
    bufKbits: 22496,
    gop: 60,
    x264Preset: 'fast',
  },
  'ultra-safe': {
    id: 'ultra-safe',
    name: 'Smooth / Anti-Choppy (30fps)',
    tagline: '30 fps + tight 2M buffer — halves cluster decode load for full-screen glowing/particle animations so playback stays real-time.',
    fps: 30,
    targetKbps: 2000,
    maxKbps: 3500,
    bufKbits: 2000,
    gop: 30,
    x264Preset: 'veryfast',
  },
};

async function fetchAsBlobURL(url, mimeType, onDownloadProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);

  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !onDownloadProgress) {
    const buf = await res.arrayBuffer();
    return URL.createObjectURL(new Blob([buf], { type: mimeType }));
  }

  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onDownloadProgress(loaded, total);
  }
  return URL.createObjectURL(new Blob(chunks, { type: mimeType }));
}

async function checkLocalVendor() {
  try {
    const res = await fetch('./vendor/ffmpeg-core.wasm', { method: 'HEAD' });
    return res.ok;
  } catch (_) {
    return false;
  }
}

export function buildFFmpegArgs(options) {
  const {
    inputName = 'input.mp4',
    outputName = 'output.mp4',
    fitMode = 'cover',         // 'cover' | 'contain' | 'stretch'
    cropPanY = 0.5,            // 0 = top, 0.5 = center, 1 = bottom
    durationMode = 'keep',     // 'keep' | 'speed-mult' | 'speed-fit'
    sourceDuration = 3.0,
    sourceFps = 0,
    clipStart = 0,
    clipEnd = 0,               // 0 or >= sourceDuration means end of video
    targetDuration = 3.0,
    speedMultiplier = 3.0,
    fps = 60,
    targetKbps = 2800,
    maxKbps = 6000,
    bufKbits = 6000,
    gop = 60,
    x264Preset = 'veryfast',
  } = options;

  const safeStart = Math.max(0, Number(clipStart) || 0);
  const effectiveEnd = (clipEnd > safeStart + 0.05 && clipEnd < sourceDuration - 0.02)
    ? clipEnd
    : sourceDuration;
  const clipDuration = Math.max(0.1, effectiveEnd - safeStart);
  const hasStartTrim = safeStart > 0.01;
  const hasEndTrim = effectiveEnd < sourceDuration - 0.03;

  const filters = [];
  let speedRatio = 1.0;

  // 1. Reset timestamps from STARTPTS + apply speed factor if needed
  if (durationMode === 'speed-fit' && clipDuration > 0.1 && Math.abs(clipDuration - targetDuration) > 0.02) {
    speedRatio = clipDuration / targetDuration;
    const factor = (targetDuration / clipDuration).toFixed(6);
    filters.push(`setpts=${factor}*(PTS-STARTPTS)`);
  } else if (durationMode === 'speed-mult' && speedMultiplier > 0 && Math.abs(speedMultiplier - 1.0) > 0.01) {
    speedRatio = speedMultiplier;
    const factor = (1 / speedMultiplier).toFixed(6);
    filters.push(`setpts=${factor}*(PTS-STARTPTS)`);
  } else if (hasStartTrim) {
    filters.push('setpts=PTS-STARTPTS');
  }

  // Optimization: only place fps= BEFORE scale= when effective frame rate exceeds target fps
  // (drops excess 4K frames prior to scaling, while never scaling duplicated frames).
  const estEffectiveFps = (sourceFps > 0 ? sourceFps : 30) * speedRatio;
  const dropBeforeScale = speedRatio > 1.05 && estEffectiveFps > fps;

  if (dropBeforeScale) {
    filters.push(`fps=${fps}`);
  }

  // 2. Framing & 1920x932 scaling with TV/limited color range conversion + adjustable crop pan
  const panY = Math.max(0, Math.min(1, Number(cropPanY ?? 0.5))).toFixed(3);
  if (fitMode === 'cover') {
    filters.push(`scale=1920:932:force_original_aspect_ratio=increase:flags=bilinear:out_range=tv,crop=1920:932:(iw-1920)/2:(ih-932)*${panY}`);
  } else if (fitMode === 'contain') {
    filters.push('scale=1920:932:force_original_aspect_ratio=decrease:flags=bilinear:out_range=tv,pad=1920:932:(ow-iw)/2:(oh-ih)/2:black');
  } else {
    filters.push('scale=1920:932:flags=bilinear:out_range=tv');
  }

  // 3. Exact CFR (when not already applied before scale), Square SAR, 8-bit YUV 4:2:0
  if (!dropBeforeScale) {
    filters.push(`fps=${fps}`);
  }
  filters.push('setsar=1');
  filters.push('format=yuv420p');

  const args = [];

  // Input-level fast seek & duration window (only decodes the chosen section!)
  if (hasStartTrim) {
    args.push('-ss', safeStart.toFixed(3));
  }
  if (hasEndTrim) {
    args.push('-t', clipDuration.toFixed(3));
  }

  args.push('-i', inputName);
  args.push('-an'); // Video-only MP4 (strict OEM requirement)
  args.push('-vf', filters.join(','));

  if (durationMode === 'speed-fit') {
    const exactFrames = Math.max(1, Math.round(targetDuration * fps));
    args.push('-frames:v', String(exactFrames));
  } else if (hasEndTrim || durationMode === 'speed-mult') {
    const outDur = durationMode === 'speed-mult'
      ? clipDuration / Math.max(0.25, speedMultiplier)
      : clipDuration;
    const exactFrames = Math.max(1, Math.round(outDur * fps));
    args.push('-frames:v', String(exactFrames));
  }

  const x264Params = [
    'nal-hrd=vbr',
    'force-cfr=1',
    'pic-struct=1',
    'aud=1',
    'repeat-headers=1',
    'weightp=0',
    'slices=1',
    'bframes=0',
    'ref=2',
    'rc-lookahead=10',
    'scenecut=0',
    `keyint=${gop}`,
    `min-keyint=${gop}`,
    'colorprim=undef',
    'transfer=undef',
    'colormatrix=undef',
  ].join(':');

  args.push(
    '-c:v', 'libx264',
    '-preset', x264Preset,
    '-profile:v', 'main',
    '-level:v', '4.2',
    '-pix_fmt', 'yuv420p',
    '-color_range', 'tv',
    '-b:v', `${targetKbps}k`,
    '-maxrate', `${maxKbps}k`,
    '-bufsize', `${bufKbits}k`,
    '-g', String(gop),
    '-keyint_min', String(gop),
    '-sc_threshold', '0',
    '-bf', '0',
    '-refs', '2',
    '-x264-params', x264Params,
    '-video_track_timescale', '60000',
    '-brand', 'mp42',
    '-movflags', '+faststart',
    '-y',
    outputName
  );

  return args;
}

export function formatCLICommand(options) {
  const args = buildFFmpegArgs({
    ...options,
    inputName: options.inputName || 'input.mp4',
    outputName: options.outputName || 'boot.mp4',
  });
  const escaped = args.map(a => (/[\s:*=,]/.test(a) ? `"${a}"` : a));
  return `ffmpeg ${escaped.join(' ')}`;
}

export class ClusterEncoderEngine {
  constructor() {
    this.ffmpeg = null;
    this.loaded = false;
    this.loadingPromise = null;
    this.sourceLabel = '';
    this.onLog = () => {};
    this.onProgress = () => {};
  }

  cancel() {
    if (this.ffmpeg) {
      try { this.ffmpeg.terminate(); } catch (_) {}
    }
    this.ffmpeg = null;
    this.loaded = false;
    this.loadingPromise = null;
  }

  async ensureLoaded(onStatus = () => {}) {
    if (this.loaded && this.ffmpeg) {
      onStatus(`Engine ready (${this.sourceLabel})`, 100);
      return;
    }
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = this._load(onStatus);
    try {
      await this.loadingPromise;
    } catch (err) {
      this.loadingPromise = null;
      throw err;
    }
  }

  async _load(onStatus) {
    const hasLocal = await checkLocalVendor();
    const candidates = hasLocal
      ? [{ name: 'Local Vendor', ffmpegBase: './vendor/ffmpeg', coreBase: './vendor', isLocal: true }, ...CDN_SOURCES]
      : CDN_SOURCES;

    let lastError = null;
    for (const src of candidates) {
      try {
        onStatus(`Loading FFmpeg engine from ${src.name}…`, 5);
        const mod = await import(`${src.ffmpegBase}/index.js`);
        const FFmpegClass = mod.FFmpeg;

        let classWorkerURL;
        if (src.isLocal) {
          classWorkerURL = new URL('./vendor/ffmpeg/worker.js', window.location.href).href;
        } else {
          const workerCode = `import "${src.ffmpegBase}/worker.js";`;
          classWorkerURL = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
        }

        onStatus(`Fetching FFmpeg core JS (${src.name})…`, 15);
        const coreURL = await fetchAsBlobURL(`${src.coreBase}/ffmpeg-core.js`, 'text/javascript');

        onStatus(`Downloading FFmpeg libx264 WASM (~31 MB, cached after first load)…`, 20);
        const wasmURL = await fetchAsBlobURL(`${src.coreBase}/ffmpeg-core.wasm`, 'application/wasm', (loaded, total) => {
          const pct = total > 0 ? Math.min(92, 20 + Math.round((loaded / total) * 72)) : 55;
          const mb = (loaded / 1048576).toFixed(1);
          const totMb = total > 0 ? ` / ${(total / 1048576).toFixed(1)} MB` : ' MB';
          onStatus(`Downloading FFmpeg libx264 WASM (${mb}${totMb})…`, pct);
        });

        onStatus('Initializing libx264 encoder…', 95);
        const ffmpeg = new FFmpegClass();
        ffmpeg.on('log', ({ message }) => {
          this.onLog(message);
        });
        ffmpeg.on('progress', ({ progress, time }) => {
          this.onProgress(progress, time);
        });

        await ffmpeg.load({ classWorkerURL, coreURL, wasmURL });
        this.ffmpeg = ffmpeg;
        this.loaded = true;
        this.sourceLabel = src.name;
        onStatus(`Engine ready (${src.name})`, 100);
        return;
      } catch (err) {
        lastError = err;
        console.warn(`[ClusterEncoderEngine] Failed loading from ${src.name}:`, err);
      }
    }

    throw new Error(`Could not initialize FFmpeg.wasm engine: ${lastError?.message || lastError}`);
  }

  async transcode(fileOrBuffer, originalFileName, options, { onStatus, onLog, onProgress } = {}) {
    this.onLog = onLog || (() => {});
    this.onProgress = onProgress || (() => {});

    await this.ensureLoaded(onStatus || (() => {}));

    const extMatch = (originalFileName || '').match(/\.([a-zA-Z0-9]+)$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'mp4';
    const outFile = 'output.mp4';
    let inFile = `input.${ext}`;
    let mountedDir = null;

    // Clean any leftover output
    try { await this.ffmpeg.deleteFile(outFile); } catch (_) {}

    // Prefer WORKERFS zero-copy mount for File objects (avoids copying 100MB+ 4K files into WASM RAM!)
    if (fileOrBuffer instanceof File && typeof this.ffmpeg.mount === 'function') {
      try {
        try { await this.ffmpeg.unmount('/in'); } catch (_) {}
        try { await this.ffmpeg.createDir('/in'); } catch (_) {}
        await this.ffmpeg.mount('WORKERFS', { files: [fileOrBuffer] }, '/in');
        mountedDir = '/in';
        inFile = `/in/${fileOrBuffer.name}`;
        this.onLog(`[engine] Mounted "${fileOrBuffer.name}" via zero-copy WORKERFS`);
      } catch (mountErr) {
        mountedDir = null;
        this.onLog(`[engine] WORKERFS unavailable (${mountErr.message}), falling back to MEMFS writeFile`);
      }
    }

    if (!mountedDir) {
      try { await this.ffmpeg.deleteFile(inFile); } catch (_) {}
      const inputBytes = fileOrBuffer instanceof File
        ? new Uint8Array(await fileOrBuffer.arrayBuffer())
        : (fileOrBuffer instanceof Uint8Array ? fileOrBuffer : new Uint8Array(fileOrBuffer));
      await this.ffmpeg.writeFile(inFile, inputBytes);
    }

    const args = buildFFmpegArgs({
      ...options,
      inputName: inFile,
      outputName: outFile,
    });

    this.onLog(`> ffmpeg ${args.join(' ')}`);
    try {
      const exitCode = await this.ffmpeg.exec(args);
      if (exitCode !== 0) {
        throw new Error(`FFmpeg exited with error code ${exitCode}. Check the encoder log for details.`);
      }
      if (onStatus) onStatus('Reading encoded MP4 from encoder memory…', 99);
      const outData = await this.ffmpeg.readFile(outFile);
      return outData instanceof Uint8Array ? outData : new Uint8Array(outData);
    } finally {
      if (mountedDir) {
        try { await this.ffmpeg.unmount(mountedDir); } catch (_) {}
      } else {
        try { await this.ffmpeg.deleteFile(inFile); } catch (_) {}
      }
      try { await this.ffmpeg.deleteFile(outFile); } catch (_) {}
    }
  }
}
