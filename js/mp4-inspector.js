/**
 * Pure-JS MP4 Container & H.264 Bitstream Inspector
 * Decodes ftyp, moov/mdat order, tracks, timescales, avcC SPS/PPS/VUI/HRD,
 * per-frame slice types (I/P/B), active ref counts, weightp, QP, and burst bitrates.
 * Compares directly against OEM Honda Cluster specs (boot.mp4 / shutdown.mp4).
 */

class BitReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.bitpos = 0;
  }

  bitsLeft() {
    return this.bytes.length * 8 - this.bitpos;
  }

  u(n) {
    let val = 0;
    for (let i = 0; i < n; i++) {
      const byteIdx = this.bitpos >> 3;
      if (byteIdx >= this.bytes.length) throw new Error('BitReader EOF');
      const bitIdx = 7 - (this.bitpos & 7);
      val = (val * 2) + ((this.bytes[byteIdx] >> bitIdx) & 1);
      this.bitpos++;
    }
    return val;
  }

  ue() {
    let zeros = 0;
    while (this.u(1) === 0) {
      zeros++;
      if (zeros > 32) throw new Error('Exp-Golomb overflow');
    }
    if (zeros === 0) return 0;
    return ((1 << zeros) >>> 0) - 1 + this.u(zeros);
  }

  se() {
    const c = this.ue();
    return (c & 1) ? ((c + 1) >> 1) : -(c >> 1);
  }
}

function removeEmulationPrevention(nal) {
  const out = [];
  for (let i = 0; i < nal.length; i++) {
    if (i + 2 < nal.length && nal[i] === 0 && nal[i + 1] === 0 && nal[i + 2] === 3) {
      out.push(0, 0);
      i += 2;
    } else {
      out.push(nal[i]);
    }
  }
  return new Uint8Array(out);
}

function parseHRD(br) {
  const cpbCntMinus1 = br.ue();
  const bitRateScale = br.u(4);
  const cpbSizeScale = br.u(4);
  const cpbs = [];
  for (let i = 0; i <= cpbCntMinus1; i++) {
    const brVal = br.ue();
    const cpbVal = br.ue();
    const cbrFlag = br.u(1);
    const bitRateBps = (brVal + 1) * Math.pow(2, 6 + bitRateScale);
    const cpbSizeBits = (cpbVal + 1) * Math.pow(2, 4 + cpbSizeScale);
    cpbs.push({ bitRateBps, cpbSizeBits, cbrFlag });
  }
  br.u(5); // initial_cpb_removal_delay_length_minus1
  br.u(5); // cpb_removal_delay_length_minus1
  br.u(5); // dpb_output_delay_length_minus1
  br.u(5); // time_offset_length
  return { cpbs };
}

function skipScalingList(br, size) {
  let lastScale = 8;
  let nextScale = 8;
  for (let j = 0; j < size; j++) {
    if (nextScale !== 0) {
      const delta = br.se();
      nextScale = (lastScale + delta + 256) % 256;
    }
    lastScale = nextScale === 0 ? lastScale : nextScale;
  }
}

function parseSPS(nal) {
  const rbsp = removeEmulationPrevention(nal.subarray(1));
  const br = new BitReader(rbsp);
  const info = {};
  const profileIdc = br.u(8);
  info.profileIdc = profileIdc;
  info.profileName = ({
    66: 'Baseline',
    77: 'Main',
    88: 'Extended',
    100: 'High',
    110: 'High 10',
    122: 'High 4:2:2',
    244: 'High 4:4:4',
  })[profileIdc] || `Profile ${profileIdc}`;
  info.constraintFlags = [br.u(1), br.u(1), br.u(1), br.u(1), br.u(1), br.u(1)];
  br.u(2);
  const levelIdc = br.u(8);
  info.levelIdc = levelIdc;
  info.levelStr = (levelIdc / 10).toFixed(1);
  br.ue(); // sps_id

  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134].includes(profileIdc)) {
    const chroma = br.ue();
    info.chromaFormatIdc = chroma;
    if (chroma === 3) br.u(1);
    info.bitDepthLuma = br.ue() + 8;
    info.bitDepthChroma = br.ue() + 8;
    br.u(1); // qpprime_y_zero_transform_bypass_flag
    if (br.u(1)) {
      const count = chroma !== 3 ? 8 : 12;
      for (let i = 0; i < count; i++) {
        if (br.u(1)) skipScalingList(br, i < 6 ? 16 : 64);
      }
    }
  } else {
    info.chromaFormatIdc = 1;
    info.bitDepthLuma = 8;
    info.bitDepthChroma = 8;
  }

  info.chromaName = ({ 0: 'Monochrome', 1: '4:2:0', 2: '4:2:2', 3: '4:4:4' })[info.chromaFormatIdc] || `idc=${info.chromaFormatIdc}`;
  info.log2MaxFrameNum = br.ue() + 4;
  const pocType = br.ue();
  info.picOrderCntType = pocType;
  if (pocType === 0) {
    info.log2MaxPicOrderCntLsb = br.ue() + 4;
  } else if (pocType === 1) {
    br.u(1);
    br.se();
    br.se();
    const n = br.ue();
    for (let i = 0; i < n; i++) br.se();
  }

  info.maxNumRefFrames = br.ue();
  br.u(1); // gaps_in_frame_num_value_allowed_flag
  const picW = br.ue() + 1;
  const picH = br.ue() + 1;
  const frameMbsOnly = br.u(1);
  info.codedWidth = picW * 16;
  info.codedHeight = (2 - frameMbsOnly) * picH * 16;
  info.frameMbsOnly = frameMbsOnly === 1;
  if (!frameMbsOnly) br.u(1);
  info.direct8x8Inference = br.u(1) === 1;
  const cropping = br.u(1);
  if (cropping) {
    const cl = br.ue(), cr = br.ue(), ct = br.ue(), cb = br.ue();
    const unitX = info.chromaFormatIdc === 1 || info.chromaFormatIdc === 2 ? 2 : 1;
    const unitY = (info.chromaFormatIdc === 1 ? 2 : 1) * (2 - frameMbsOnly);
    info.crop = { left: cl * unitX, right: cr * unitX, top: ct * unitY, bottom: cb * unitY };
    info.displayWidth = info.codedWidth - (cl + cr) * unitX;
    info.displayHeight = info.codedHeight - (ct + cb) * unitY;
  } else {
    info.displayWidth = info.codedWidth;
    info.displayHeight = info.codedHeight;
  }

  info.vui = null;
  if (br.bitsLeft() > 0 && br.u(1)) {
    const vui = {};
    try {
      if (br.u(1)) { // aspect_ratio_info_present_flag
        const idc = br.u(8);
        vui.aspectRatioIdc = idc;
        if (idc === 255) {
          vui.sarWidth = br.u(16);
          vui.sarHeight = br.u(16);
        }
      }
      if (br.u(1)) br.u(1); // overscan
      if (br.u(1)) { // video_signal_type
        vui.videoFormat = br.u(3);
        vui.fullRange = br.u(1) === 1;
        if (br.u(1)) {
          vui.colourPrimaries = br.u(8);
          vui.transferCharacteristics = br.u(8);
          vui.matrixCoefficients = br.u(8);
        }
      }
      if (br.u(1)) { // chroma_loc
        vui.chromaLocTop = br.ue();
        vui.chromaLocBottom = br.ue();
      }
      if (br.u(1)) { // timing_info
        vui.numUnitsInTick = br.u(32);
        vui.timeScale = br.u(32);
        vui.fixedFrameRate = br.u(1) === 1;
        if (vui.numUnitsInTick > 0) {
          vui.fps = vui.timeScale / (2 * vui.numUnitsInTick);
        }
      }
      const nalHrd = br.u(1);
      if (nalHrd) vui.nalHrd = parseHRD(br);
      const vclHrd = br.u(1);
      if (vclHrd) vui.vclHrd = parseHRD(br);
      if (nalHrd || vclHrd) vui.lowDelayHrd = br.u(1) === 1;
      vui.picStructPresent = br.u(1) === 1;
      if (br.bitsLeft() > 0 && br.u(1)) { // bitstream_restriction
        br.u(1);
        br.ue(); br.ue(); br.ue(); br.ue();
        vui.maxNumReorderFrames = br.ue();
        vui.maxDecFrameBuffering = br.ue();
      }
    } catch (_) {
      // Partial VUI parsed
    }
    info.vui = vui;
  }
  return info;
}

function parsePPS(nal) {
  const rbsp = removeEmulationPrevention(nal.subarray(1));
  const br = new BitReader(rbsp);
  const p = {};
  try {
    p.ppsId = br.ue();
    p.spsId = br.ue();
    p.cabac = br.u(1) === 1;
    br.u(1); // bottom_field_pic_order
    const numSg = br.ue();
    if (numSg > 0) return p; // rare FMO
    p.numRefIdxL0 = br.ue() + 1;
    p.numRefIdxL1 = br.ue() + 1;
    p.weightedPred = br.u(1) === 1;
    p.weightedBipredIdc = br.u(2);
    p.picInitQp = br.se() + 26;
    br.se(); // pic_init_qs
    p.chromaQpOffset = br.se();
    p.deblockingControl = br.u(1) === 1;
    br.u(1); // constrained_intra
    br.u(1); // redundant_pic_cnt
    if (br.bitsLeft() > 8) {
      p.transform8x8Mode = br.u(1) === 1;
    } else {
      p.transform8x8Mode = false;
    }
  } catch (_) {}
  return p;
}

function readU32(view, off) { return view.getUint32(off, false); }
function readU16(view, off) { return view.getUint16(off, false); }
function readU64(view, off) {
  const hi = view.getUint32(off, false);
  const lo = view.getUint32(off + 4, false);
  return hi * 4294967296 + lo;
}
function readFourCC(bytes, off) {
  return String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
}

const CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf']);

function iterBoxes(bytes, view, start, end) {
  const boxes = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = readU32(view, pos);
    const type = readFourCC(bytes, pos + 4);
    let header = 8;
    if (size === 1) {
      if (pos + 16 > end) break;
      size = readU64(view, pos + 8);
      header = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < header || pos + size > end) break;
    boxes.push({ type, start: pos, dataStart: pos + header, end: pos + size, size });
    pos += size;
  }
  return boxes;
}

function findBoxes(bytes, view, start, end, targetType, results = []) {
  for (const box of iterBoxes(bytes, view, start, end)) {
    if (box.type === targetType) results.push(box);
    if (CONTAINER_BOXES.has(box.type)) {
      findBoxes(bytes, view, box.dataStart, box.end, targetType, results);
    }
  }
  return results;
}

export function inspectMP4(buffer, fileName = 'video.mp4', opts = {}) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const topBoxes = iterBoxes(bytes, view, 0, bytes.length);

  const report = {
    fileName,
    fileSize: bytes.length,
    isMP4: topBoxes.some(b => b.type === 'ftyp') && topBoxes.some(b => b.type === 'moov'),
    majorBrand: null,
    compatBrands: [],
    faststart: false,
    topLevelOrder: topBoxes.map(b => b.type),
    movieTimescale: null,
    movieDurationSec: null,
    tracks: [],
    hasAudio: false,
    video: null,
    checks: [],
    overallStatus: 'fail',
  };

  if (!report.isMP4) {
    report.checks.push({
      id: 'container',
      label: 'MP4 Container',
      actual: 'Non-MP4 or unreadable container',
      expected: 'MP4 (mp42, moov before mdat)',
      status: 'fail',
      detail: 'File is not a valid ISO MP4 container (missing ftyp or moov box). Re-encoding will produce a valid MP4.',
    });
    return report;
  }

  const ftyp = topBoxes.find(b => b.type === 'ftyp');
  if (ftyp) {
    report.majorBrand = readFourCC(bytes, ftyp.dataStart);
    for (let p = ftyp.dataStart + 8; p + 4 <= ftyp.end; p += 4) {
      report.compatBrands.push(readFourCC(bytes, p));
    }
  }

  const moov = topBoxes.find(b => b.type === 'moov');
  const mdat = topBoxes.find(b => b.type === 'mdat');
  report.faststart = !!(moov && mdat && moov.start < mdat.start);

  const mvhd = findBoxes(bytes, view, moov.dataStart, moov.end, 'mvhd')[0];
  if (mvhd) {
    const ver = bytes[mvhd.dataStart];
    if (ver === 0) {
      report.movieTimescale = readU32(view, mvhd.dataStart + 12);
      const dur = readU32(view, mvhd.dataStart + 16);
      report.movieDurationSec = report.movieTimescale ? dur / report.movieTimescale : null;
    } else {
      report.movieTimescale = readU32(view, mvhd.dataStart + 20);
      const dur = readU64(view, mvhd.dataStart + 24);
      report.movieDurationSec = report.movieTimescale ? dur / report.movieTimescale : null;
    }
  }

  const traks = findBoxes(bytes, view, moov.dataStart, moov.end, 'trak');
  for (const trak of traks) {
    const hdlr = findBoxes(bytes, view, trak.dataStart, trak.end, 'hdlr')[0];
    const handlerType = hdlr ? readFourCC(bytes, hdlr.dataStart + 8) : 'unkn';
    report.tracks.push(handlerType);
    if (handlerType === 'soun') report.hasAudio = true;
    if (handlerType !== 'vide' || report.video) continue;

    const v = {
      width: null,
      height: null,
      timescale: null,
      durationSec: null,
      codec: null,
      sps: null,
      pps: null,
      sampleCount: 0,
      isCFR: true,
      fps: null,
      keyframes: [],
      gopLength: null,
      hasCtts: false,
      avgBitrateKbps: null,
      overallBitrateKbps: null,
      peak1sBitrateKbps: null,
      maxFrameBytes: 0,
      avgFrameBytes: 0,
      sliceCounts: { I: 0, P: 0, B: 0 },
      maxSlicesPerFrame: 0,
      nalTypeCounts: {},
    };

    const mdhd = findBoxes(bytes, view, trak.dataStart, trak.end, 'mdhd')[0];
    if (mdhd) {
      const ver = bytes[mdhd.dataStart];
      if (ver === 0) {
        v.timescale = readU32(view, mdhd.dataStart + 12);
        const dur = readU32(view, mdhd.dataStart + 16);
        v.durationSec = v.timescale ? dur / v.timescale : null;
      } else {
        v.timescale = readU32(view, mdhd.dataStart + 20);
        const dur = readU64(view, mdhd.dataStart + 24);
        v.durationSec = v.timescale ? dur / v.timescale : null;
      }
    }

    const stsd = findBoxes(bytes, view, trak.dataStart, trak.end, 'stsd')[0];
    let nalLenSize = 4;
    if (stsd) {
      const entryStart = stsd.dataStart + 8;
      if (entryStart + 86 <= stsd.end) {
        const entrySize = readU32(view, entryStart);
        v.codec = readFourCC(bytes, entryStart + 4);
        v.width = readU16(view, entryStart + 32);
        v.height = readU16(view, entryStart + 34);
        const subBoxes = iterBoxes(bytes, view, entryStart + 86, Math.min(entryStart + entrySize, stsd.end));
        const avcc = subBoxes.find(b => b.type === 'avcC');
        if (avcc) {
          const av = bytes.subarray(avcc.dataStart, avcc.end);
          nalLenSize = (av[4] & 3) + 1;
          const numSps = av[5] & 0x1F;
          let p = 6;
          if (numSps > 0 && p + 2 <= av.length) {
            const spsLen = (av[p] << 8) | av[p + 1];
            p += 2;
            const spsBytes = av.subarray(p, p + spsLen);
            p += spsLen;
            try { v.sps = parseSPS(spsBytes); } catch (_) {}
          }
          // skip remaining SPS
          for (let i = 1; i < numSps && p + 2 <= av.length; i++) {
            const l = (av[p] << 8) | av[p + 1];
            p += 2 + l;
          }
          if (p < av.length) {
            const numPps = av[p++];
            if (numPps > 0 && p + 2 <= av.length) {
              const ppsLen = (av[p] << 8) | av[p + 1];
              p += 2;
              const ppsBytes = av.subarray(p, p + ppsLen);
              try { v.pps = parsePPS(ppsBytes); } catch (_) {}
            }
          }
        }
      }
    }

    const stts = findBoxes(bytes, view, trak.dataStart, trak.end, 'stts')[0];
    if (stts) {
      const cnt = readU32(view, stts.dataStart + 4);
      const deltas = new Set();
      let totalSamples = 0;
      let totalTicks = 0;
      for (let i = 0; i < cnt; i++) {
        const sc = readU32(view, stts.dataStart + 8 + i * 8);
        const sd = readU32(view, stts.dataStart + 12 + i * 8);
        deltas.add(sd);
        totalSamples += sc;
        totalTicks += sc * sd;
      }
      v.isCFR = deltas.size <= 1;
      if (v.timescale && totalTicks > 0) {
        v.fps = (totalSamples * v.timescale) / totalTicks;
      }
    }

    const ctts = findBoxes(bytes, view, trak.dataStart, trak.end, 'ctts')[0];
    v.hasCtts = !!ctts;

    const stss = findBoxes(bytes, view, trak.dataStart, trak.end, 'stss')[0];
    if (stss) {
      const cnt = readU32(view, stss.dataStart + 4);
      for (let i = 0; i < cnt; i++) {
        v.keyframes.push(readU32(view, stss.dataStart + 8 + i * 4));
      }
      if (v.keyframes.length >= 2) {
        v.gopLength = v.keyframes[1] - v.keyframes[0];
      } else if (v.keyframes.length === 1) {
        v.gopLength = null;
      }
    }

    const stsz = findBoxes(bytes, view, trak.dataStart, trak.end, 'stsz')[0];
    let sampleSizes = [];
    if (stsz) {
      const uniform = readU32(view, stsz.dataStart + 4);
      const count = readU32(view, stsz.dataStart + 8);
      v.sampleCount = count;
      if (uniform > 0) {
        sampleSizes = new Array(count).fill(uniform);
      } else {
        sampleSizes = new Array(count);
        for (let i = 0; i < count; i++) {
          sampleSizes[i] = readU32(view, stsz.dataStart + 12 + i * 4);
        }
      }
    }

    const dur = v.durationSec || report.movieDurationSec || (v.fps && v.sampleCount ? v.sampleCount / v.fps : 0);
    if (sampleSizes.length > 0 && dur > 0) {
      let totalBytes = 0;
      let maxF = 0;
      for (const s of sampleSizes) {
        totalBytes += s;
        if (s > maxF) maxF = s;
      }
      v.maxFrameBytes = maxF;
      v.avgFrameBytes = totalBytes / sampleSizes.length;
      v.avgBitrateKbps = (totalBytes * 8) / dur / 1000;
      v.overallBitrateKbps = (bytes.length * 8) / dur / 1000;

      // Peak 1-second rolling window bitrate
      const win = Math.max(1, Math.min(sampleSizes.length, Math.round(v.fps || 60)));
      let runSum = 0;
      let peakSum = 0;
      for (let i = 0; i < sampleSizes.length; i++) {
        runSum += sampleSizes[i];
        if (i >= win) runSum -= sampleSizes[i - win];
        if (i >= win - 1 && runSum > peakSum) peakSum = runSum;
      }
      if (sampleSizes.length < win) peakSum = runSum;
      const winDur = win / (v.fps || 60);
      v.peak1sBitrateKbps = (peakSum * 8) / winDur / 1000;
    }

    // Parse actual sample slice types (I/P/B) from stsc + stco/co64 for avc1
    if (v.codec === 'avc1' && sampleSizes.length > 0) {
      const stsc = findBoxes(bytes, view, trak.dataStart, trak.end, 'stsc')[0];
      const stco = findBoxes(bytes, view, trak.dataStart, trak.end, 'stco')[0];
      const co64 = findBoxes(bytes, view, trak.dataStart, trak.end, 'co64')[0];
      if (stsc && (stco || co64)) {
        const chunkOffsets = [];
        if (stco) {
          const cnt = readU32(view, stco.dataStart + 4);
          for (let i = 0; i < cnt; i++) chunkOffsets.push(readU32(view, stco.dataStart + 8 + i * 4));
        } else {
          const cnt = readU32(view, co64.dataStart + 4);
          for (let i = 0; i < cnt; i++) chunkOffsets.push(readU64(view, co64.dataStart + 8 + i * 8));
        }
        const scCnt = readU32(view, stsc.dataStart + 4);
        const scEntries = [];
        for (let i = 0; i < scCnt; i++) {
          scEntries.push({
            firstChunk: readU32(view, stsc.dataStart + 8 + i * 12),
            samplesPerChunk: readU32(view, stsc.dataStart + 12 + i * 12),
          });
        }
        // Build sample offsets (cap scan at first 360 frames for speed)
        let sampleIdx = 0;
        const maxScan = Math.min(sampleSizes.length, 360);
        for (let ci = 0; ci < chunkOffsets.length && sampleIdx < maxScan; ci++) {
          const chunkNum = ci + 1;
          let spc = scEntries[0].samplesPerChunk;
          for (let ei = 0; ei < scEntries.length; ei++) {
            if (scEntries[ei].firstChunk <= chunkNum) spc = scEntries[ei].samplesPerChunk;
          }
          let curOff = chunkOffsets[ci];
          for (let s = 0; s < spc && sampleIdx < maxScan; s++, sampleIdx++) {
            const sz = sampleSizes[sampleIdx];
            if (curOff + sz > bytes.length) break;
            let p = curOff;
            const endOff = curOff + sz;
            let slicesInFrame = 0;
            let frameType = null;
            while (p + nalLenSize <= endOff) {
              let nlen = 0;
              for (let b = 0; b < nalLenSize; b++) nlen = nlen * 256 + bytes[p + b];
              p += nalLenSize;
              if (nlen <= 0 || p + nlen > endOff) break;
              const nt = bytes[p] & 0x1F;
              v.nalTypeCounts[nt] = (v.nalTypeCounts[nt] || 0) + 1;
              if (nt === 1 || nt === 5) {
                slicesInFrame++;
                if (!frameType) {
                  try {
                    const rbsp = removeEmulationPrevention(bytes.subarray(p + 1, Math.min(p + 16, endOff)));
                    const br = new BitReader(rbsp);
                    br.ue(); // first_mb
                    const st = br.ue() % 5;
                    frameType = st === 2 ? 'I' : st === 1 ? 'B' : 'P';
                  } catch (_) {}
                }
              }
              p += nlen;
            }
            if (frameType && v.sliceCounts[frameType] !== undefined) v.sliceCounts[frameType]++;
            if (slicesInFrame > v.maxSlicesPerFrame) v.maxSlicesPerFrame = slicesInFrame;
            curOff += sz;
          }
        }
      }
    }

    report.video = v;
  }

  evaluateCompliance(report, opts);
  return report;
}

function evaluateCompliance(report, opts = {}) {
  const checks = [];
  const v = report.video;

  if (!v) {
    checks.push({
      id: 'video_track',
      label: 'Video Track',
      actual: 'No video track found',
      expected: '1× H.264 video track',
      status: 'fail',
      detail: 'MP4 contains no video stream.',
    });
    report.checks = checks;
    report.overallStatus = 'fail';
    return;
  }

  // 1. Resolution
  const expW = Number(opts.expectedWidth) || 1920;
  const expH = Number(opts.expectedHeight) || 932;
  const w = v.sps?.displayWidth ?? v.width;
  const h = v.sps?.displayHeight ?? v.height;
  const resOk = w === expW && h === expH;
  checks.push({
    id: 'resolution',
    label: 'Resolution',
    actual: `${w} × ${h}`,
    expected: `${expW} × ${expH}`,
    status: resOk ? 'pass' : 'fail',
    detail: resOk
      ? `Exact ${expW}×${expH} cluster display dimensions.`
      : `Selected target expects ${expW}×${expH}.`,
  });

  // 2. Codec & Profile/Level
  const isAvc = v.codec === 'avc1';
  const prof = v.sps?.profileIdc;
  const lvl = v.sps?.levelIdc;
  const profStr = v.sps ? `${v.sps.profileName} @ L${v.sps.levelStr}` : (v.codec || 'Unknown');
  let profStatus = 'fail';
  let profDetail = '';
  if (!isAvc) {
    profDetail = v.codec === 'av01'
      ? 'AV1 (av01) input detected — unsupported by cluster & FFmpeg.wasm directly, so Forge will automatically decode via your browser hardware AV1 decoder and re-encode to H.264 Main@L4.2.'
      : `Unsupported codec (${v.codec}). Cluster hardware decoder requires H.264 (avc1).`;
  } else if (prof === 77 && lvl <= 42) {
    profStatus = 'pass';
    profDetail = 'Exact OEM Main Profile @ L4.2 match (no 8×8 DCT).';
  } else if (prof === 66 && lvl <= 42) {
    profStatus = 'warn';
    profDetail = 'Baseline Profile works on most VPUs, but OEM uses Main Profile @ L4.2.';
  } else {
    profDetail = `${profStr} can trigger green macroblock corruption on cluster VPUs — OEM requires Main @ L4.2.`;
  }
  checks.push({
    id: 'profile',
    label: 'Codec & Profile',
    actual: `${v.codec || '?'} · ${profStr}`,
    expected: 'avc1 · Main @ L4.2',
    status: profStatus,
    detail: profDetail,
  });

  // 3. Pixel Format & Color Range
  const chroma = v.sps?.chromaName || '?';
  const bits = v.sps?.bitDepthLuma || 8;
  const fullRange = v.sps?.vui?.fullRange === true;
  const pixOk = chroma === '4:2:0' && bits === 8 && !fullRange;
  checks.push({
    id: 'pixfmt',
    label: 'Pixel Format & Range',
    actual: `${bits}-bit YUV ${chroma}${fullRange ? ' (Full Range)' : ' (Limited/TV)'}`,
    expected: '8-bit YUV 4:2:0 (Limited/TV)',
    status: pixOk ? 'pass' : (chroma === '4:2:0' && bits === 8 ? 'warn' : 'fail'),
    detail: pixOk
      ? 'Matches OEM yuv420p 8-bit limited range.'
      : (fullRange ? 'Full-range YUV can clip/shift colors on automotive displays.' : 'Non-8-bit or non-4:2:0 breaks hardware YUV decoders (green/purple corruption).'),
  });

  // 4. B-Frames (CRITICAL!)
  const hasB = v.sliceCounts.B > 0 || v.hasCtts || (v.sps?.vui?.maxNumReorderFrames > 0);
  checks.push({
    id: 'bframes',
    label: 'B-Frames / Reordering',
    actual: hasB
      ? `YES (${v.sliceCounts.B} B-slices${v.hasCtts ? ', ctts present' : ''})`
      : `None (0 B-frames · ${v.sliceCounts.I} I, ${v.sliceCounts.P} P)`,
    expected: '0 B-frames (I & P only)',
    status: hasB ? 'fail' : 'pass',
    detail: hasB
      ? 'MAJOR CAUSE OF GREEN CORRUPTION: B-frames & frame reordering break simple cluster VPUs.'
      : 'Strict I + P frame stream with zero reordering (no ctts box).',
  });

  // 5. Reference Frames & Weighted Prediction & Slices
  const refs = v.sps?.maxNumRefFrames;
  const weightp = v.pps?.weightedPred;
  const multiSlice = v.maxSlicesPerFrame > 1;
  const dpbOk = refs !== undefined && refs <= 2 && !weightp && !multiSlice;
  checks.push({
    id: 'refs',
    label: 'Ref Frames / WeightP / Slices',
    actual: `refs=${refs ?? '?'}, weightp=${weightp ? 'ON' : 'OFF'}, slices=${v.maxSlicesPerFrame || '?'}`,
    expected: 'refs ≤ 2, weightp=OFF, slices=1',
    status: dpbOk ? 'pass' : 'fail',
    detail: dpbOk
      ? 'Fits safely inside the embedded VPU decode buffer (DPB).'
      : 'refs > 2, weighted prediction, or multi-slice frequently causes neon-green DPB overflow.',
  });

  // 6. Frame Rate & CFR
  const fps = v.fps;
  const fixedVui = v.sps?.vui?.fixedFrameRate;
  const fpsExact60 = fps && Math.abs(fps - 60) < 0.05 && v.isCFR;
  const fpsSmooth = fps && (Math.abs(fps - 30) < 0.05 || Math.abs(fps - 24) < 0.05) && v.isCFR;
  checks.push({
    id: 'fps',
    label: 'Frame Rate',
    actual: fps
      ? `${fps.toFixed(3)} fps (${v.isCFR ? 'CFR' : 'VFR'}${fixedVui === false ? ', VUI fixed=0' : ''})`
      : 'Unknown',
    expected: '60 / 30 / 24 fps CFR (VUI fixed=1)',
    status: (fpsExact60 && fixedVui !== false) ? 'pass' : ((fpsExact60 || fpsSmooth) ? 'warn' : 'fail'),
    detail: (fpsExact60 && fixedVui !== false)
      ? 'Exact 60 fps constant frame rate with VUI fixed_frame_rate_flag=1.'
      : (!v.isCFR
        ? 'Variable frame rate (VFR) causes stutter or decoder desync.'
        : (fixedVui === false
          ? 'SPS VUI fixed_frame_rate_flag=0 — some cluster players mis-pace playback.'
          : `${Math.round(fps)} fps CFR — lower decode load for busy full-screen graphics (OEM is 60 fps).`)),
  });

  // 7. Duration & GOP
  const dur = v.durationSec ?? report.movieDurationSec ?? 0;
  const gop = v.gopLength;
  const durOk = Math.abs(dur - 3.0) <= 0.1;
  const gopOk = gop === null || gop <= 60;
  checks.push({
    id: 'duration',
    label: 'Duration & Keyframe GOP',
    actual: `${dur.toFixed(2)}s (${v.sampleCount}f) · GOP=${gop ?? 'single'}`,
    expected: '3.00s (180f) · GOP=60',
    status: (durOk && gopOk) ? 'pass' : (!gopOk ? 'fail' : 'warn'),
    detail: (durOk && gopOk)
      ? 'Matches exact OEM 3.0s duration and 1-second IDR cadence.'
      : (!gopOk
        ? `GOP of ${gop} frames is wider than OEM's 60-frame IDR interval.`
        : `Duration is ${dur.toFixed(2)}s (OEM is 3.00s). Some clusters cut off or lag on longer clips.`),
  });

  // 8. Bitrate & Single-Frame Burst Safety
  const avgK = v.avgBitrateKbps ?? 0;
  const peak1s = v.peak1sBitrateKbps ?? 0;
  const maxKB = v.maxFrameBytes / 1024;
  let brStatus = 'pass';
  let brDetail = 'Well within cluster VPU bandwidth and single-frame FIFO budget.';
  if (peak1s > 15000 || maxKB > 120) {
    brStatus = 'fail';
    brDetail = `Bitrate spike (${Math.round(peak1s)} kbps / ${maxKB.toFixed(1)} KB frame) can overflow the cluster VPU input FIFO (OEM peaks at 5,044 kbps / 31.5 KB).`;
  } else if (peak1s > 8000 || maxKB > 65 || avgK > 5000) {
    brStatus = 'warn';
    brDetail = `Higher than OEM (~2.8 Mbps avg, ≤31.5 KB/frame). Tightening maxrate/bufsize is safer for busy graphics.`;
  }
  checks.push({
    id: 'bitrate',
    label: 'Bitrate & Frame Peaks',
    actual: `Avg ${Math.round(avgK)} kbps · Peak 1s ${Math.round(peak1s)} kbps · Max frame ${maxKB.toFixed(1)} KB`,
    expected: '~2,800 kbps avg · Peak ≤ 8,000 kbps',
    status: brStatus,
    detail: brDetail,
  });

  // 9. Audio Track
  checks.push({
    id: 'audio',
    label: 'Audio Track',
    actual: report.hasAudio ? 'Present (audio track detected)' : 'None (video only)',
    expected: 'None (video only)',
    status: report.hasAudio ? 'fail' : 'pass',
    detail: report.hasAudio
      ? 'OEM boot/shutdown files have NO audio track. Strip audio to prevent player errors.'
      : 'Video-only MP4 matches OEM.',
  });

  // 10. Container Brand & Faststart
  const boxOk = report.faststart && (report.majorBrand === 'mp42' || report.majorBrand === 'isom');
  const exactBrand = report.faststart && report.majorBrand === 'mp42';
  checks.push({
    id: 'container',
    label: 'MP4 Brand & Faststart',
    actual: `${report.majorBrand} · ${report.faststart ? 'moov before mdat' : 'mdat before moov (NO faststart)'}`,
    expected: 'mp42 · moov before mdat',
    status: exactBrand ? 'pass' : (boxOk ? 'warn' : 'fail'),
    detail: exactBrand
      ? 'Faststart enabled with exact mp42 brand.'
      : (!report.faststart ? 'moov atom is at the end of the file; embedded players expect faststart.' : `Brand is ${report.majorBrand} (OEM is mp42).`),
  });

  report.checks = checks;
  if (checks.some(c => c.status === 'fail')) {
    report.overallStatus = 'fail';
  } else if (checks.some(c => c.status === 'warn')) {
    report.overallStatus = 'warn';
  } else {
    report.overallStatus = 'pass';
  }
}
