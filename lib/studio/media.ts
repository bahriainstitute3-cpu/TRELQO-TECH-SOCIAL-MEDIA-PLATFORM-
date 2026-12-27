import {
  ALL_FORMATS, AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input,
  Mp4OutputFormat, Output, WebMOutputFormat, canEncodeAudio, canEncodeVideo,
} from 'mediabunny';
import { renderFrame } from './render';
import { Asset, AssetKind, MAX_FILE_BYTES, MAX_SECONDS, Project, placeClips, totalDuration, videoBitrate } from './timeline';

export type Blobs = Map<string, Blob>;
export const FRAME = { width: 720, height: 1280, fps: 30 };
const RATE = 48_000;

const openInput = (blob: Blob) => new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });

export async function probe(file: Blob, name: string, kind: AssetKind, id: string): Promise<Asset> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`${name}: files must be 50 MB or smaller.`);
  const base = { id, kind, name, type: file.type, size: file.size, duration: 0, width: 0, height: 0 };
  if (kind === 'image') {
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error(`${name}: this image could not be opened.`); });
    const result = { ...base, width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return result;
  }
  const input = openInput(file);
  try {
    if (kind === 'audio') {
      const track = await input.getPrimaryAudioTrack();
      if (!track || !(await track.canDecode())) throw new Error(`${name}: this audio format is not supported by your browser.`);
      return { ...base, duration: await input.computeDuration() };
    }
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error(`${name}: this video format is not supported by your browser.`);
    return { ...base, duration: await track.computeDuration(), width: await track.getDisplayWidth(), height: await track.getDisplayHeight() };
  } finally {
    input.dispose();
  }
}

/** Adds one stretch of a file's audio to the offline mix. */
async function scheduleAudio(context: OfflineAudioContext, blob: Blob, from: number, to: number, at: number, volume: number) {
  if (volume <= 0 || to <= from) return;
  const input = openInput(blob);
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return;
    const gain = context.createGain();
    gain.gain.value = volume;
    gain.connect(context.destination);
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(from, to)) {
      const skip = Math.max(0, from - timestamp);
      const length = Math.min(buffer.duration - skip, to - timestamp - skip);
      if (length <= 0) continue;
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(gain);
      node.start(Math.max(0, at + timestamp + skip - from), skip, length);
    }
  } finally {
    input.dispose();
  }
}

/** Original audio + looping music + voiceovers, as one buffer. Preview and export both play this. */
export async function mixAudio(project: Project, blobs: Blobs): Promise<AudioBuffer | null> {
  const duration = totalDuration(project.clips);
  if (project.mode !== 'video' || duration <= 0) return null;
  const context = new OfflineAudioContext(2, Math.ceil(duration * RATE), RATE);
  const blob = (id: string) => {
    const found = blobs.get(id);
    if (!found) throw new Error('A media file is missing from this project.');
    return found;
  };
  for (const { clip, start } of placeClips(project.clips)) {
    await scheduleAudio(context, blob(clip.assetId), clip.in, clip.out, start, clip.volume * project.originalVolume);
  }
  if (project.music) {
    const asset = project.assets.find(item => item.id === project.music!.assetId);
    if (asset && asset.duration > 0.05) {
      for (let at = 0; at < duration; at += asset.duration) {
        await scheduleAudio(context, blob(asset.id), 0, Math.min(asset.duration, duration - at), at, project.music.volume);
      }
    }
  }
  for (const voice of project.voiceovers) {
    if (voice.start >= duration) continue;
    await scheduleAudio(context, blob(voice.assetId), 0, Math.min(voice.duration, duration - voice.start), voice.start, voice.volume);
  }
  return context.startRendering();
}

export type Exported = { blob: Blob; extension: string; type: string; thumbnail: Blob | null; duration: number };

const canvasBlob = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob>((resolve, reject) =>
  canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not create the image.')), type, 0.9));

export async function exportProject(project: Project, blobs: Blobs, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<Exported> {
  const canvas = document.createElement('canvas');
  canvas.width = FRAME.width;
  canvas.height = FRAME.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot draw the export.');

  if (project.mode === 'photo') {
    const source = project.photoAssetId ? blobs.get(project.photoAssetId) : undefined;
    if (!source) throw new Error('Select a photo first.');
    const bitmap = await createImageBitmap(source);
    renderFrame(ctx, bitmap, project, 0);
    bitmap.close();
    const blob = await canvasBlob(canvas, 'image/jpeg');
    return { blob, extension: 'jpg', type: 'image/jpeg', thumbnail: null, duration: 0 };
  }

  const duration = totalDuration(project.clips);
  if (!project.clips.length) throw new Error('Add at least one video.');
  if (duration > MAX_SECONDS) throw new Error(`Videos can be up to ${MAX_SECONDS / 60} minutes. Trim some clips.`);
  if (typeof VideoEncoder === 'undefined') throw new Error('This browser cannot export video. Update it, or use a recent Chrome or Safari.');

  const audio = await mixAudio(project, blobs);
  const size = { width: FRAME.width, height: FRAME.height };
  const mp4 = await canEncodeVideo('avc', size) && (!audio || await canEncodeAudio('aac'));
  const videoCodec = mp4 ? 'avc' : (await canEncodeVideo('vp9', size) ? 'vp9' : 'vp8');
  const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: videoCodec, bitrate: videoBitrate(duration) });
  output.addVideoTrack(video, { frameRate: FRAME.fps });
  const sound = audio ? new AudioBufferSource({ codec: mp4 ? 'aac' : 'opus', bitrate: 128_000 }) : null;
  if (sound) output.addAudioTrack(sound);
  await output.start();

  let thumbnail: Blob | null = null;
  try {
    if (sound && audio) { await sound.add(audio); sound.close(); }
    const totalFrames = Math.max(1, Math.round(duration * FRAME.fps));
    const placed = placeClips(project.clips);
    let frame = 0;
    for (const [index, { clip, start, end }] of placed.entries()) {
      const lastFrame = index === placed.length - 1 ? totalFrames : Math.round(end * FRAME.fps);
      const times: number[] = [];
      for (let n = frame; n < lastFrame; n += 1) times.push(Math.min(clip.out - 0.001, clip.in + Math.max(0, n / FRAME.fps - start)));
      const input = openInput(blobs.get(clip.assetId)!);
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track) throw new Error('A video clip could not be read.');
        const first = await track.getFirstTimestamp();
        const sink = new CanvasSink(track, { poolSize: 1 });
        for await (const wrapped of sink.canvasesAtTimestamps(times.map(time => time + first))) {
          if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError');
          const time = frame / FRAME.fps;
          renderFrame(ctx, wrapped?.canvas as HTMLCanvasElement ?? null, project, time);
          if (frame === 0) thumbnail = await canvasBlob(canvas, 'image/jpeg');
          await video.add(time, 1 / FRAME.fps);
          frame += 1;
          if (frame % 5 === 0) onProgress(frame / totalFrames);
        }
      } finally {
        input.dispose();
      }
    }
    video.close();
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => undefined);
    throw error;
  }
  const buffer = output.target.buffer;
  if (!buffer) throw new Error('Export produced no file.');
  if (buffer.byteLength > MAX_FILE_BYTES) throw new Error('The exported video is over 50 MB. Trim it and try again.');
  onProgress(1);
  const type = mp4 ? 'video/mp4' : 'video/webm';
  return { blob: new Blob([buffer], { type }), extension: mp4 ? 'mp4' : 'webm', type, thumbnail, duration };
}
