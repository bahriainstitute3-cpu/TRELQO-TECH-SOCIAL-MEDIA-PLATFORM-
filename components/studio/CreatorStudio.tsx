'use client';

import { DailyLimit, CollabPicker, inviteCollaborators, MentionField } from '../Social';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DraftRow, Target, Upload, deleteDraft, listDrafts, loadDraftMedia, publish, saveDraft } from '../../lib/studio/cloud';
import { Blobs, Exported, FRAME, exportProject, mixAudio, probe } from '../../lib/studio/media';
import { renderFrame } from '../../lib/studio/render';
import {
  Asset, AssetKind, FilterName, Overlay, Project, canMerge, clipLength, emptyProject, mergeWithNext, moveClip, placeClips,
  sourceAt, splitAt, totalDuration, trimClip,
} from '../../lib/studio/timeline';
import './studio.css';

const newId = () => crypto.randomUUID();
const STICKERS = ['😀', '😍', '🔥', '🎉', '❤️', '⭐', '👍', '✨'];
const FILTERS: FilterName[] = ['none', 'mono', 'sepia', 'warm', 'cool', 'vivid'];
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
const reason = (error: unknown) => error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);

type Props = {
  db: SupabaseClient; userId: string; upload: Upload; onClose: () => void;
  onPublished: (target: Target, table: 'posts' | 'stories', row: Record<string, unknown>) => void | Promise<void>;
};

export default function CreatorStudio({ db, userId, upload, onClose, onPublished }: Props) {
  const [project, setProject] = useState<Project>(emptyProject);
  const [selectedClip, setSelectedClip] = useState('');
  const [selectedOverlay, setSelectedOverlay] = useState('');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [exported, setExported] = useState<{ file: Exported; url: string } | null>(null);
  const [target, setTarget] = useState<Target>('reel');
  const [failed, setFailed] = useState(false);
  const [media, setMedia] = useState(0);
  const [tool, setTool] = useState('edit');
  const [collab, setCollab] = useState('');
  const [zoom, setZoom] = useState(40);
  const dragClip = useRef('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const blobs = useRef<Blobs>(new Map());
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const photo = useRef<{ id: string; bitmap: ImageBitmap } | null>(null);
  const draftId = useRef(newId());
  const uploaded = useRef(new Set<string>());
  const publishId = useRef(newId());
  const abort = useRef<AbortController | null>(null);
  const audio = useRef<{ context: AudioContext; node: AudioBufferSourceNode | null } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const projectRef = useRef(project);
  const timeRef = useRef(time);
  const stopRef = useRef<() => void>(() => undefined);
  const dirty = useRef(false);
  projectRef.current = project;
  timeRef.current = time;
  const duration = totalDuration(project.clips);

  // Any edit invalidates the exported file, so publish can never send a stale one.
  const edit = useCallback((change: Partial<Project> | ((current: Project) => Project)) => {
    stopRef.current();
    dirty.current = true;
    setProject(current => typeof change === 'function' ? change(current) : { ...current, ...change });
    setExported(null);
    setFailed(false);
    publishId.current = newId();
  }, []);

  const videoFor = useCallback((assetId: string) => {
    let video = videos.current.get(assetId);
    const blob = blobs.current.get(assetId);
    if (!video && blob) {
      video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = URL.createObjectURL(blob);
      video.addEventListener('loadeddata', () => setMedia(value => value + 1));
      video.addEventListener('seeked', () => setMedia(value => value + 1));
      videos.current.set(assetId, video);
    }
    return video ?? null;
  }, []);

  const draw = useCallback((at: number) => {
    const ctx = canvasRef.current?.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const current = projectRef.current;
    if (current.mode === 'photo') {
      renderFrame(ctx, photo.current?.id === current.photoAssetId ? photo.current.bitmap : null, current, 0);
      return;
    }
    const hit = sourceAt(current.clips, at);
    const video = hit ? videoFor(hit.clip.assetId) : null;
    renderFrame(ctx, video && video.readyState >= 2 ? video : null, current, at);
  }, [videoFor]);

  // Still preview: seek the right source, then draw.
  useEffect(() => {
    if (playing) return;
    if (project.mode === 'video') {
      const hit = sourceAt(project.clips, time);
      const video = hit ? videoFor(hit.clip.assetId) : null;
      if (hit && video && Math.abs(video.currentTime - hit.sourceTime) > 0.02) video.currentTime = hit.sourceTime;
    }
    draw(time);
  }, [project, time, playing, media, draw, videoFor]);

  useEffect(() => {
    let cancelled = false;
    const id = project.photoAssetId;
    const blob = id ? blobs.current.get(id) : undefined;
    if (project.mode !== 'photo' || !id || !blob || photo.current?.id === id) return;
    void createImageBitmap(blob).then(bitmap => {
      if (cancelled) return bitmap.close();
      photo.current?.bitmap.close();
      photo.current = { id, bitmap };
      setMedia(value => value + 1);
    });
    return () => { cancelled = true; };
  }, [project.mode, project.photoAssetId]);

  const stop = useCallback(() => {
    if (audio.current?.node) { try { audio.current.node.stop(); } catch { /* already stopped */ } audio.current.node = null; }
    videos.current.forEach(video => video.pause());
    setPlaying(false);
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);
  stopRef.current = stop;

  // Playback is clocked by the audio context; video elements follow it.
  const play = useCallback(async (from: number, silent = false) => {
    stop();
    const current = projectRef.current;
    const total = totalDuration(current.clips);
    if (!total) return;
    const context = audio.current?.context ?? new AudioContext();
    audio.current = { context, node: null };
    await context.resume();
    const mixed = silent ? null : await mixAudio(current, blobs.current);
    const start = from >= total - 0.05 ? 0 : from;
    const node = context.createBufferSource();
    node.buffer = mixed ?? context.createBuffer(1, Math.ceil(total * context.sampleRate), context.sampleRate);
    node.connect(context.destination);
    const startedAt = context.currentTime;
    node.start(0, start);
    audio.current.node = node;
    setPlaying(true);
    const tick = () => {
      if (audio.current?.node !== node) return;
      const at = start + context.currentTime - startedAt;
      if (at >= total) { setTime(total); stop(); return; }
      const hit = sourceAt(projectRef.current.clips, at);
      if (hit) {
        const video = videoFor(hit.clip.assetId);
        videos.current.forEach(other => { if (other !== video) other.pause(); });
        if (video) {
          if (Math.abs(video.currentTime - hit.sourceTime) > 0.2) video.currentTime = hit.sourceTime;
          if (video.paused) void video.play().catch(() => undefined);
        }
      }
      draw(at);
      setTime(at);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [draw, stop, videoFor]);

  const refreshDrafts = useCallback(() => listDrafts(db, userId).then(setDrafts).catch(error => setStatus(`Drafts could not be loaded: ${reason(error)}`)), [db, userId]);
  useEffect(() => { void refreshDrafts(); }, [refreshDrafts]);

  const releaseMedia = useCallback(() => {
    videos.current.forEach(video => { video.pause(); URL.revokeObjectURL(video.src); video.removeAttribute('src'); video.load(); });
    videos.current.clear();
    photo.current?.bitmap.close();
    photo.current = null;
  }, []);
  useEffect(() => () => {
    stopRef.current();
    abort.current?.abort();
    releaseMedia();
    void audio.current?.context.close();
    audio.current = null;
  }, [releaseMedia]);
  useEffect(() => () => { if (exported) URL.revokeObjectURL(exported.url); }, [exported]);

  async function run(label: string, task: () => Promise<void>) {
    setBusy(true);
    setStatus(label);
    try { await task(); }
    catch (error) { setStatus(reason(error)); }
    finally { setBusy(false); }
  }

  async function addFiles(event: ChangeEvent<HTMLInputElement>, kind: AssetKind, use: 'clips' | 'photo' | 'music') {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;
    await run('Reading files…', async () => {
      const added: Asset[] = [];
      const problems: string[] = [];
      for (const file of files) {
        const id = newId();
        try {
          const asset = await probe(file, file.name, kind, id);
          blobs.current.set(id, file);
          added.push(asset);
        } catch (error) { problems.push(reason(error)); }
      }
      if (added.length) {
        edit(current => {
          const next = { ...current, assets: [...current.assets, ...added] };
          if (use === 'clips') return { ...next, mode: 'video', clips: [...current.clips, ...added.map(asset => ({ id: newId(), assetId: asset.id, in: 0, out: asset.duration, volume: 1 }))] };
          if (use === 'photo') return { ...next, mode: 'photo', photoAssetId: added[0].id };
          return { ...next, music: { assetId: added[0].id, volume: 0.5 } };
        });
        if (use === 'photo') setTarget('post');
      }
      setStatus(problems.join(' '));
    });
  }

  async function toggleRecording() {
    if (recording) { recorder.current?.stop(); stop(); return; }
    if (!duration) return setStatus('Add a video before recording a voiceover.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const media = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const startAt = timeRef.current >= duration - 0.05 ? 0 : timeRef.current;
      media.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      media.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        recorder.current = null;
        setRecording(false);
        stopRef.current();
        const blob = new Blob(chunks, { type: (media.mimeType || 'audio/webm').split(';')[0] });
        const id = newId();
        void probe(blob, 'Voiceover', 'audio', id).then(asset => {
          blobs.current.set(id, blob);
          edit(current => ({ ...current, assets: [...current.assets, asset], voiceovers: [...current.voiceovers, { id: newId(), assetId: id, start: startAt, duration: asset.duration, volume: 1 }] }));
          setStatus('Voiceover added.');
        }).catch(error => setStatus(reason(error)));
      };
      await play(startAt, true); // silent playback avoids the mic picking up the mix
      recorder.current = media;
      media.start();
      setRecording(true);
      setStatus('Recording… press Stop when done.');
    } catch (error) {
      setStatus(`Microphone unavailable: ${reason(error)}`);
    }
  }

  function addOverlay(type: Overlay['type'], text: string) {
    const overlay: Overlay = { id: newId(), type, text, x: 0.5, y: type === 'text' ? 0.75 : 0.35, size: type === 'text' ? 0.08 : 0.18, color: '#ffffff', start: 0, end: duration || 1 };
    edit(current => ({ ...current, overlays: [...current.overlays, overlay] }));
    setSelectedOverlay(overlay.id);
  }
  const updateOverlay = (patch: Partial<Overlay>) => edit(current => ({ ...current, overlays: current.overlays.map(item => item.id === selectedOverlay ? { ...item, ...patch } : item) }));

  function dragOverlay(event: PointerEvent<HTMLCanvasElement>) {
    if (!selectedOverlay || (event.type === 'pointermove' && !event.currentTarget.hasPointerCapture(event.pointerId))) return;
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId);
    const box = event.currentTarget.getBoundingClientRect();
    updateOverlay({ x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)) });
  }

  const doExport = () => run('Exporting… keep this tab open.', async () => {
    stop();
    abort.current = new AbortController();
    const file = await exportProject(projectRef.current, blobs.current, fraction => setStatus(`Exporting ${Math.round(fraction * 100)}%…`), abort.current.signal);
    setExported({ file, url: URL.createObjectURL(file.blob) });
    setStatus('Export ready. Check it, then publish.');
  });

  const doSave = () => run('Saving draft…', async () => {
    await saveDraft(db, userId, draftId.current, projectRef.current, blobs.current, uploaded.current, setStatus);
    dirty.current = false;
    await refreshDrafts();
    setStatus('Draft saved.');
  });

  const openDraft = (draft: DraftRow) => run('Opening draft…', async () => {
    if (dirty.current && !window.confirm('Discard unsaved changes?')) return setStatus('');
    stop();
    const loaded = await loadDraftMedia(db, draft);
    releaseMedia();
    blobs.current = loaded;
    draftId.current = draft.id;
    uploaded.current = new Set(draft.project.assets.map(asset => `${draft.id}/${asset.id}`));
    edit({ ...emptyProject(), ...draft.project });
    dirty.current = false;
    setTarget(draft.project.mode === 'photo' ? 'post' : 'reel');
    setTime(0);
    setStatus('Draft opened.');
  });

  const doPublish = () => run('Uploading…', async () => {
    if (!exported) return;
    if (target !== 'story' && !project.caption.trim()) throw new Error('Add a caption before publishing.');
    setFailed(false);
    try {
      const result = await publish({ db, owner: userId, publishId: publishId.current, target, project, file: exported.file, upload, onProgress: percent => setStatus(`Uploading ${percent}%…`) });
      const inviteError = target !== 'story' ? await inviteCollaborators(db, (result.row as { id: string }).id, collab) : null;
      if (inviteError) window.alert(`Published, but a collab invite failed: ${inviteError}`);
      await onPublished(target, result.table, result.row);
    } catch (error) {
      setFailed(true);
      throw new Error(`Upload failed: ${reason(error)}. Your export is kept — press Retry.`);
    }
    dirty.current = false;
    onClose();
  });

  const clip = project.clips.find(item => item.id === selectedClip);
  const clipAsset = project.assets.find(item => item.id === clip?.assetId);
  const clipIndex = project.clips.findIndex(item => item.id === selectedClip);
  const overlay = project.overlays.find(item => item.id === selectedOverlay);
  const range = (label: string, value: number, min: number, max: number, step: number, onChange: (value: number) => void) => (
    <label className="studio-range">{label}<input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={event => onChange(Number(event.target.value))} /></label>
  );
  const picker = (label: string, accept: string, multiple: boolean, kind: AssetKind, use: 'clips' | 'photo' | 'music') => (
    <label className="studio-button">{label}<input type="file" aria-label={label} accept={accept} multiple={multiple} disabled={busy || recording} onChange={event => void addFiles(event, kind, use)} /></label>
  );

  const video = project.mode === 'video';
  const tools = [['edit', '✂️', 'Edit'], ['audio', '🎵', 'Audio'], ['text', '🔤', 'Text'], ['look', '🎨', 'Filters'], ['publish', '🚀', 'Publish']];
  const panel = (name: string, content: React.ReactNode) => tool === name && <fieldset disabled={busy || (recording && name !== 'audio')}>{content}</fieldset>;
  const block = (left: number, width: number) => ({ left: left * zoom, width: Math.max(24, width * zoom) });

  return (
    <div className="studio" role="dialog" aria-modal="true" aria-label="Creator Studio">
      <header>
        <button type="button" className="studio-button" aria-label="Close" onClick={() => { if (!dirty.current || window.confirm('Close without saving your changes?')) onClose(); }}>✕</button>
        <strong>Creator Studio</strong>
        <button type="button" className="studio-button" onClick={() => void doSave()} disabled={busy || recording || (!project.clips.length && !project.photoAssetId)}>Save draft</button>
        <button type="button" className="studio-button primary" onClick={() => setTool('publish')}>Next</button>
      </header>
      <p className="studio-status" role="status">{status}</p>
      <div className="studio-stage">
        <canvas ref={canvasRef} width={FRAME.width / 2} height={FRAME.height / 2} onPointerDown={dragOverlay} onPointerMove={dragOverlay} />
      </div>
      <div className="studio-bar">
        {picker('+ Videos', 'video/mp4,video/webm,video/quicktime', true, 'video', 'clips')}
        {picker('+ Photo', 'image/jpeg,image/png,image/webp,image/gif', false, 'image', 'photo')}
        <button type="button" className="studio-button" aria-label={playing ? 'Pause' : 'Play'} disabled={!duration || recording} onClick={() => playing ? stop() : void play(time >= duration ? 0 : time).catch(error => setStatus(reason(error)))}>{playing ? '❚❚' : '▶'}</button>
        <span>{clock(Math.min(time, duration))} / {clock(duration)}</span>
        <input type="range" aria-label="Timeline zoom" min={15} max={120} value={zoom} onChange={event => setZoom(Number(event.target.value))} />
      </div>
      {video && duration > 0 && <div className="studio-timeline">
        <div className="studio-tracks" style={{ width: duration * zoom }} onClick={event => { stop(); setTime(Math.min(duration, Math.max(0, (event.clientX - event.currentTarget.getBoundingClientRect().left) / zoom))); }}>
          <i className="studio-head" style={{ left: Math.min(time, duration) * zoom }} />
          <div className="studio-track video">
            {placeClips(project.clips).map(({ clip: item, start }, index) => <button type="button" key={item.id} draggable aria-pressed={item.id === selectedClip} style={block(start, clipLength(item))}
              onClick={() => { setSelectedClip(item.id); setTool('edit'); }}
              onDragStart={() => { dragClip.current = item.id; }}
              onDragOver={event => event.preventDefault()}
              onDrop={() => edit(current => {
                const clips = [...current.clips];
                const from = clips.findIndex(c => c.id === dragClip.current);
                if (from < 0) return current;
                clips.splice(index, 0, ...clips.splice(from, 1));
                return { ...current, clips };
              })}>{index + 1}. {project.assets.find(asset => asset.id === item.assetId)?.name}</button>)}
          </div>
          <div className="studio-track text">
            {project.overlays.map(item => <button type="button" key={item.id} aria-pressed={item.id === selectedOverlay} style={block(item.start, Math.min(item.end, duration) - item.start)} onClick={() => { setSelectedOverlay(item.id); setTool('text'); }}>{item.text}</button>)}
          </div>
          <div className="studio-track audio">
            {project.music && <button type="button" style={block(0, duration)} onClick={() => setTool('audio')}>♪ Music</button>}
          </div>
          <div className="studio-track audio">
            {project.voiceovers.map(voice => <button type="button" key={voice.id} style={block(voice.start, voice.duration)} onClick={() => setTool('audio')}>🎙 Voice</button>)}
          </div>
        </div>
      </div>}
      <section className="studio-tools">
        {panel('edit', <>
          {!video || !project.clips.length ? <p>Add videos to start editing.</p> : <div className="studio-row">
              <button type="button" className="studio-button" onClick={() => edit(current => ({ ...current, clips: splitAt(current.clips, timeRef.current, newId) }))}>Split at playhead</button>
              {clip && <>
                <button type="button" className="studio-button" disabled={!canMerge(clip, project.clips[clipIndex + 1])} onClick={() => edit(current => ({ ...current, clips: mergeWithNext(current.clips, clip.id) }))}>Merge with next</button>
                <button type="button" className="studio-button" disabled={clipIndex === 0} onClick={() => edit(current => ({ ...current, clips: moveClip(current.clips, clip.id, -1) }))}>Move earlier</button>
                <button type="button" className="studio-button" disabled={clipIndex === project.clips.length - 1} onClick={() => edit(current => ({ ...current, clips: moveClip(current.clips, clip.id, 1) }))}>Move later</button>
                <button type="button" className="studio-button" onClick={() => { edit(current => ({ ...current, clips: current.clips.filter(item => item.id !== clip.id) })); setTime(0); }}>Remove</button>
              </>}
              {clip && <button type="button" className="studio-button" onClick={() => edit(current => {
                const clips = [...current.clips];
                clips.splice(clipIndex + 1, 0, { ...clip, id: newId() });
                return { ...current, clips };
              })}>Duplicate</button>}
          </div>}
            {clip && clipAsset && <>
              {range('Trim start', clip.in, 0, clipAsset.duration, 0.05, value => edit(current => ({ ...current, clips: trimClip(current.clips, clip.id, value, clip.out, clipAsset.duration) })))}
              {range('Trim end', clip.out, 0, clipAsset.duration, 0.05, value => edit(current => ({ ...current, clips: trimClip(current.clips, clip.id, clip.in, value, clipAsset.duration) })))}
              {range('Clip volume', clip.volume, 0, 1, 0.05, value => edit(current => ({ ...current, clips: current.clips.map(item => item.id === clip.id ? { ...item, volume: value } : item) })))}
            </>}
        </>)}
        {panel('audio', <>
          {!video || !project.clips.length ? <p>Add a video first.</p> : <>
            <div className="studio-row">
              {picker('Add music', 'audio/*', false, 'audio', 'music')}
              <button type="button" className="studio-button" onClick={() => void toggleRecording()}>{recording ? 'Stop recording' : 'Record voiceover'}</button>
            </div>
            {range('Original volume', project.originalVolume, 0, 1, 0.05, originalVolume => edit({ originalVolume }))}
            {project.music && <>
              {range('Music volume', project.music.volume, 0, 1, 0.05, volume => edit(current => ({ ...current, music: current.music && { ...current.music, volume } })))}
              <button type="button" className="studio-button" onClick={() => edit({ music: null })}>Remove music</button>
            </>}
            {project.voiceovers.map((voice, index) => <div className="studio-row" key={voice.id}>
              <span>Voiceover {index + 1} at {clock(voice.start)} ({clock(voice.duration)})</span>
              <button type="button" className="studio-button" onClick={() => edit(current => ({ ...current, voiceovers: current.voiceovers.filter(item => item.id !== voice.id) }))}>Delete</button>
            </div>)}
          </>}
        </>)}
        {panel('text', <>
            <div className="studio-row">
              <button type="button" className="studio-button" onClick={() => addOverlay('text', 'Your text')}>Add text</button>
              {STICKERS.map(sticker => <button type="button" key={sticker} className="studio-button" aria-label={`Sticker ${sticker}`} onClick={() => addOverlay('sticker', sticker)}>{sticker}</button>)}
            </div>
            {project.overlays.length > 0 && <select aria-label="Selected layer" value={selectedOverlay} onChange={event => setSelectedOverlay(event.target.value)}>
              <option value="">Choose a layer to edit, then drag it on the preview</option>
              {project.overlays.map(item => <option key={item.id} value={item.id}>{item.type}: {item.text}</option>)}
            </select>}
            {overlay && <>
              {overlay.type === 'text' && <div className="studio-row"><textarea aria-label="Layer text" value={overlay.text} maxLength={120} onChange={event => updateOverlay({ text: event.target.value })} /><input type="color" aria-label="Text colour" value={overlay.color} onChange={event => updateOverlay({ color: event.target.value })} /></div>}
              {range('Layer size', overlay.size, 0.03, 0.4, 0.01, size => updateOverlay({ size }))}
              {project.mode === 'video' && range('Shows from', overlay.start, 0, duration, 0.1, start => updateOverlay({ start: Math.min(start, overlay.end - 0.1) }))}
              {project.mode === 'video' && range('Shows until', Math.min(overlay.end, duration), 0, duration, 0.1, end => updateOverlay({ end: Math.max(end, overlay.start + 0.1) }))}
              <button type="button" className="studio-button" onClick={() => edit(current => ({ ...current, overlays: current.overlays.filter(item => item.id !== overlay.id) }))}>Delete layer</button>
            </>}
        </>)}
        {panel('look', <>
            <div className="studio-row">
              <select aria-label="Filter" value={project.filter} onChange={event => edit({ filter: event.target.value as FilterName })}>{FILTERS.map(name => <option key={name}>{name}</option>)}</select>
              <button type="button" className="studio-button" onClick={() => edit({ rotate: ((project.rotate + 90) % 360) as Project['rotate'] })}>Rotate</button>
              <button type="button" className="studio-button" onClick={() => edit({ fit: project.fit === 'cover' ? 'contain' : 'cover' })}>{project.fit === 'cover' ? 'Show whole frame' : 'Fill frame'}</button>
            </div>
            {range('Brightness', project.brightness, -0.4, 0.4, 0.02, brightness => edit({ brightness }))}
            {range('Contrast', project.contrast, 0.5, 1.5, 0.05, contrast => edit({ contrast }))}
            {range('Saturation', project.saturation, 0, 2, 0.05, saturation => edit({ saturation }))}
            {range('Zoom', project.zoom, 1, 3, 0.05, zoom => edit({ zoom }))}
            {range('Move left and right', project.panX, -0.5, 0.5, 0.01, panX => edit({ panX }))}
            {range('Move up and down', project.panY, -0.5, 0.5, 0.01, panY => edit({ panY }))}
        </>)}
        {panel('publish', <>
            <MentionField db={db} multiline aria-label="Caption" placeholder="Write a caption…" maxLength={2200} value={project.caption} onChange={(event: any) => { const caption = event.target.value; dirty.current = true; setProject(current => ({ ...current, caption })); }} />
            {target !== 'story' && <DailyLimit db={db} kind="media_post" />}
            {target !== 'story' && <CollabPicker db={db} onChange={setCollab} />}
            <div className="studio-row">
              <select aria-label="Publish to" value={target} onChange={event => { setTarget(event.target.value as Target); publishId.current = newId(); setFailed(false); }}>
                <option value="post">Post</option>
                {project.mode === 'video' && <option value="reel">Reel</option>}
                <option value="story">Story (24 hours)</option>
              </select>
              {target !== 'story' && <select aria-label="Who can see it" value={project.visibility} onChange={event => { const visibility = event.target.value as Project['visibility']; setProject(current => ({ ...current, visibility })); }}>
                <option value="public">Public</option><option value="private">Followers</option><option value="only_me">Only me</option>
              </select>}
              {target !== 'story' && <label><input type="checkbox" checked={project.allowDownload !== false} onChange={event => { const allowDownload = event.target.checked; dirty.current = true; setProject(current => ({ ...current, allowDownload })); }} /> Allow downloads</label>}
              <button type="button" className="studio-button" onClick={() => void doExport()} disabled={!project.clips.length && !project.photoAssetId}>Export</button>
              <button type="button" className="studio-button primary" onClick={() => void doPublish()} disabled={!exported}>{failed ? 'Retry upload' : 'Publish'}</button>
            </div>
          <div className="studio-row">
              {drafts.length > 0 && <select aria-label="Open draft" value="" onChange={event => { const draft = drafts.find(item => item.id === event.target.value); if (draft) void openDraft(draft); }}>
                <option value="">Open draft ({drafts.length})</option>
                {drafts.map(draft => <option key={draft.id} value={draft.id}>{draft.title} · {new Date(draft.updated_at).toLocaleString()}</option>)}
              </select>}
              {drafts.some(draft => draft.id === draftId.current) && <button type="button" className="studio-button" onClick={() => {
                const draft = drafts.find(item => item.id === draftId.current);
                if (draft && window.confirm('Delete this saved draft?')) void run('Deleting draft…', async () => { await deleteDraft(db, draft); uploaded.current.clear(); draftId.current = newId(); dirty.current = true; await refreshDrafts(); setStatus('Draft deleted.'); });
              }}>Delete draft</button>}
          </div>
        </>)}
          {busy && abort.current && !abort.current.signal.aborted && status.startsWith('Exporting') && <button type="button" className="studio-button" onClick={() => abort.current?.abort()}>Cancel export</button>}
          {exported && (exported.file.type.startsWith('video/')
            ? <video preload="none" className="studio-result" data-testid="export-result" src={exported.url} controls playsInline />
            : <img className="studio-result" data-testid="export-result" src={exported.url} alt="Exported photo" />)}
      </section>
      <nav className="studio-nav">
        {tools.map(([key, icon, label]) => <button type="button" key={key} aria-pressed={tool === key} onClick={() => setTool(key)}><span>{icon}</span>{label}</button>)}
      </nav>
    </div>
  );
}
