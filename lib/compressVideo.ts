import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';

export const MAX_VIDEO_SECONDS = 100;
const MAX_RAW_MB = 500;
const MAX_OUTPUT_MB = 50;

const even = (n: number) => Math.round(n / 2) * 2;

/** Upload se pehle video ko 720p MP4 (lagbhag 2.5 Mbps) mein compress karta hai. */
export async function compressVideo(file: File, onProgress?: (percent: number) => void): Promise<File> {
  if (!file.type.startsWith('video/')) return file;
  if (file.size > MAX_RAW_MB * 1024 * 1024) throw new Error(`Video ${MAX_RAW_MB} MB se choti chunein.`);

  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let result = file;
  try {
    const seconds = await input.computeDuration();
    if (seconds > MAX_VIDEO_SECONDS + 0.5) throw new Error(`Video ${MAX_VIDEO_SECONDS} seconds ya us se choti ho.`);

    try {
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      const conversion = await Conversion.init({
        input,
        output,
        showWarnings: false,
        video: async track => {
          const width = await track.getDisplayWidth();
          const height = await track.getDisplayHeight();
          const scale = Math.min(1, 1280 / Math.max(width, height));
          return {
            width: even(width * scale),
            height: even(height * scale),
            fit: 'contain' as const,
            codec: 'avc' as const,
            bitrate: 2_500_000,
            forceTranscode: true,
          };
        },
        audio: { bitrate: 128_000 },
      });
      // agar koi track (jaise awaaz) gir raha ho to original hi rakho
      if (conversion.isValid && !conversion.discardedTracks.length) {
        conversion.onProgress = progress => onProgress?.(Math.round(progress * 100));
        await conversion.execute();
        const buffer = output.target.buffer;
        if (buffer && buffer.byteLength < file.size) {
          result = new File([buffer], `${file.name.replace(/\.[^.]+$/, '') || 'video'}.mp4`, { type: 'video/mp4' });
        }
      }
    } catch (error) {
      console.warn('Video compress nahi hui, original use hogi', error);
    }
  } finally {
    input.dispose();
  }

  if (result.size > MAX_OUTPUT_MB * 1024 * 1024) {
    throw new Error(`Is browser mein video ${MAX_OUTPUT_MB} MB se choti nahi ho saki. Chrome try karein.`);
  }
  return result;
}
