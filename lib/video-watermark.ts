import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  type VideoSample,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
} from 'mediabunny';
import watermarkAsset from '../watermark.png';

const watermarkUrl = watermarkAsset.src;

async function loadWatermark() {
  const response = await fetch(watermarkUrl);
  if (!response.ok) throw new Error('The QLIPZAGRAM watermark image could not be loaded.');
  return createImageBitmap(await response.blob());
}

function drawWatermark(
  sample: VideoSample,
  logo: ImageBitmap,
  username: string,
  accountId: string,
): HTMLCanvasElement {
  return renderWatermarkedFrame(sample.displayWidth, sample.displayHeight, (ctx, width, height) => {
    sample.draw(ctx, 0, 0, width, height);
  }, logo, username, accountId);
}

function renderWatermarkedFrame(
  width: number,
  height: number,
  drawSource: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
  logo: ImageBitmap,
  username: string,
  accountId: string,
  canvas = document.createElement('canvas'),
): HTMLCanvasElement {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the video watermark.');
  drawSource(ctx, width, height);

  const unit = Math.min(width, height);
  const padding = Math.max(12, unit * 0.022);
  const logoBox = Math.max(34, unit * 0.075);
  const gap = Math.max(9, unit * 0.018);
  const usernameSize = Math.max(12, unit * 0.025);
  const idSize = Math.max(8, unit * 0.014);
  const textX = padding + logoBox + gap;
  const textWidth = Math.max(0, width - textX - padding * 2);
  const font = '700 ' + usernameSize + 'px system-ui, sans-serif';
  const idFont = '600 ' + idSize + 'px system-ui, sans-serif';
  ctx.font = font;
  const safeUsername = `@${username || 'qlipzagram'}`;
  const safeId = accountId;
  const contentWidth = Math.max(ctx.measureText(safeUsername).width, (ctx.font = idFont, ctx.measureText(safeId).width), ctx.measureText('QLIPZAGRAM ID').width);
  const boxWidth = Math.min(width - padding * 2, textX + Math.min(textWidth, contentWidth) + padding);
  const boxHeight = Math.max(logoBox, usernameSize * 1.25 + idSize * 2.8) + padding * 2;
  const left = width - boxWidth - padding;
  const top = height - boxHeight - padding;
  const radius = Math.min(logoBox * 0.22, 12);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, .42)';
  ctx.shadowBlur = Math.max(5, unit * 0.012);
  ctx.fillStyle = 'rgba(12, 12, 14, .66)';
  ctx.beginPath();
  ctx.moveTo(left + radius, top);
  ctx.arcTo(left + boxWidth, top, left + boxWidth, top + boxHeight, radius);
  ctx.arcTo(left + boxWidth, top + boxHeight, left, top + boxHeight, radius);
  ctx.arcTo(left, top + boxHeight, left, top, radius);
  ctx.arcTo(left, top, left + boxWidth, top, radius);
  ctx.closePath();
  ctx.fill();
  ctx.shadowColor = 'transparent';

  const logoScale = Math.min(logoBox / logo.width, logoBox / logo.height);
  const logoWidth = logo.width * logoScale;
  const logoHeight = logo.height * logoScale;
  ctx.drawImage(logo, left + padding + (logoBox - logoWidth) / 2, top + padding + (logoBox - logoHeight) / 2, logoWidth, logoHeight);

  const availableTextWidth = Math.max(1, boxWidth - textX - padding);
  const fitText = (text: string, requestedFont: string) => {
    ctx.font = requestedFont;
    if (ctx.measureText(text).width <= availableTextWidth) return text;
    let result = text;
    while (result.length > 4 && ctx.measureText(`${result}…`).width > availableTextWidth) result = result.slice(0, -1);
    return `${result}…`;
  };
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.font = font;
  const fittedUsername = fitText(safeUsername, font);
  ctx.fillText(fittedUsername, left + textX, top + padding + usernameSize * 0.65);
  ctx.font = idFont;
  ctx.fillStyle = 'rgba(255,255,255,.86)';
  ctx.fillText('QLIPZAGRAM ID', left + textX, top + padding + usernameSize * 1.55);
  let accountFontSize = idSize;
  while (accountFontSize > 7 && ctx.measureText(safeId).width > availableTextWidth) {
    accountFontSize = Math.max(7, accountFontSize - 0.5);
    ctx.font = `600 ${accountFontSize}px system-ui, sans-serif`;
  }
  ctx.fillText(safeId, left + textX, top + padding + usernameSize * 1.55 + idSize * 1.35);
  ctx.restore();
  return canvas;
}

async function recordWatermarkedVideo(
  blob: Blob,
  logo: ImageBitmap,
  username: string,
  accountId: string,
  hasAudio: boolean,
  onProgress?: (fraction: number) => void,
) {
  if (typeof MediaRecorder === 'undefined') throw new Error('This browser does not support watermarked video downloads. Try an updated browser.');
  const video = document.createElement('video');
  const sourceUrl = URL.createObjectURL(blob);
  let audioContext: AudioContext | null = null;
  let animationFrame = 0;
  let recorder: MediaRecorder | null = null;
  let combinedStream: MediaStream | null = null;
  try {
    video.preload = 'auto';
    video.playsInline = true;
    video.src = sourceUrl;
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('The original video could not be opened by this browser.'));
      video.load();
    });
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw new Error('The original video has no usable video frames.');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const videoStream = canvas.captureStream(30);
    let audioTracks: MediaStreamTrack[] = [];
    const captureVideoStream = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream;
    try { audioTracks = captureVideoStream?.call(video).getAudioTracks() ?? []; } catch { audioTracks = []; }
    if (!audioTracks.length && typeof AudioContext !== 'undefined') {
      audioContext = new AudioContext();
      await audioContext.resume();
      const mediaSource = audioContext.createMediaElementSource(video);
      const audioDestination = audioContext.createMediaStreamDestination();
      mediaSource.connect(audioDestination);
      audioTracks.push(...audioDestination.stream.getAudioTracks());
    }
    if (hasAudio && !audioTracks.length) throw new Error('This browser cannot preserve the original audio while watermarking this video.');
    combinedStream = new MediaStream([...videoStream.getVideoTracks(), ...audioTracks]);
    const mimeTypes = [
      'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type));
    recorder = mimeType ? new MediaRecorder(combinedStream, { mimeType }) : new MediaRecorder(combinedStream);
    const chunks: BlobPart[] = [];
    const recorded = new Promise<Blob>((resolve, reject) => {
      recorder!.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder!.onerror = () => reject(new Error('The browser could not record the watermarked video.'));
      recorder!.onstop = () => resolve(new Blob(chunks, { type: recorder!.mimeType || mimeType || 'video/webm' }));
      video.onended = () => { if (recorder!.state !== 'inactive') recorder!.stop(); };
    });
    const draw = () => {
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        renderWatermarkedFrame(width, height, (frameContext, frameWidth, frameHeight) => {
          frameContext.drawImage(video, 0, 0, frameWidth, frameHeight);
        }, logo, username, accountId, canvas);
        onProgress?.(video.duration ? Math.min(0.99, video.currentTime / video.duration) : 0);
      }
      if (!video.ended && recorder?.state === 'recording') animationFrame = requestAnimationFrame(draw);
    };
    recorder.start(250);
    video.playbackRate = 1;
    await video.play();
    draw();
    const output = await recorded;
    if (!output.size) throw new Error('The browser did not produce a video file.');
    onProgress?.(1);
    return { blob: output, extension: output.type.includes('mp4') ? 'mp4' : 'webm' };
  } finally {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    combinedStream?.getTracks().forEach(track => track.stop());
    if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => undefined);
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(sourceUrl);
  }
}

export async function watermarkVideo(blob: Blob, creatorUsername: string, creatorId: string, onProgress?: (fraction: number) => void) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  let logo: ImageBitmap | null = null;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('The original video has no video track.');
    const canDecode = await track.canDecode();
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    const audioTrack = await input.getPrimaryAudioTrack();
    const hasAudio = Boolean(audioTrack);
    logo = await loadWatermark();
    if (!canDecode || typeof VideoEncoder === 'undefined') {
      return await recordWatermarkedVideo(blob, logo, creatorUsername, creatorId, hasAudio, onProgress);
    }
    const mp4 = await canEncodeVideo('avc', { width, height }) && (!hasAudio || await canEncodeAudio('aac'));
    const webm = !mp4 && await canEncodeVideo('vp9', { width, height }) && (!hasAudio || await canEncodeAudio('opus'));
    if (!mp4 && !webm) return await recordWatermarkedVideo(blob, logo, creatorUsername, creatorId, hasAudio, onProgress);

    const format = mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat();
    const target = new BufferTarget();
    const output = new Output({ format, target });
    const codec = mp4 ? 'avc' : 'vp9';
    try {
      const conversion = await Conversion.init({
        input,
        output,
        tracks: 'primary',
        video: {
          width,
          height,
          fit: 'contain',
          allowTransformationMetadata: false,
          codec,
          quality: 'very-high',
          forceTranscode: true,
          processedWidth: width,
          processedHeight: height,
          process: sample => drawWatermark(sample, logo!, creatorUsername, creatorId),
        },
        audio: hasAudio ? { codec: mp4 ? 'aac' : 'opus', quality: 'high' } : undefined,
        showWarnings: false,
      });
      if (!conversion.isValid) throw new Error('This video cannot be converted for watermarking.');
      conversion.onProgress = onProgress;
      await conversion.execute();
      if (!target.buffer) throw new Error('The watermarked video could not be created.');
      const type = mp4 ? 'video/mp4' : 'video/webm';
      return { blob: new Blob([target.buffer], { type }), extension: mp4 ? 'mp4' : 'webm' };
    } catch (error) {
      await output.cancel().catch(() => undefined);
      if (typeof MediaRecorder !== 'undefined') {
        return await recordWatermarkedVideo(blob, logo, creatorUsername, creatorId, hasAudio, onProgress);
      }
      throw error;
    }
  } finally {
    logo?.close();
    input.dispose();
  }
}
