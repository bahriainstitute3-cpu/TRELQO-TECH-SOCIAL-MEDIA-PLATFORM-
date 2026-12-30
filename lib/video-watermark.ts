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

  // The logo scales with the frame and is cropped to its artwork, so it stays clearly visible.
  const unit = Math.min(width, height);
  const padding = Math.max(8, unit * 0.03);
  const crop = { x: logo.width * 0.025, y: logo.height * 0.035, width: logo.width * 0.915, height: logo.height * 0.945 };
  const logoWidth = unit * 0.3;
  const logoHeight = logoWidth * crop.height / crop.width;
  const usernameSize = Math.max(12, unit * 0.032);
  const idSize = Math.max(8, unit * 0.017);
  const right = width - padding;
  const idY = height - padding;
  const usernameY = idY - idSize * 1.5;
  const logoTop = usernameY - usernameSize * 1.4 - logoHeight;

  ctx.save();
  // A dark glow keeps the silver logo readable on white or bright footage.
  ctx.shadowColor = 'rgba(0, 0, 0, .85)';
  ctx.shadowBlur = Math.max(6, unit * 0.018);
  ctx.globalAlpha = 0.95;
  ctx.drawImage(logo, crop.x, crop.y, crop.width, crop.height, right - logoWidth, logoTop, logoWidth, logoHeight);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${usernameSize}px system-ui, sans-serif`;
  ctx.fillText(`@${username || 'qlipzagram'}`, right, usernameY, width - padding * 2);
  ctx.font = `600 ${idSize}px system-ui, sans-serif`;
  ctx.fillText(`QLIPZAGRAM ID ${accountId}`, right, idY, width - padding * 2);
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

export async function watermarkImage(blob: Blob, creatorUsername: string, creatorId: string) {
  // Animated GIFs would lose their animation on a canvas, so they are saved unchanged.
  if (blob.type === 'image/gif') return { blob, extension: 'gif' };
  const source = await createImageBitmap(blob);
  let logo: ImageBitmap | null = null;
  try {
    logo = await loadWatermark();
    const canvas = renderWatermarkedFrame(source.width, source.height, (ctx, width, height) => {
      ctx.drawImage(source, 0, 0, width, height);
    }, logo, creatorUsername, creatorId);
    const type = blob.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const output = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.95));
    if (!output) throw new Error('The photo could not be prepared for download.');
    return { blob: output, extension: type === 'image/png' ? 'png' : 'jpg' };
  } finally {
    logo?.close();
    source.close();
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
