'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { exportProject, probe, type Blobs } from '../../lib/studio/media';
import { renderFrame } from '../../lib/studio/render';
import { emptyProject, type FilterName, type Overlay, type Project } from '../../lib/studio/timeline';

const FILTERS: FilterName[] = ['none', 'vivid', 'warm', 'cool', 'mono', 'sepia'];
const STICKERS = ['😀', '😍', '🔥', '🎉', '❤️', '⭐', '👍', '✨'];
type Tab = 'Filters' | 'Adjust' | 'Crop' | 'Text' | 'Trim' | 'Music';
type Props = { file: File; allowPhotoMusic: boolean; onClose: () => void; onDone: (file: File, music: File | null) => void };

export default function MediaEditor({ file, allowPhotoMusic, onClose, onDone }: Props) {
  const isVideo = file.type.startsWith('video/');
  const [project, setProject] = useState<Project>(() => ({ ...emptyProject(), mode: isVideo ? 'video' : 'photo', fit: 'cover' }));
  const [tab, setTab] = useState<Tab>('Filters');
  const [ready, setReady] = useState(false);
  const [music, setMusic] = useState<File | null>(null);
  const [musicUrl, setMusicUrl] = useState('');
  const [text, setText] = useState('');
  const [color, setColor] = useState('#ffffff');
  const [selected, setSelected] = useState('');
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Loading…');
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const image = useRef<ImageBitmap | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const blobs = useRef<Blobs>(new Map([['main', file]]));
  const latest = useRef(project);
  const abort = useRef<AbortController | null>(null);
  latest.current = project;
  const clip = project.clips[0];
  const length = project.assets[0]?.duration ?? 0;
  const patch = (change: Partial<Project>) => setProject(current => ({ ...current, ...change }));

  useEffect(() => {
    let dead = false;
    const url = URL.createObjectURL(file);
    (async () => {
      const asset = await probe(file, file.name, isVideo ? 'video' : 'image', 'main');
      if (isVideo) {
        const element = document.createElement('video');
        element.playsInline = true;
        element.preload = 'auto';
        element.src = url;
        video.current = element;
      } else image.current = await createImageBitmap(file);
      if (dead) return;
      setProject(current => ({
        ...current, assets: [asset], photoAssetId: isVideo ? null : 'main',
        clips: isVideo ? [{ id: 'clip', assetId: 'main', in: 0, out: asset.duration, volume: 1 }] : [],
      }));
      setReady(true);
      setStatus('');
    })().catch(error => setStatus(error.message));
    return () => { dead = true; abort.current?.abort(); video.current?.pause(); URL.revokeObjectURL(url); };
  }, [file, isVideo]);

  useEffect(() => {
    const url = music ? URL.createObjectURL(music) : '';
    setMusicUrl(url);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [music]);

  // Preview loop. Half of the export size keeps filters fast on phones.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const ctx = canvas.current?.getContext('2d', { willReadFrequently: true });
      const current = latest.current;
      const element = video.current;
      const part = current.clips[0];
      if (element && part && !element.paused && element.currentTime >= part.out) element.currentTime = part.in;
      if (element) element.volume = current.originalVolume;
      if (audio.current) audio.current.volume = current.music?.volume ?? 0.8;
      if (ctx) renderFrame(ctx, isVideo ? (element && element.readyState >= 2 ? element : null) : image.current, current, element && part ? Math.max(0, element.currentTime - part.in) : 0);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [isVideo]);

  function stop() {
    video.current?.pause();
    audio.current?.pause();
    setPlaying(false);
  }

  function togglePlay() {
    if (playing) return stop();
    if (video.current && clip) video.current.currentTime = clip.in;
    void video.current?.play();
    if (audio.current && musicUrl) { audio.current.currentTime = 0; void audio.current.play(); }
    setPlaying(true);
  }

  function addOverlay(value: string, type: Overlay['type']) {
    if (!value.trim()) return;
    const id = crypto.randomUUID();
    patch({ overlays: [...project.overlays, { id, type, text: value, x: 0.5, y: 0.5, size: type === 'sticker' ? 0.18 : 0.08, color, start: 0, end: 3600 }] });
    setSelected(id);
    setText('');
  }

  const changeSelected = (change: Partial<Overlay>) => patch({ overlays: project.overlays.map(item => item.id === selected ? { ...item, ...change } : item) });

  function drag(event: PointerEvent<HTMLCanvasElement>) {
    if (!selected || !event.buttons) return;
    const box = event.currentTarget.getBoundingClientRect();
    changeSelected({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
  }

  function trim(start: number, end: number) {
    stop();
    patch({ clips: [{ ...clip, in: Math.max(0, Math.min(start, end - 0.5)), out: Math.min(length, Math.max(end, start + 0.5)) }] });
    if (video.current) video.current.currentTime = start !== clip.in ? start : end;
  }

  async function chooseMusic(chosen: File | undefined) {
    if (!chosen) return;
    stop();
    try {
      const asset = await probe(chosen, chosen.name, 'audio', 'music');
      blobs.current.set('music', chosen);
      setMusic(chosen);
      setProject(current => ({ ...current, assets: [current.assets[0], asset], music: { assetId: 'music', volume: 0.8 } }));
      setStatus('');
    } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
  }

  async function done() {
    stop();
    setBusy(true);
    setStatus('Saving…');
    abort.current = new AbortController();
    try {
      const result = await exportProject(project, blobs.current, part => setStatus(`Saving… ${Math.round(part * 100)}%`), abort.current.signal);
      const name = `${file.name.replace(/\.[^.]+$/, '')}-edited.${result.extension}`;
      onDone(new File([result.blob], name, { type: result.type }), isVideo ? null : music);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  }

  const slider = (label: string, value: number, min: number, max: number, change: (value: number) => void) =>
    <label>{label}<input type="range" min={min} max={max} step={0.01} value={value} onChange={event => change(Number(event.target.value))} /></label>;
  const tabs: Tab[] = ['Filters', 'Adjust', 'Crop', 'Text', ...(isVideo ? ['Trim' as Tab] : []), ...(isVideo || allowPhotoMusic ? ['Music' as Tab] : [])];

  return <div className="me" role="dialog" aria-modal="true" aria-label="Media editor">
    <style>{`
      .me{position:fixed;inset:0;z-index:20001;height:100dvh;background:#000;color:#fff;display:flex;flex-direction:column;align-items:center;gap:8px;padding:max(10px,env(safe-area-inset-top)) 0 env(safe-area-inset-bottom)}
      .me header,.me nav,.me section{width:100%;max-width:480px;display:flex;gap:8px;align-items:center;padding:0 12px;box-sizing:border-box;flex-shrink:0}
      .me header{justify-content:space-between}
      .me canvas{flex:1;min-height:0;max-width:100%;aspect-ratio:9/16;touch-action:none;border-radius:14px}
      .me section{flex-wrap:wrap;justify-content:center;max-height:24dvh;overflow:auto}
      .me nav{overflow-x:auto;border-top:1px solid #262626;gap:0}
      .me button,.me .me-file{background:#222;color:#fff;border:0;border-radius:999px;padding:9px 14px;cursor:pointer;white-space:nowrap}
      .me nav button{flex:1;background:none;border-radius:0;color:#999;padding:14px 10px;border-top:2px solid transparent}
      .me nav button[aria-pressed=true]{color:#fff;border-top-color:#fff}
      .me section button[aria-pressed=true],.me .me-main{background:#0095f6}
      .me label{display:flex;gap:8px;align-items:center;width:100%}
      .me input[type=range]{flex:1}
      .me input[type=text]{flex:1;min-width:0;padding:9px;border-radius:8px;border:0;background:#222;color:#fff;font-size:16px}
    `}</style>
    <header>
      <button type="button" onClick={onClose}>Cancel</button>
      <button type="button" onClick={togglePlay} hidden={!isVideo && !music}>{playing ? 'Pause' : 'Play'}</button>
      <button type="button" className="me-main" disabled={!ready || busy} onClick={done}>Next</button>
    </header>
    <canvas ref={canvas} width={360} height={640} onPointerDown={drag} onPointerMove={drag} />
    {status && <p role="status">{status}</p>}
    {musicUrl && <audio ref={audio} src={musicUrl} loop />}
    {ready && !busy && <>
      <section>
        {tab === 'Filters' && FILTERS.map(name => <button type="button" key={name} aria-pressed={project.filter === name} onClick={() => patch({ filter: name })}>{name}</button>)}
        {tab === 'Adjust' && <>
          {slider('Brightness', project.brightness, -0.4, 0.4, brightness => patch({ brightness }))}
          {slider('Contrast', project.contrast, 0.5, 1.6, contrast => patch({ contrast }))}
          {slider('Saturation', project.saturation, 0, 2, saturation => patch({ saturation }))}
        </>}
        {tab === 'Crop' && <>
          <button type="button" onClick={() => patch({ fit: project.fit === 'cover' ? 'contain' : 'cover' })}>{project.fit === 'cover' ? 'Show full' : 'Fill screen'}</button>
          <button type="button" onClick={() => patch({ rotate: ((project.rotate + 90) % 360) as Project['rotate'] })}>Rotate</button>
          {slider('Zoom', project.zoom, 1, 3, zoom => patch({ zoom }))}
          {slider('Left / right', project.panX, -0.5, 0.5, panX => patch({ panX }))}
          {slider('Up / down', project.panY, -0.5, 0.5, panY => patch({ panY }))}
        </>}
        {tab === 'Text' && <>
          <input type="text" value={text} placeholder="Write text" onChange={event => setText(event.target.value)} />
          <input type="color" aria-label="Text colour" value={color} onChange={event => { setColor(event.target.value); changeSelected({ color: event.target.value }); }} />
          <button type="button" onClick={() => addOverlay(text, 'text')}>Add</button>
          {STICKERS.map(item => <button type="button" key={item} onClick={() => addOverlay(item, 'sticker')}>{item}</button>)}
          {project.overlays.map(item => <button type="button" key={item.id} aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>{item.text}</button>)}
          {project.overlays.some(item => item.id === selected) && <>
            {slider('Size', project.overlays.find(item => item.id === selected)!.size, 0.04, 0.4, size => changeSelected({ size }))}
            <button type="button" onClick={() => patch({ overlays: project.overlays.filter(item => item.id !== selected) })}>Delete</button>
          </>}
        </>}
        {tab === 'Trim' && clip && <>
          {slider(`Start ${clip.in.toFixed(1)}s`, clip.in, 0, length, start => trim(start, clip.out))}
          {slider(`End ${clip.out.toFixed(1)}s`, clip.out, 0, length, end => trim(clip.in, end))}
        </>}
        {tab === 'Music' && <>
          <label className="me-file">{music ? music.name : 'Choose a song'}<input type="file" accept="audio/mpeg,audio/mp4,audio/aac,audio/ogg,audio/wav" hidden onChange={event => void chooseMusic(event.target.files?.[0])} /></label>
          {isVideo && project.music && slider('Music volume', project.music.volume, 0, 1, volume => patch({ music: { assetId: 'music', volume } }))}
          {isVideo && slider('Video sound', project.originalVolume, 0, 1, originalVolume => patch({ originalVolume }))}
        </>}
      </section>
      <nav>{tabs.map(name => <button type="button" key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}</nav>
    </>}
  </div>;
}
