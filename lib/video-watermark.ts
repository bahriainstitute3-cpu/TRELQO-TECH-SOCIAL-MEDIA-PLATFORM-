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
  const width = sample.displayWidth;
  const height = sample.displayHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the video watermark.');
  sample.draw(ctx, 0, 0, width, height);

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
  ctx.roundRect(left, top, boxWidth, boxHeight, radius);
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

export async function watermarkVideo(blob: Blob, creatorUsername: string, creatorId: string) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  let logo: ImageBitmap | null = null;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('This video format cannot be watermarked in this browser.');
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    const audioTrack = await input.getPrimaryAudioTrack();
    const hasAudio = Boolean(audioTrack);
    const mp4 = await canEncodeVideo('avc', { width, height }) && (!hasAudio || await canEncodeAudio('aac'));
    const webm = !mp4 && await canEncodeVideo('vp9', { width, height }) && (!hasAudio || await canEncodeAudio('opus'));
    if (!mp4 && !webm) throw new Error('This browser cannot encode a watermarked download with its current video codecs.');

    logo = await loadWatermark();
    const format = mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat();
    const target = new BufferTarget();
    const output = new Output({ format, target });
    const codec = mp4 ? 'avc' : 'vp9';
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
        process: sample => {
          return drawWatermark(sample, logo!, creatorUsername, creatorId);
        },
      },
      audio: hasAudio ? { codec: mp4 ? 'aac' : 'opus', quality: 'high' } : undefined,
      showWarnings: false,
    });
    if (!conversion.isValid) throw new Error('This video cannot be converted for watermarking.');
    await conversion.execute();
    if (!target.buffer) throw new Error('The watermarked video could not be created.');
    const type = mp4 ? 'video/mp4' : 'video/webm';
    return { blob: new Blob([target.buffer], { type }), extension: mp4 ? 'mp4' : 'webm' };
  } finally {
    logo?.close();
    input.dispose();
  }
}
