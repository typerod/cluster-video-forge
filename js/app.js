import { inspectMP4 } from './mp4-inspector.js';
import { ClusterEncoderEngine, PRESETS, formatCLICommand } from './ffmpeg-engine.js';
import { APP_VERSION, APP_RELEASE_DATE, CHANGELOG } from './version.js';

const encoder = new ClusterEncoderEngine();

const state = {
  inputFile: null,
  inputUrl: null,
  inputDuration: 3.0,
  inputFps: 0,
  inputWidth: 0,
  inputHeight: 0,
  inputAudit: null,

  outputBytes: null,
  outputUrl: null,
  outputAudit: null,

  previewSource: 'input', // 'input' | 'output'
  auditView: 'input',     // 'input' | 'output'

  slot: 'boot.mp4',
  presetId: 'cluster-safe',
  targetWidth: 1920,
  targetHeight: 932,
  fitMode: 'cover',
  cropPanY: 0.5,          // 0 = top, 0.5 = center, 1 = bottom
  durationMode: 'keep',   // 'keep' | 'speed-mult' | 'speed-fit'
  clipStart: 0,
  clipEnd: 3.0,
  targetDuration: 3.0,
  speedMultiplier: 3.0,
  fps: 60,
  targetKbps: 2800,
  maxKbps: 6000,
  bufKbits: 6000,
  gop: 60,
  x264Preset: 'veryfast',

  isEncoding: false,
  cancelRequested: false,
  logs: [],
};

// DOM Elements
const $ = (id) => document.getElementById(id);
const dropzone = $('dropzone');
const fileInput = $('fileInput');
const dropzoneEmpty = $('dropzoneEmpty');
const dropzoneLoaded = $('dropzoneLoaded');
const loadedFileName = $('loadedFileName');
const loadedFileSub = $('loadedFileSub');
const changeFileBtn = $('changeFileBtn');

const previewVideo = $('previewVideo');
const clusterViewport = $('clusterViewport');
const viewportResPill = $('viewportResPill');
const viewportPlaceholder = $('viewportPlaceholder');
const previewStage = $('previewStage');
const cropGuideToggle = $('cropGuideToggle');
const cropGuidePanel = $('cropGuidePanel');
const cropGuideWrap = $('cropGuideWrap');
const cropGuideCanvas = $('cropGuideCanvas');
const cropGuidePct = $('cropGuidePct');
const cropGuideHint = $('cropGuideHint');
const hoodMaskToggle = $('hoodMaskToggle');
const hoodMask = $('hoodMask');
const previewSourceTabs = $('previewSourceTabs');
const hudRes = $('hudRes');
const hudMode = $('hudMode');
const hudDur = $('hudDur');

const slotTabs = $('slotTabs');
const customNameInput = $('customNameInput');
const presetGrid = $('presetGrid');
const resolutionTabs = $('resolutionTabs');
const framingFieldLabel = $('framingFieldLabel');
const fitModeTabs = $('fitModeTabs');
const cropPanRow = $('cropPanRow');
const cropPanSlider = $('cropPanSlider');
const cropPanVal = $('cropPanVal');

const durationModeTabs = $('durationModeTabs');
const speedMultBar = $('speedMultBar');
const speedMultPills = $('speedMultPills');

const clipRangeSummary = $('clipRangeSummary');
const clipQuickBtns = $('clipQuickBtns');
const rangeBarFill = $('rangeBarFill');
const clipStartSlider = $('clipStartSlider');
const clipEndSlider = $('clipEndSlider');
const clipStartVal = $('clipStartVal');
const clipEndVal = $('clipEndVal');
const setInNowBtn = $('setInNowBtn');
const setOutNowBtn = $('setOutNowBtn');
const playSectionBtn = $('playSectionBtn');
const loopSectionToggle = $('loopSectionToggle');
const previewSpeedToggle = $('previewSpeedToggle');
const clipSweetSpotNote = $('clipSweetSpotNote');

const advFps = $('advFps');
const advTargetKbps = $('advTargetKbps');
const advMaxKbps = $('advMaxKbps');
const advBufKbits = $('advBufKbits');
const advGop = $('advGop');
const advTargetDur = $('advTargetDur');
const advSpeed = $('advSpeed');
const cliPreview = $('cliPreview');
const copyCliBtn = $('copyCliBtn');

const encodeBtn = $('encodeBtn');
const encodeBtnLabel = $('encodeBtnLabel');
const cancelBtn = $('cancelBtn');
const downloadBtn = $('downloadBtn');
const downloadBtnLabel = $('downloadBtnLabel');
const estLenTile = $('estLenTile');
const estOutLen = $('estOutLen');
const estOutLenSub = $('estOutLenSub');
const estOutFrames = $('estOutFrames');
const estOutFps = $('estOutFps');
const estOutSize = $('estOutSize');
const estOutBr = $('estOutBr');
const estEtaTile = $('estEtaTile');
const estEncodeEta = $('estEncodeEta');
const estEncodeSub = $('estEncodeSub');
const progressWrap = $('progressWrap');
const progressStatus = $('progressStatus');
const progressPct = $('progressPct');
const progressFill = $('progressFill');

const engineBadge = $('engineBadge');
const engineBadgeText = $('engineBadgeText');

const auditViewTabs = $('auditViewTabs');
const outputAuditTab = $('outputAuditTab');
const inspectorEmpty = $('inspectorEmpty');
const inspectorContent = $('inspectorContent');
const verdictBanner = $('verdictBanner');
const verdictTitle = $('verdictTitle');
const verdictSub = $('verdictSub');
const verdictScore = $('verdictScore');
const quickStats = $('quickStats');
const checksList = $('checksList');

const logDetails = $('logDetails');
const logLineCount = $('logLineCount');
const consoleLog = $('consoleLog');

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

function formatTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  if (s >= 60) {
    const m = Math.floor(s / 60);
    const rem = (s - m * 60).toFixed(2).padStart(5, '0');
    return `${m}:${rem}`;
  }
  return `${s.toFixed(2)}s`;
}

function getOutputFilename() {
  if (state.slot === 'custom') {
    let v = (customNameInput.value || 'cluster_video.mp4').trim();
    if (!v.toLowerCase().endsWith('.mp4')) v += '.mp4';
    return v;
  }
  return state.slot;
}

function getSelectedSectionDuration() {
  return Math.max(0.1, state.clipEnd - state.clipStart);
}

function formatDurationShort(sec) {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r > 0 ? `${m}m ${r}s` : `${m}m`;
}

function estimateEncodeSeconds() {
  const sectionDur = getSelectedSectionDuration();
  const effDur = getEffectiveOutputDuration();
  const outFrames = Math.max(1, Math.round(effDur * state.fps));
  const srcFps = state.inputFps > 0 ? state.inputFps : 30;
  const srcFrames = Math.max(1, Math.round(sectionDur * srcFps));

  // Source pixel load (4K ~ 6-8 MP takes ~3-4x longer to decode in single-threaded WASM than 1080p ~ 2 MP)
  const srcMp = (state.inputWidth > 0 && state.inputHeight > 0)
    ? (state.inputWidth * state.inputHeight) / 1e6
    : 2.0;
  const decodeFps = srcMp > 5.0 ? 32 : (srcMp > 2.5 ? 65 : 140);
  const decodeSec = srcFrames / decodeFps;

  // x264 single-threaded WASM encode speed by preset
  const encodeFpsMap = { veryfast: 38, fast: 22, medium: 12 };
  const encFps = encodeFpsMap[state.x264Preset] || 30;
  const encodeSec = outFrames / encFps;

  // Add slight overhead for scaling + faststart moov rewrite
  const rawTotal = decodeSec + encodeSec + 0.8;
  const low = Math.max(2, Math.round(rawTotal * 0.78));
  const high = Math.max(low + 2, Math.round(rawTotal * 1.32));
  return { low, high, mid: rawTotal, is4K: srcMp > 5.0 };
}

function getEffectiveOutputDuration() {
  const secDur = getSelectedSectionDuration();
  if (state.durationMode === 'speed-fit') return state.targetDuration;
  if (state.durationMode === 'speed-mult') return secDur / Math.max(0.25, state.speedMultiplier);
  return secDur;
}

function getDesiredSpeedRatio() {
  if (state.durationMode === 'speed-mult') return Math.max(0.25, state.speedMultiplier);
  if (state.durationMode === 'speed-fit') {
    return getSelectedSectionDuration() / Math.max(0.1, state.targetDuration);
  }
  return 1.0;
}

function applyPreviewPlaybackRate() {
  if (!state.inputFile) return;
  let rate = 1.0;
  if (state.previewSource === 'input' && previewSpeedToggle.checked) {
    // Browsers reliably support playbackRate in [0.25, 16]
    rate = Math.max(0.25, Math.min(16, getDesiredSpeedRatio()));
  }
  try {
    previewVideo.defaultPlaybackRate = rate;
    previewVideo.playbackRate = rate;
  } catch (_) {}
}

function getCurrentEncodeOptions() {
  return {
    inputName: state.inputFile?.name || 'input.mp4',
    outputName: getOutputFilename(),
    targetWidth: state.targetWidth,
    targetHeight: state.targetHeight,
    fitMode: state.fitMode,
    cropPanY: state.cropPanY,
    durationMode: state.durationMode,
    sourceDuration: state.inputDuration,
    sourceFps: state.inputFps,
    clipStart: state.clipStart,
    clipEnd: state.clipEnd,
    targetDuration: state.targetDuration,
    speedMultiplier: state.speedMultiplier,
    fps: state.fps,
    targetKbps: state.targetKbps,
    maxKbps: state.maxKbps,
    bufKbits: state.bufKbits,
    gop: state.gop,
    x264Preset: state.x264Preset,
  };
}

function setEngineBadge(mode, text) {
  engineBadge.className = `engine-badge ${mode}`;
  engineBadgeText.textContent = text;
}

function appendLog(line) {
  if (!line) return;
  state.logs.push(line);
  if (state.logs.length > 400) state.logs.shift();
  logLineCount.textContent = `${state.logs.length} lines`;
  consoleLog.textContent = state.logs.join('\n');
  consoleLog.scrollTop = consoleLog.scrollHeight;
}

function clearLogs() {
  state.logs = [];
  logLineCount.textContent = '0 lines';
  consoleLog.textContent = '';
}

function setDurationMode(mode) {
  state.durationMode = mode;
  durationModeTabs.querySelectorAll('.seg-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.dur === mode);
  });
  syncUI();
}

function syncUI() {
  // Clamp clip range within inputDuration
  const dur = Math.max(0.1, state.inputDuration);
  state.clipStart = Math.max(0, Math.min(state.clipStart, Math.max(0, dur - 0.1)));
  state.clipEnd = Math.max(state.clipStart + 0.1, Math.min(state.clipEnd, dur));

  const outName = getOutputFilename();
  encodeBtnLabel.textContent = state.isEncoding
    ? `Encoding ${outName}…`
    : `Encode for Cluster (${outName})`;
  downloadBtnLabel.textContent = state.outputBytes
    ? `Download ${outName} (${formatBytes(state.outputBytes.byteLength)})`
    : `Download ${outName}`;

  encodeBtn.disabled = !state.inputFile || state.isEncoding;
  cancelBtn.classList.toggle('hidden', !state.isEncoding);

  // Framing preview class & live vertical crop pan
  previewVideo.classList.remove('fit-cover', 'fit-contain', 'fit-stretch');
  if (state.previewSource === 'output') {
    previewVideo.classList.add('fit-stretch');
    previewVideo.style.objectPosition = '50% 50%';
  } else {
    previewVideo.classList.add(`fit-${state.fitMode}`);
    previewVideo.style.objectPosition = `50% ${Math.round(state.cropPanY * 100)}%`;
  }

  cropPanRow.classList.toggle('hidden', state.fitMode !== 'cover');
  const panPct = Math.round(state.cropPanY * 100);
  const panDesc = panPct === 0 ? 'Top (0%)' : panPct === 50 ? 'Center (50%)' : panPct === 100 ? 'Bottom (100%)' : `${panPct}%`;
  cropPanVal.textContent = panDesc;
  cropGuidePct.textContent = `${panPct}%`;

  const showGuide = !!(state.inputFile && state.fitMode === 'cover' && state.previewSource === 'input' && cropGuideToggle.checked);
  cropGuidePanel.classList.toggle('hidden', !showGuide);
  previewStage.classList.toggle('with-guide', showGuide);
  if (showGuide) renderCropGuideFrame();

  // Speed multiplier bar & dynamic button text
  const multBtn = durationModeTabs.querySelector('[data-dur="speed-mult"]');
  if (multBtn) multBtn.textContent = `${state.speedMultiplier}× Speed`;
  speedMultBar.classList.toggle('hidden', state.durationMode !== 'speed-mult');

  // Resolution & viewport aspect ratio
  const resTag = `${state.targetWidth}×${state.targetHeight}`;
  const arVal = (state.targetWidth / state.targetHeight).toFixed(2);
  if (clusterViewport) clusterViewport.style.aspectRatio = `${state.targetWidth} / ${state.targetHeight}`;
  if (viewportResPill) viewportResPill.textContent = `${state.targetWidth} × ${state.targetHeight} (${arVal}:1)`;
  if (framingFieldLabel) framingFieldLabel.textContent = `${resTag} Framing`;

  // HUD
  const fitLabels = { cover: 'CROP TO FILL', contain: 'FIT + BLACK BARS', stretch: 'STRETCH' };
  const rawSpeed = getDesiredSpeedRatio();
  const speedHudTag = (state.previewSource === 'input' && previewSpeedToggle.checked && Math.abs(rawSpeed - 1) > 0.02)
    ? ` · ${rawSpeed > 16 ? '16× MAX' : `${rawSpeed.toFixed(rawSpeed % 1 === 0 ? 0 : 1)}×`} PREVIEW`
    : '';
  hudRes.textContent = state.previewSource === 'output' ? `OUTPUT · ${resTag}` : `${resTag} PREVIEW`;
  hudMode.textContent = state.previewSource === 'output' ? 'CLUSTER READY' : `${fitLabels[state.fitMode]}${speedHudTag}`;
  applyPreviewPlaybackRate();

  const sectionDur = getSelectedSectionDuration();
  const effDur = getEffectiveOutputDuration();
  const effFrames = Math.max(1, Math.round(effDur * state.fps));
  hudDur.textContent = `${effDur.toFixed(2)}s · ${effFrames}f @ ${state.fps}fps`;

  // Clip section range sliders & visual highlight bar
  clipStartSlider.max = dur.toFixed(2);
  clipEndSlider.max = dur.toFixed(2);
  clipStartSlider.value = state.clipStart.toFixed(2);
  clipEndSlider.value = state.clipEnd.toFixed(2);
  clipStartVal.textContent = formatTime(state.clipStart);
  clipEndVal.textContent = formatTime(state.clipEnd);

  const leftPct = (state.clipStart / dur) * 100;
  const widthPct = Math.max(0.5, ((state.clipEnd - state.clipStart) / dur) * 100);
  rangeBarFill.style.left = `${leftPct.toFixed(2)}%`;
  rangeBarFill.style.width = `${widthPct.toFixed(2)}%`;

  const speedTag = state.durationMode === 'speed-mult'
    ? ` @ ${state.speedMultiplier}×`
    : (state.durationMode === 'speed-fit' ? ` → Fit ${state.targetDuration.toFixed(1)}s` : '');
  clipRangeSummary.textContent = `${formatTime(state.clipStart)} → ${formatTime(state.clipEnd)} (${sectionDur.toFixed(2)}s src${speedTag} → ${effDur.toFixed(2)}s / ${effFrames}f)`;

  // Sweet-spot guidance note (3s OEM · 8–9s typical cutoff · 13s GTA6 max benchmark)
  if (effDur <= 9.2) {
    clipSweetSpotNote.className = 'clip-note ok';
    clipSweetSpotNote.textContent = effDur <= 3.1
      ? 'OEM 3s length — ultra-fast encode.'
      : `Safe under ~9s cluster boot cutoff (${effFrames.toLocaleString()}f).`;
  } else if (effDur <= 13.5) {
    clipSweetSpotNote.className = 'clip-note ok';
    clipSweetSpotNote.textContent = `In 13s extended sweet spot (${effFrames.toLocaleString()}f — test at 30fps if cluster cuts off at ~9s).`;
  } else {
    clipSweetSpotNote.className = 'clip-note warn';
    clipSweetSpotNote.textContent = `Over 13s (${effDur.toFixed(1)}s / ${effFrames.toLocaleString()}f) — most clusters cut off at ~8–13s; trim to 9s–13s or use 3× Speed.`;
  }

  // Live Output Estimate Strip (Length, Frames, Est. Size, Est. Encode Time)
  estOutLen.textContent = `${effDur.toFixed(2)}s`;
  const speedRatioNow = getDesiredSpeedRatio();
  if (state.durationMode === 'keep') {
    estOutLenSub.textContent = `${sectionDur.toFixed(1)}s clip @ 1×`;
  } else if (state.durationMode === 'speed-mult') {
    estOutLenSub.textContent = `${sectionDur.toFixed(1)}s clip @ ${state.speedMultiplier}×`;
  } else {
    estOutLenSub.textContent = `${sectionDur.toFixed(1)}s fit @ ${speedRatioNow.toFixed(1)}×`;
  }
  estLenTile.className = `est-tile ${effDur <= 13.5 ? 'ok' : 'warn'}`;

  estOutFrames.textContent = `${effFrames.toLocaleString()}f`;
  estOutFps.textContent = `${state.fps} fps CFR · GOP ${state.gop}`;

  const estBytes = (effDur * state.targetKbps * 1000) / 8;
  estOutSize.textContent = `~${formatBytes(estBytes)}`;
  estOutBr.textContent = `${(state.targetKbps / 1000).toFixed(1)}M avg · ${(state.maxKbps / 1000).toFixed(0)}M max`;

  const eta = estimateEncodeSeconds();
  estEncodeEta.textContent = `~${formatDurationShort(eta.low)}–${formatDurationShort(eta.high)}`;
  estEncodeSub.textContent = `${eta.is4K ? '4K src · ' : ''}${state.x264Preset} preset`;
  estEtaTile.className = `est-tile ${eta.mid > 60 ? 'warn' : ''}`;

  cliPreview.textContent = formatCLICommand(getCurrentEncodeOptions());
}

function applyPreset(presetId) {
  const p = PRESETS[presetId];
  if (!p) return;
  state.presetId = presetId;
  state.fps = p.fps;
  state.targetKbps = p.targetKbps;
  state.maxKbps = p.maxKbps;
  state.bufKbits = p.bufKbits;
  state.gop = p.gop;
  state.x264Preset = p.x264Preset;

  advFps.value = String(p.fps);
  advTargetKbps.value = String(p.targetKbps);
  advMaxKbps.value = String(p.maxKbps);
  advBufKbits.value = String(p.bufKbits);
  advGop.value = String(p.gop);
  advSpeed.value = p.x264Preset;

  presetGrid.querySelectorAll('.preset-card').forEach(card => {
    card.classList.toggle('active', card.dataset.preset === presetId);
  });
  syncUI();
}

function renderAudit(report, isOutput = false) {
  if (!report) {
    inspectorEmpty.classList.remove('hidden');
    inspectorContent.classList.add('hidden');
    return;
  }
  inspectorEmpty.classList.add('hidden');
  inspectorContent.classList.remove('hidden');

  const passCount = report.checks.filter(c => c.status === 'pass').length;
  const failCount = report.checks.filter(c => c.status === 'fail').length;
  const warnCount = report.checks.filter(c => c.status === 'warn').length;
  const total = report.checks.length;

  verdictBanner.className = `verdict-banner ${report.overallStatus}`;
  verdictScore.textContent = `${passCount}/${total}`;

  if (report.overallStatus === 'pass') {
    verdictTitle.textContent = isOutput
      ? 'VERIFIED CLUSTER READY — CARBON-COPY SPEC MATCH'
      : 'INPUT ALREADY MATCHES OEM CLUSTER SPEC';
    verdictSub.textContent = 'All H.264 bitstream, VPU buffer, GOP, resolution, and MP4 container checks passed.';
  } else if (report.overallStatus === 'warn') {
    verdictTitle.textContent = `COMPATIBLE WITH ${warnCount} WARNING${warnCount > 1 ? 'S' : ''}`;
    verdictSub.textContent = 'No critical VPU blockers detected — safe for cluster playback.';
  } else {
    verdictTitle.textContent = `INCOMPATIBLE — ${failCount} CRITICAL MISMATCH${failCount > 1 ? 'ES' : ''}`;
    verdictSub.textContent = 'Red items below explain why the cluster decoder glitches or shows neon-green macroblocks. Click Encode to fix.';
  }

  const v = report.video;
  const resText = v ? `${v.sps?.displayWidth ?? v.width ?? '?'}×${v.sps?.displayHeight ?? v.height ?? '?'}` : '—';
  const brText = v?.avgBitrateKbps ? `${Math.round(v.avgBitrateKbps)} kbps` : '—';
  const peakText = v?.maxFrameBytes ? `${(v.maxFrameBytes / 1024).toFixed(1)} KB` : '—';
  const sizeText = formatBytes(report.fileSize);

  quickStats.innerHTML = `
    <div class="stat-tile"><div class="stat-k">File Size</div><div class="stat-v">${sizeText}</div></div>
    <div class="stat-tile"><div class="stat-k">Resolution</div><div class="stat-v">${resText}</div></div>
    <div class="stat-tile"><div class="stat-k">Avg Bitrate</div><div class="stat-v">${brText}</div></div>
    <div class="stat-tile"><div class="stat-k">Max Frame</div><div class="stat-v">${peakText}</div></div>
  `;

  checksList.innerHTML = report.checks.map(c => {
    const badgeCls = c.status === 'pass' ? 'badge-pass' : (c.status === 'warn' ? 'badge-warn' : 'badge-fail');
    const badgeTxt = c.status === 'pass' ? 'PASS' : (c.status === 'warn' ? 'WARN' : 'FAIL');
    return `
      <div class="check-row ${c.status}">
        <div class="check-top">
          <span class="check-label">${escapeHtml(c.label)}</span>
          <span class="badge ${badgeCls}">${badgeTxt}</span>
        </div>
        <div class="check-values">
          <span>${escapeHtml(c.actual)}</span>
          <span class="check-expected">· OEM: ${escapeHtml(c.expected)}</span>
        </div>
        <div class="check-detail">${escapeHtml(c.detail)}</div>
      </div>
    `;
  }).join('');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function setPreviewSource(source) {
  state.previewSource = source;
  previewSourceTabs.querySelectorAll('.seg-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.preview === source);
  });
  const url = source === 'output' ? state.outputUrl : state.inputUrl;
  if (url) {
    previewVideo.src = url;
    previewVideo.classList.remove('hidden');
    viewportPlaceholder.classList.add('hidden');
    previewVideo.play().catch(() => {});
  }
  syncUI();
}

function setAuditView(view) {
  state.auditView = view;
  auditViewTabs.querySelectorAll('.seg-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.audit === view);
  });
  if (view === 'output' && state.outputAudit) {
    renderAudit(state.outputAudit, true);
  } else {
    renderAudit(state.inputAudit, false);
  }
}

async function handleFileSelect(file) {
  if (!file) return;

  if (state.inputUrl) URL.revokeObjectURL(state.inputUrl);
  if (state.outputUrl) URL.revokeObjectURL(state.outputUrl);

  state.inputFile = file;
  state.outputBytes = null;
  state.outputUrl = null;
  state.outputAudit = null;

  downloadBtn.classList.add('hidden');
  previewSourceTabs.classList.add('hidden');
  outputAuditTab.disabled = true;

  state.inputUrl = URL.createObjectURL(file);

  // Instant MP4/H.264 bitstream audit
  const buffer = await file.arrayBuffer();
  const audit = inspectMP4(new Uint8Array(buffer), file.name, {
    expectedWidth: state.targetWidth,
    expectedHeight: state.targetHeight,
  });
  state.inputAudit = audit;
  state.inputFps = audit.video?.fps || 0;
  if (audit.video?.durationSec || audit.movieDurationSec) {
    state.inputDuration = audit.video?.durationSec || audit.movieDurationSec;
  }
  state.clipStart = 0;
  state.clipEnd = state.inputDuration > 13 ? 13.0 : state.inputDuration;
  setAuditView('input');

  dropzone.classList.add('loaded');
  dropzoneEmpty.classList.add('hidden');
  dropzoneLoaded.classList.remove('hidden');
  loadedFileName.textContent = file.name;
  loadedFileSub.textContent = `${formatBytes(file.size)} · Inspecting media metadata…`;

  previewVideo.onloadedmetadata = () => {
    if (state.previewSource !== 'input') return;
    state.inputDuration = Number.isFinite(previewVideo.duration) && previewVideo.duration > 0
      ? previewVideo.duration
      : (audit.video?.durationSec || audit.movieDurationSec || 3.0);
    state.inputWidth = previewVideo.videoWidth || audit.video?.width || 0;
    state.inputHeight = previewVideo.videoHeight || audit.video?.height || 0;
    loadedFileSub.textContent = `${formatBytes(file.size)} · ${state.inputWidth}×${state.inputHeight} · ${state.inputDuration.toFixed(2)}s`;

    state.clipStart = 0;
    // Smart default: if > 13s, default selection to the 13s GTA6 sweet spot (user can click 8s/9s/Full anytime!)
    state.clipEnd = state.inputDuration > 13 ? 13.0 : state.inputDuration;
    syncUI();
  };

  previewVideo.onerror = () => {
    if (state.previewSource !== 'input') return;
    state.inputDuration = audit.video?.durationSec || audit.movieDurationSec || 3.0;
    state.clipStart = 0;
    state.clipEnd = state.inputDuration > 13 ? 13.0 : state.inputDuration;
    loadedFileSub.textContent = `${formatBytes(file.size)} · Preview unavailable in browser, ready for FFmpeg transcode`;
    syncUI();
  };

  setPreviewSource('input');
  syncUI();
}

// Loop selected section during input preview when Loop Selected Section is enabled
previewVideo.addEventListener('timeupdate', () => {
  if (state.previewSource !== 'input' || !loopSectionToggle.checked || !state.inputFile) return;
  if (state.clipEnd < state.inputDuration - 0.05 && previewVideo.currentTime >= state.clipEnd) {
    previewVideo.currentTime = state.clipStart;
  }
});

// LIVE FULL-FRAME CROP BOX GUIDE CANVAS
function getTargetAR() {
  return state.targetWidth / state.targetHeight;
}
let cropGuideRaf = null;
let cropDragState = null;

function renderCropGuideFrame() {
  if (cropGuidePanel.classList.contains('hidden')) return;
  const vw = previewVideo.videoWidth || state.inputWidth;
  const vh = previewVideo.videoHeight || state.inputHeight;
  if (!vw || !vh || previewVideo.readyState < 2) return;

  // Size canvas cleanly to match source aspect ratio
  const maxW = 320;
  const maxH = 220;
  const scale = Math.min(maxW / vw, maxH / vh);
  const cw = Math.max(80, Math.round(vw * scale));
  const ch = Math.max(60, Math.round(vh * scale));
  if (cropGuideCanvas.width !== cw || cropGuideCanvas.height !== ch) {
    cropGuideCanvas.width = cw;
    cropGuideCanvas.height = ch;
  }

  const ctx = cropGuideCanvas.getContext('2d');
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(previewVideo, 0, 0, cw, ch);

  const targetAR = getTargetAR();
  const srcAR = vw / vh;
  let boxX = 0, boxY = 0, boxW = cw, boxH = ch;

  if (srcAR < targetAR - 0.015) {
    // Source is taller than target (e.g. 4:3 or 16:9) -> vertical crop window!
    boxW = cw;
    boxH = Math.round(cw / targetAR);
    const maxOffset = Math.max(0, ch - boxH);
    boxY = Math.round(maxOffset * state.cropPanY);
    const scaledFullH = Math.round(state.targetWidth / srcAR);
    const pxTop = Math.round((scaledFullH - state.targetHeight) * state.cropPanY);
    cropGuideHint.textContent = `Drag box ↑↓ · y=${pxTop}..${pxTop + state.targetHeight} of ${scaledFullH}px`;
  } else if (srcAR > targetAR + 0.015) {
    // Source is wider than target -> centered horizontal crop
    boxH = ch;
    boxW = Math.round(ch * targetAR);
    boxX = Math.round((cw - boxW) / 2);
    cropGuideHint.textContent = 'Ultra-wide source — centered horizontally';
  } else {
    cropGuideHint.textContent = `Exact ${state.targetWidth}×${state.targetHeight} aspect — no crop needed`;
  }

  // Dim cropped-out regions outside the target window
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  if (boxY > 0) ctx.fillRect(0, 0, cw, boxY);
  if (boxY + boxH < ch) ctx.fillRect(0, boxY + boxH, cw, ch - (boxY + boxH));
  if (boxX > 0) ctx.fillRect(0, boxY, boxX, boxH);
  if (boxX + boxW < cw) ctx.fillRect(boxX + boxW, boxY, cw - (boxX + boxW), boxH);

  // Rule-of-thirds subtle guides inside active window
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(boxX, boxY + boxH / 3); ctx.lineTo(boxX + boxW, boxY + boxH / 3);
  ctx.moveTo(boxX, boxY + (boxH * 2) / 3); ctx.lineTo(boxX + boxW, boxY + (boxH * 2) / 3);
  ctx.moveTo(boxX + boxW / 3, boxY); ctx.lineTo(boxX + boxW / 3, boxY + boxH);
  ctx.moveTo(boxX + (boxW * 2) / 3, boxY); ctx.lineTo(boxX + (boxW * 2) / 3, boxY + boxH);
  ctx.stroke();

  // Bright crimson border around exact crop box
  ctx.strokeStyle = '#ff2b2b';
  ctx.lineWidth = 2;
  ctx.strokeRect(boxX + 1, boxY + 1, Math.max(0, boxW - 2), Math.max(0, boxH - 2));

  // Label pill inside top-left of crop box
  ctx.fillStyle = 'rgba(204, 0, 0, 0.88)';
  ctx.fillRect(boxX + 4, boxY + 4, 72, 15);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 9px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`${state.targetWidth}×${state.targetHeight}`, boxX + 9, boxY + 14.5);
}

function startCropGuideLoop() {
  if (cropGuideRaf) return;
  const tick = () => {
    if (!previewVideo.paused && !previewVideo.ended && !cropGuidePanel.classList.contains('hidden')) {
      renderCropGuideFrame();
      cropGuideRaf = requestAnimationFrame(tick);
    } else {
      cropGuideRaf = null;
    }
  };
  cropGuideRaf = requestAnimationFrame(tick);
}

previewVideo.addEventListener('play', () => {
  applyPreviewPlaybackRate();
  startCropGuideLoop();
});
previewVideo.addEventListener('seeked', renderCropGuideFrame);
previewVideo.addEventListener('loadeddata', () => {
  applyPreviewPlaybackRate();
  renderCropGuideFrame();
});

// Direct pointer drag on Crop Guide canvas to pan the crop box up/down
cropGuideWrap.addEventListener('pointerdown', (e) => {
  const vw = previewVideo.videoWidth || state.inputWidth;
  const vh = previewVideo.videoHeight || state.inputHeight;
  const targetAR = getTargetAR();
  if (!vw || !vh || (vw / vh) >= targetAR - 0.015) return;
  cropGuideWrap.setPointerCapture(e.pointerId);
  const rect = cropGuideCanvas.getBoundingClientRect();
  const boxHFrac = (vw / vh) / targetAR;
  const travelPx = Math.max(1, rect.height * (1 - boxHFrac));
  cropDragState = { startY: e.clientY, startPan: state.cropPanY, travelPx };
});

cropGuideWrap.addEventListener('pointermove', (e) => {
  if (!cropDragState) return;
  const dy = e.clientY - cropDragState.startY;
  const nextPan = Math.max(0, Math.min(1, cropDragState.startPan + dy / cropDragState.travelPx));
  state.cropPanY = nextPan;
  cropPanSlider.value = String(Math.round(nextPan * 100));
  syncUI();
});

['pointerup', 'pointercancel'].forEach(ev => {
  cropGuideWrap.addEventListener(ev, () => { cropDragState = null; });
});

async function runEncode() {
  if (!state.inputFile || state.isEncoding) return;

  state.isEncoding = true;
  state.cancelRequested = false;
  downloadBtn.classList.add('hidden');
  progressWrap.classList.remove('hidden');
  progressFill.style.width = '0%';
  progressPct.textContent = '0%';
  progressStatus.textContent = 'Initializing FFmpeg.wasm…';
  setEngineBadge('loading', 'Encoding…');
  clearLogs();
  syncUI();

  const startTime = performance.now();
  const options = getCurrentEncodeOptions();
  let expectedFrames = Math.max(1, Math.round(getEffectiveOutputDuration() * options.fps));
  let encodeStartMs = performance.now();
  let lastFrameSeen = 0;
  let phaseLabel = 'init';

  const heartbeat = setInterval(() => {
    if (!state.isEncoding) return;
    const elapsedSec = Math.round((performance.now() - encodeStartMs) / 1000);
    if (phaseLabel === 'faststart') {
      progressStatus.textContent = `Finalizing MP4 faststart (moving moov atom)… (${elapsedSec}s elapsed)`;
    } else if (phaseLabel === 'read') {
      progressStatus.textContent = `Reading encoded MP4 from encoder… (${elapsedSec}s elapsed)`;
    } else if (phaseLabel === 'encode' && lastFrameSeen === 0 && elapsedSec >= 2) {
      progressStatus.textContent = `Seeking & warming up x264 encoder… (${elapsedSec}s elapsed)`;
    }
  }, 1000);

  try {
    const inputCodec = state.inputAudit?.video?.codec || '';
    const useBrowserDecode = inputCodec === 'av01';
    let sawAv1Error = false;
    let outBytes;

    const runBrowserBridge = async () => {
      phaseLabel = 'decode';
      const decStart = performance.now();
      return encoder.transcodeViaBrowserDecode(
        state.inputFile,
        options,
        {
          onStatus: (msg, pct) => {
            if (msg.startsWith('Reading encoded MP4')) {
              phaseLabel = 'read';
              progressFill.style.width = '99%';
              progressPct.textContent = '99%';
              progressStatus.textContent = msg;
              return;
            }
            setEngineBadge('loading', pct >= 100 ? `Decoding AV1 (${encoder.sourceLabel})…` : msg);
            progressStatus.textContent = msg;
            if (typeof pct === 'number' && pct < 100) {
              progressFill.style.width = `${pct}%`;
              progressPct.textContent = `${pct}%`;
            }
          },
          onDecodeFrame: (cur, tot) => {
            phaseLabel = 'decode';
            const pct = Math.min(55, Math.max(1, Math.round((cur / tot) * 55)));
            const elapsed = (performance.now() - decStart) / 1000;
            const decFps = elapsed > 0.2 ? cur / elapsed : 0;
            const eta = decFps > 0.2 && cur < tot ? ` · ~${Math.max(1, Math.round((tot - cur) / decFps))}s` : '';
            progressFill.style.width = `${pct}%`;
            progressPct.textContent = `${pct}%`;
            progressStatus.textContent = `Hardware-decoding AV1 frame ${cur} / ${tot}${eta}`;
          },
          onLog: (line) => {
            appendLog(line);
            if (line.includes('moving the moov atom')) {
              phaseLabel = 'faststart';
              progressFill.style.width = '99%';
              progressPct.textContent = '99%';
              progressStatus.textContent = 'Finalizing MP4 faststart (moving moov atom)…';
              return;
            }
            const fm = line.match(/frame=\s*(\d+)/);
            if (fm) {
              phaseLabel = 'encode';
              const frame = parseInt(fm[1], 10);
              if (frame >= lastFrameSeen) {
                lastFrameSeen = frame;
                if (frame > expectedFrames) expectedFrames = frame;
                const pct = Math.min(98, 55 + Math.round((frame / expectedFrames) * 43));
                const fpsMatch = line.match(/fps=\s*([\d.]+)/);
                const fpsTag = fpsMatch ? ` · ${parseFloat(fpsMatch[1]).toFixed(1)} fps` : '';
                progressFill.style.width = `${pct}%`;
                progressPct.textContent = `${pct}%`;
                progressStatus.textContent = `Encoding H.264 frame ${frame} / ${expectedFrames}${fpsTag}`;
              }
            }
          },
          isCancelled: () => state.cancelRequested,
        }
      );
    };

    if (useBrowserDecode) {
      outBytes = await runBrowserBridge();
    } else {
      try {
        outBytes = await encoder.transcode(
          state.inputFile,
          state.inputFile.name,
          options,
          {
            onStatus: (msg, pct) => {
              if (msg.startsWith('Reading encoded MP4')) {
                phaseLabel = 'read';
                progressFill.style.width = '99%';
                progressPct.textContent = '99%';
                progressStatus.textContent = msg;
                return;
              }
              setEngineBadge('loading', pct >= 100 ? `Encoding (${encoder.sourceLabel})…` : msg);
              progressStatus.textContent = msg;
              if (typeof pct === 'number') {
                progressFill.style.width = `${pct}%`;
                progressPct.textContent = `${pct}%`;
              }
              if (pct >= 100) {
                phaseLabel = 'encode';
                encodeStartMs = performance.now();
                progressFill.style.width = '2%';
                progressPct.textContent = '0%';
                progressStatus.textContent = `Decoding & encoding frame 0 / ${expectedFrames}…`;
              }
            },
            onLog: (line) => {
              appendLog(line);
              if (line.includes('hardware accelerated AV1') || line.includes('Video: av1')) {
                sawAv1Error = true;
              }

              if (line.includes('moving the moov atom')) {
                phaseLabel = 'faststart';
                progressFill.style.width = '99%';
                progressPct.textContent = '99%';
                progressStatus.textContent = 'Finalizing MP4 faststart (moving moov atom)…';
                return;
              }

              const fm = line.match(/frame=\s*(\d+)/);
              if (fm) {
                phaseLabel = 'encode';
                const frame = parseInt(fm[1], 10);
                if (frame >= lastFrameSeen) {
                  lastFrameSeen = frame;
                  if (frame > expectedFrames) expectedFrames = frame;
                  const pct = Math.min(98, Math.max(1, Math.round((frame / expectedFrames) * 100)));
                  const elapsedSec = (performance.now() - encodeStartMs) / 1000;
                  const fpsMatch = line.match(/fps=\s*([\d.]+)/);
                  const encFps = fpsMatch ? parseFloat(fpsMatch[1]) : (elapsedSec > 0.2 ? frame / elapsedSec : 0);
                  const remFrames = Math.max(0, expectedFrames - frame);
                  const eta = encFps > 0.1 && remFrames > 0
                    ? ` · ~${Math.max(1, Math.round(remFrames / encFps))}s left`
                    : '';
                  const fpsTag = encFps > 0 ? ` · ${encFps.toFixed(1)} fps` : '';
                  progressFill.style.width = `${pct}%`;
                  progressPct.textContent = `${pct}%`;
                  progressStatus.textContent = `Encoding frame ${frame} / ${expectedFrames}${fpsTag}${eta}`;
                }
              }
            },
            onProgress: () => {},
          }
        );
      } catch (firstErr) {
        if (!state.cancelRequested && sawAv1Error) {
          appendLog('[engine] Retrying automatically via browser hardware AV1 decoder…');
          lastFrameSeen = 0;
          outBytes = await runBrowserBridge();
        } else {
          throw firstErr;
        }
      }
    }

    progressStatus.textContent = 'Verifying H.264 bitstream & MP4 structure…';
    const elapsed = ((performance.now() - startTime) / 1000).toFixed(1);
    state.outputBytes = outBytes;
    if (state.outputUrl) URL.revokeObjectURL(state.outputUrl);
    state.outputUrl = URL.createObjectURL(new Blob([outBytes], { type: 'video/mp4' }));

    state.outputAudit = inspectMP4(outBytes, getOutputFilename(), {
      expectedWidth: state.targetWidth,
      expectedHeight: state.targetHeight,
    });
    outputAuditTab.disabled = false;
    setAuditView('output');

    previewSourceTabs.classList.remove('hidden');
    setPreviewSource('output');

    setEngineBadge('ready', `Engine Ready (${encoder.sourceLabel})`);
    progressFill.style.width = '100%';
    progressPct.textContent = '100%';
    progressStatus.textContent = `Done in ${elapsed}s — Output verified (${formatBytes(outBytes.byteLength)})`;
    downloadBtn.classList.remove('hidden');
  } catch (err) {
    if (state.cancelRequested) {
      setEngineBadge('idle', 'FFmpeg.wasm Standby (100% Local)');
      progressStatus.textContent = 'Encoding cancelled.';
      progressFill.style.width = '0%';
      progressPct.textContent = '0%';
    } else {
      console.error(err);
      setEngineBadge('error', 'Encoder Error');
      progressStatus.textContent = `Error: ${err.message}`;
      appendLog(`ERROR: ${err.message}`);
      logDetails.open = true;
    }
  } finally {
    clearInterval(heartbeat);
    state.isEncoding = false;
    state.cancelRequested = false;
    syncUI();
  }
}

function cancelEncode() {
  if (!state.isEncoding) return;
  state.cancelRequested = true;
  encoder.cancel();
}

function downloadOutput() {
  if (!state.outputUrl) return;
  const a = document.createElement('a');
  a.href = state.outputUrl;
  a.download = getOutputFilename();
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// EVENT LISTENERS
dropzone.addEventListener('click', (e) => {
  if (dropzone.classList.contains('loaded') && e.target !== changeFileBtn) return;
  fileInput.click();
});
dropzone.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && !dropzone.classList.contains('loaded')) {
    e.preventDefault();
    fileInput.click();
  }
});
changeFileBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  fileInput.value = '';
  fileInput.click();
});
fileInput.addEventListener('change', () => {
  if (fileInput.files?.[0]) handleFileSelect(fileInput.files[0]);
});

['dragenter', 'dragover'].forEach(ev => {
  dropzone.addEventListener(ev, (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
});
['dragleave', 'drop'].forEach(ev => {
  dropzone.addEventListener(ev, (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
  });
});
dropzone.addEventListener('drop', (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (file) handleFileSelect(file);
});

cropGuideToggle.addEventListener('change', () => {
  syncUI();
  if (cropGuideToggle.checked) startCropGuideLoop();
});

hoodMaskToggle.addEventListener('change', () => {
  hoodMask.classList.toggle('off', !hoodMaskToggle.checked);
});

previewSourceTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  setPreviewSource(btn.dataset.preview);
});

auditViewTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn || btn.disabled) return;
  setAuditView(btn.dataset.audit);
});

slotTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  state.slot = btn.dataset.slot;
  slotTabs.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
  customNameInput.classList.toggle('hidden', state.slot !== 'custom');
  syncUI();
});
customNameInput.addEventListener('input', syncUI);

presetGrid.addEventListener('click', (e) => {
  const card = e.target.closest('.preset-card');
  if (!card) return;
  applyPreset(card.dataset.preset);
});

fitModeTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  state.fitMode = btn.dataset.fit;
  fitModeTabs.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
  syncUI();
});

cropPanSlider.addEventListener('input', () => {
  state.cropPanY = (parseFloat(cropPanSlider.value) || 0) / 100;
  if (state.previewSource !== 'input' && state.inputFile) {
    setPreviewSource('input');
  } else {
    syncUI();
  }
});

durationModeTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  setDurationMode(btn.dataset.dur);
});

speedMultPills.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  state.speedMultiplier = parseFloat(btn.dataset.speed) || 3.0;
  speedMultPills.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
  syncUI();
});

// Clip Section Start/End controls
clipStartSlider.addEventListener('input', () => {
  const val = parseFloat(clipStartSlider.value) || 0;
  state.clipStart = Math.min(val, Math.max(0, state.inputDuration - 0.1));
  if (state.clipEnd <= state.clipStart + 0.1) {
    state.clipEnd = Math.min(state.inputDuration, state.clipStart + 3.0);
  }
  if (state.previewSource === 'input' && state.inputFile) {
    previewVideo.currentTime = state.clipStart;
  }
  syncUI();
});

clipEndSlider.addEventListener('input', () => {
  const val = parseFloat(clipEndSlider.value) || state.inputDuration;
  state.clipEnd = Math.max(val, Math.min(state.inputDuration, state.clipStart + 0.1));
  syncUI();
});

setInNowBtn.addEventListener('click', () => {
  if (!state.inputFile) return;
  if (state.previewSource !== 'input') setPreviewSource('input');
  const t = Math.max(0, Math.min(previewVideo.currentTime || 0, Math.max(0, state.inputDuration - 0.1)));
  state.clipStart = t;
  if (state.clipEnd <= state.clipStart + 0.1) {
    state.clipEnd = Math.min(state.inputDuration, state.clipStart + 13.0);
  }
  syncUI();
});

setOutNowBtn.addEventListener('click', () => {
  if (!state.inputFile) return;
  if (state.previewSource !== 'input') setPreviewSource('input');
  const t = Math.max(state.clipStart + 0.1, Math.min(previewVideo.currentTime || state.inputDuration, state.inputDuration));
  state.clipEnd = t;
  syncUI();
});

clipQuickBtns.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-len]');
  if (!btn || !state.inputFile) return;
  const len = btn.dataset.len;
  if (len === 'full') {
    state.clipStart = 0;
    state.clipEnd = state.inputDuration;
  } else {
    const secs = parseFloat(len) || 15;
    state.clipEnd = Math.min(state.inputDuration, state.clipStart + secs);
    if (state.clipEnd - state.clipStart < secs && state.inputDuration >= secs) {
      state.clipStart = Math.max(0, state.inputDuration - secs);
      state.clipEnd = state.inputDuration;
    }
  }
  if (state.previewSource === 'input') {
    previewVideo.currentTime = state.clipStart;
  }
  syncUI();
});

previewSpeedToggle.addEventListener('change', syncUI);

playSectionBtn.addEventListener('click', () => {
  if (!state.inputFile) return;
  if (state.previewSource !== 'input') setPreviewSource('input');
  applyPreviewPlaybackRate();
  previewVideo.currentTime = state.clipStart;
  previewVideo.play().catch(() => {});
});

// Advanced overrides
advFps.addEventListener('change', () => {
  state.fps = Number(advFps.value);
  // Keep GOP matched to ~1.0s cadence when switching FPS
  state.gop = state.fps;
  advGop.value = String(state.gop);
  syncUI();
});
advTargetKbps.addEventListener('input', () => { state.targetKbps = Math.max(500, Number(advTargetKbps.value) || 2800); syncUI(); });
advMaxKbps.addEventListener('input', () => { state.maxKbps = Math.max(1000, Number(advMaxKbps.value) || 6000); syncUI(); });
advBufKbits.addEventListener('input', () => { state.bufKbits = Math.max(1000, Number(advBufKbits.value) || 6000); syncUI(); });
advGop.addEventListener('change', () => { state.gop = Number(advGop.value); syncUI(); });
advTargetDur.addEventListener('input', () => { state.targetDuration = Math.max(0.5, Number(advTargetDur.value) || 3.0); syncUI(); });
advSpeed.addEventListener('change', () => { state.x264Preset = advSpeed.value; syncUI(); });

copyCliBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(cliPreview.textContent);
    copyCliBtn.textContent = 'Copied!';
    setTimeout(() => { copyCliBtn.textContent = 'Copy CLI'; }, 1500);
  } catch (_) {}
});

if (resolutionTabs) {
  resolutionTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-width]');
    if (!btn) return;
    state.targetWidth = Number(btn.dataset.width) || 1920;
    state.targetHeight = Number(btn.dataset.height) || 932;
    resolutionTabs.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
    syncUI();
  });
}

encodeBtn.addEventListener('click', runEncode);
cancelBtn.addEventListener('click', cancelEncode);
downloadBtn.addEventListener('click', downloadOutput);

// Version badge & Changelog modal
const versionBadge = $('versionBadge');
const changelogModal = $('changelogModal');
const changelogSubtitle = $('changelogSubtitle');
const changelogBody = $('changelogBody');
const closeChangelogBtn = $('closeChangelogBtn');

function initVersionUI() {
  if (versionBadge) {
    versionBadge.textContent = APP_VERSION;
    versionBadge.title = `Cluster Video Forge ${APP_VERSION} (${APP_RELEASE_DATE}) — Click to view changelog`;
  }
  if (changelogSubtitle) {
    changelogSubtitle.textContent = `Current build: ${APP_VERSION} · Released ${APP_RELEASE_DATE}`;
  }
  if (changelogBody) {
    changelogBody.innerHTML = CHANGELOG.map((entry, idx) => `
      <div class="changelog-entry${idx === 0 ? ' current' : ''}">
        <div class="changelog-entry-head">
          <div class="changelog-ver">
            <span class="changelog-tag">${escapeHtml(entry.version)}</span>
            <span>${escapeHtml(entry.title)}</span>
          </div>
          <span class="changelog-date">${escapeHtml(entry.date)}</span>
        </div>
        <ul class="changelog-list">
          ${entry.items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}
        </ul>
      </div>
    `).join('');
  }
  appendLog(`[app] Cluster Video Forge ${APP_VERSION} (${APP_RELEASE_DATE})`);
}

function openChangelog() {
  if (changelogModal) changelogModal.classList.remove('hidden');
}

function closeChangelog() {
  if (changelogModal) changelogModal.classList.add('hidden');
}

if (versionBadge) versionBadge.addEventListener('click', openChangelog);
if (closeChangelogBtn) closeChangelogBtn.addEventListener('click', closeChangelog);
if (changelogModal) {
  changelogModal.addEventListener('click', (e) => {
    if (e.target === changelogModal) closeChangelog();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && changelogModal && !changelogModal.classList.contains('hidden')) {
    closeChangelog();
  }
});

// Initialize defaults
initVersionUI();
applyPreset('cluster-safe');
