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
    targetWidth = 1920,
    targetHeight = 932,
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

  // 2. Framing & target resolution scaling with TV/limited color range conversion + adjustable crop pan
  const w = Math.max(16, Math.round(Number(targetWidth) || 1920));
  const h = Math.max(16, Math.round(Number(targetHeight) || 932));
  const panY = Math.max(0, Math.min(1, Number(cropPanY ?? 0.5))).toFixed(3);
  if (fitMode === 'cover') {
    filters.push(`scale=${w}:${h}:force_original_aspect_ratio=increase:flags=bilinear:out_range=tv,crop=${w}:${h}:(iw-${w})/2:(ih-${h})*${panY}`);
  } else if (fitMode === 'contain') {
    filters.push(`scale=${w}:${h}:force_original_aspect_ratio=decrease:flags=bilinear:out_range=tv,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black`);
  } else {
    filters.push(`scale=${w}:${h}:flags=bilinear:out_range=tv`);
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

  args.push(...buildX264OutputArgs({ targetKbps, maxKbps, bufKbits, gop, x264Preset, outputName }));
  return args;
}

function buildX264OutputArgs({ targetKbps, maxKbps, bufKbits, gop, x264Preset, outputName }) {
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

  return [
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
    outputName,
  ];
}

function drawFramedVideoToCanvas(ctx, video, vw, vh, fitMode, cropPanY, dstW = 1920, dstH = 932) {
  const srcAR = vw / vh;
  const dstAR = dstW / dstH;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, dstW, dstH);

  if (fitMode === 'stretch') {
    ctx.drawImage(video, 0, 0, vw, vh, 0, 0, dstW, dstH);
  } else if (fitMode === 'contain') {
    if (srcAR > dstAR) {
      const dh = dstW / srcAR;
      ctx.drawImage(video, 0, 0, vw, vh, 0, (dstH - dh) / 2, dstW, dh);
    } else {
      const dw = dstH * srcAR;
      ctx.drawImage(video, 0, 0, vw, vh, (dstW - dw) / 2, 0, dw, dstH);
    }
  } else {
    // cover with cropPanY
    const panY = Math.max(0, Math.min(1, Number(cropPanY ?? 0.5)));
    if (srcAR < dstAR) {
      const sh = vw / dstAR;
      const sy = (vh - sh) * panY;
      ctx.drawImage(video, 0, sy, vw, sh, 0, 0, dstW, dstH);
    } else {
      const sw = vh * dstAR;
      const sx = (vw - sw) / 2;
      ctx.drawImage(video, sx, 0, sw, vh, 0, 0, dstW, dstH);
    }
  }
}

function seekVideoTo(video, targetSec) {
  return new Promise((resolve) => {
    const clamped = Math.max(0, Math.min(targetSec, Math.max(0, (video.duration || targetSec) - 0.005)));
    if (Math.abs(video.currentTime - clamped) < 0.0015 && video.readyState >= 2) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 1500);
    video.addEventListener('seeked', done, { once: true });
    video.currentTime = clamped;
  });
}

function canvasToJpegBytes(canvas, quality = 0.94) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) return reject(new Error('Failed to capture decoded frame from browser canvas'));
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, 'image/jpeg', quality);
  });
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

  async transcodeViaBrowserDecode(file, options, { onStatus, onLog, onDecodeFrame, isCancelled } = {}) {
    this.onLog = onLog || (() => {});
    this.onProgress = () => {};
    await this.ensureLoaded(onStatus || (() => {}));

    const {
      fitMode = 'cover',
      cropPanY = 0.5,
      durationMode = 'keep',
      sourceDuration = 3.0,
      clipStart = 0,
      clipEnd = 0,
      targetDuration = 3.0,
      speedMultiplier = 3.0,
      fps = 60,
      targetKbps = 2800,
      maxKbps = 5000,
      bufKbits = 3000,
      gop = 60,
      x264Preset = 'veryfast',
    } = options;

    this.onLog('[engine] Using browser hardware video decoder bridge (AV1 / unsupported WASM input codec)');

    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;

    await new Promise((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('Your browser cannot decode this video codec either. Try re-downloading as H.264/MP4.'));
    });

    const realDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : sourceDuration;
    const safeStart = Math.max(0, Number(clipStart) || 0);
    const effectiveEnd = (clipEnd > safeStart + 0.05 && clipEnd < realDur - 0.02) ? clipEnd : realDur;
    const clipDuration = Math.max(0.1, effectiveEnd - safeStart);

    let speedRatio = 1.0;
    let outDur = clipDuration;
    if (durationMode === 'speed-fit') {
      outDur = targetDuration;
      speedRatio = clipDuration / Math.max(0.1, targetDuration);
    } else if (durationMode === 'speed-mult') {
      speedRatio = Math.max(0.25, speedMultiplier);
      outDur = clipDuration / speedRatio;
    }

    const totalFrames = Math.max(1, Math.round(outDur * fps));
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const dstW = Math.max(16, Math.round(Number(options.targetWidth) || 1920));
    const dstH = Math.max(16, Math.round(Number(options.targetHeight) || 932));
    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d', { alpha: false });

    const dir = 'hwframes';
    const outFile = 'output.mp4';
    const writtenFiles = [];

    try {
      try { await this.ffmpeg.createDir(dir); } catch (_) {}
      try { await this.ffmpeg.deleteFile(outFile); } catch (_) {}

      let lastSrcTimestamp = -1;
      let lastJpeg = null;

      for (let i = 0; i < totalFrames; i++) {
        if (isCancelled && isCancelled()) {
          throw new Error('Cancelled');
        }
        const targetT = Math.min(realDur - 0.005, safeStart + (i / fps) * speedRatio);
        // Reuse captured JPEG when target timestamp is within ~3ms of previous capture (fast when upsampling 30fps -> 60fps!)
        if (!lastJpeg || Math.abs(targetT - lastSrcTimestamp) >= 0.003) {
          await seekVideoTo(video, targetT);
          drawFramedVideoToCanvas(ctx, video, vw, vh, fitMode, cropPanY, dstW, dstH);
          lastJpeg = await canvasToJpegBytes(canvas, 0.94);
          lastSrcTimestamp = targetT;
        }
        const fname = `${dir}/f_${String(i + 1).padStart(5, '0')}.jpg`;
        await this.ffmpeg.writeFile(fname, lastJpeg);
        writtenFiles.push(fname);
        if (onDecodeFrame) onDecodeFrame(i + 1, totalFrames);
      }

      const args = [
        '-framerate', String(fps),
        '-i', `${dir}/f_%05d.jpg`,
        '-an',
        '-vf', `scale=${dstW}:${dstH}:out_range=tv,setsar=1,format=yuv420p`,
        '-frames:v', String(totalFrames),
        ...buildX264OutputArgs({ targetKbps, maxKbps, bufKbits, gop, x264Preset, outputName: outFile }),
      ];

      this.onLog(`> ffmpeg ${args.join(' ')}`);
      const exitCode = await this.ffmpeg.exec(args);
      if (exitCode !== 0) {
        throw new Error(`FFmpeg exited with error code ${exitCode} during H.264 encode.`);
      }
      if (onStatus) onStatus('Reading encoded MP4 from encoder memory…', 99);
      const outData = await this.ffmpeg.readFile(outFile);
      return outData instanceof Uint8Array ? outData : new Uint8Array(outData);
    } finally {
      URL.revokeObjectURL(url);
      video.src = '';
      for (const f of writtenFiles) {
        try { await this.ffmpeg.deleteFile(f); } catch (_) {}
      }
      try { await this.ffmpeg.deleteDir(dir); } catch (_) {}
      try { await this.ffmpeg.deleteFile(outFile); } catch (_) {}
    }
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
