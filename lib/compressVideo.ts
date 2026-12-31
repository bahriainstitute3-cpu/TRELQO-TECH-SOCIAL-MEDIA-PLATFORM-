import { ALL_FORMATS, BlobSource, BufferTarget, canEncodeAudio, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';

export const MAX_VIDEO_SECONDS = 100;
export type Overlay = { text: string; x: number; y: number; size: number; color: string };
export type VideoEdit = Overlay & { start: number; end: number; mute: boolean; filter: string; crop?: { l: number; t: number; w: number; h: number } };

/** Preview aur export dono mein yehi text draw hota hai. */
export function drawText(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number, o: Overlay) {
  if (!o.text) return;
  const size = Math.round((w * o.size) / 100);
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = size / 8;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = o.color === '#000000' ? '#ffffff' : '#000000';
  ctx.fillStyle = o.color;
  ctx.strokeText(o.text, w * o.x, h * o.y, w * 0.94);
  ctx.fillText(o.text, w * o.x, h * o.y, w * 0.94);
}
export const videoEdits = new WeakMap<File, VideoEdit>();
const MAX_RAW_MB = 500;
const MAX_OUTPUT_MB = 50;

const even = (n: number) => Math.round(n / 2) * 2;

/** Upload se pehle video ko 720p MP4 (lagbhag 2.5 Mbps) mein compress karta hai. */
export async function compressVideo(file: File, onProgress?: (percent: number) => void): Promise<File> {
  if (!file.type.startsWith('video/')) return file;
  if (file.size > MAX_RAW_MB * 1024 * 1024) throw new Error(`Video ${MAX_RAW_MB} MB se choti chunein.`);

  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let result = file;
  const edit = videoEdits.get(file);
  let edited = false;
  try {
    const seconds = edit ? edit.end - edit.start : await input.computeDuration();
    if (seconds > MAX_VIDEO_SECONDS + 0.5) throw new Error(`Video ${MAX_VIDEO_SECONDS} seconds ya us se choti ho.`);

    try {
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      const conversion = await Conversion.init({
        input,
        output,
        showWarnings: false,
        ...(edit ? { trim: { start: edit.start, end: edit.end } } : {}),
        video: async track => {
          const width = await track.getDisplayWidth();
          const height = await track.getDisplayHeight();
          const c = edit?.crop;
          const crop = c ? { left: Math.floor(c.l * width), top: Math.floor(c.t * height), width: Math.floor(c.w * width), height: Math.floor(c.h * height) } : undefined;
          const cw = crop?.width ?? width;
          const ch = crop?.height ?? height;
          const scale = Math.min(1, 1280 / Math.max(cw, ch));
          return {
            ...(crop ? { crop } : {}),
            width: even(cw * scale),
            height: even(ch * scale),
            fit: 'contain' as const,
            codec: 'avc' as const,
            bitrate: 2_500_000,
            forceTranscode: true,
            ...(edit && (edit.text || edit.filter !== 'none') ? {
              process: sample => {
                const canvas = new OffscreenCanvas(sample.displayWidth, sample.displayHeight);
                const ctx = canvas.getContext('2d')!;
                ctx.filter = edit.filter;
                sample.draw(ctx, 0, 0);
                ctx.filter = 'none';
                drawText(ctx, canvas.width, canvas.height, edit);
                return canvas;
              },
            } : {}),
          };
        },
        // Jo browser AAC encode nahi kar sakta (jaise Firefox) wahan awaaz waisi hi copy hoti hai, taake video phir bhi compress ho
        audio: edit?.mute ? { discard: true } : (await canEncodeAudio('aac')) ? { bitrate: 128_000 } : {},
      });
      // agar koi track (jaise awaaz) gir raha ho to original hi rakho
      if (conversion.isValid && conversion.discardedTracks.every(item => item.reason === 'discarded_by_user')) {
        conversion.onProgress = progress => onProgress?.(Math.round(progress * 100));
        await conversion.execute();
        const buffer = output.target.buffer;
        if (buffer && (edit || buffer.byteLength < file.size)) {
          edited = true;
          result = new File([buffer], `${file.name.replace(/\.[^.]+$/, '') || 'video'}.mp4`, { type: 'video/mp4' });
        }
      }
    } catch (error) {
      console.warn('Video compress nahi hui, original use hogi', error);
    }
  } finally {
    input.dispose();
  }
  if (edit && !edited) throw new Error('Is browser mein video edit nahi ho saki. Chrome try karein.');

  if (result.size > MAX_OUTPUT_MB * 1024 * 1024) {
    throw new Error(`Is browser mein video ${MAX_OUTPUT_MB} MB se choti nahi ho saki. Chrome try karein.`);
  }
  return result;
}
