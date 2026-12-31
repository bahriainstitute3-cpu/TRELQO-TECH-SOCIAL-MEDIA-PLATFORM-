'use client';
import { PointerEvent, useEffect, useRef, useState } from 'react';
import { drawText, MAX_VIDEO_SECONDS, videoEdits } from '../lib/compressVideo';

const NAMES = ['media', 'video_media', 'camera_media', 'story_media', 'story_camera'];
const FILTERS: Record<string, string> = { Normal: '', Vivid: 'saturate(1.45) contrast(1.1)', Warm: 'sepia(0.3) saturate(1.3)', Cool: 'hue-rotate(15deg) saturate(1.1)', Fade: 'contrast(0.85) brightness(1.1)', Vintage: 'sepia(0.6)', 'B&W': 'grayscale(1)', Noir: 'grayscale(1) contrast(1.4)' };
const RATIOS: Record<string, number> = { Original: 0, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16, '16:9': 16 / 9 };
const COLORS = ['#ffffff', '#000000', '#ffd400', '#ff3b30', '#34c759', '#0a84ff', '#ff2d92'];
const FULL = { l: 0, t: 0, w: 1, h: 1 };
const START = { rotate: 0, flip: false, crop: FULL, filter: 'Normal', brightness: 100, contrast: 100, saturate: 100, text: '', x: 0.5, y: 0.8, size: 7, color: '#ffffff', start: 0, end: 0, mute: false };
type Edit = typeof START;
type Job = { input: HTMLInputElement; files: File[]; done: File[] };

const css = `
.qe{position:fixed;inset:0;z-index:20000;background:#0b0b0d;color:#fff;display:flex;flex-direction:column;height:100dvh}
.qe button{background:#1d1d22;color:#fff;border:1px solid #33333b;border-radius:10px;padding:9px 14px;font:inherit;cursor:pointer;white-space:nowrap}
.qe button[aria-pressed=true],.qe button.qe-go{background:#d4af37;color:#000;border-color:#d4af37;font-weight:700}
.qe button:disabled{opacity:.5}
.qe-top{display:flex;gap:8px;align-items:center;padding:10px 14px;padding-top:max(10px,env(safe-area-inset-top));border-bottom:1px solid #222}
.qe-top b{margin-right:auto}
.qe-body{flex:1;min-height:0;display:flex;flex-direction:column}
.qe-stage{flex:1;min-height:0;position:relative;display:flex;align-items:center;justify-content:center}
.qe-stage canvas{position:absolute;inset:0;margin:auto;max-width:calc(100% - 24px);max-height:calc(100% - 24px);touch-action:none}
.qe-panel{display:flex;flex-direction:column-reverse;border-top:1px solid #222;background:#121216;padding-bottom:env(safe-area-inset-bottom)}
.qe-tabs,.qe-row{display:flex;gap:8px;overflow-x:auto;padding:8px 12px}
.qe-tools{max-height:30dvh;overflow:auto;padding:6px 0}
.qe-tools label{display:block;padding:4px 14px;font-size:13px}
.qe input[type=range]{width:100%;accent-color:#d4af37}
.qe-text{margin:6px 12px;width:calc(100% - 24px);background:#1d1d22;color:#fff;border:1px solid #33333b;border-radius:10px;padding:10px;font-size:16px}
.qe button.qe-dot{width:32px;height:32px;padding:0;border-radius:50%;flex:none}
.qe button.qe-dot[aria-pressed=true]{outline:3px solid #d4af37}
@media(min-width:900px){
.qe-body{flex-direction:row}
.qe-panel{width:360px;flex-direction:column;border-top:0;border-left:1px solid #222}
.qe-tabs,.qe-row{flex-wrap:wrap}
.qe-tools{max-height:none;flex:1}
}`;

export default function QuickEditor() {
  const [job, setJob] = useState<Job | null>(null);
  const [edit, setEdit] = useState<Edit>(START);
  const [tab, setTab] = useState('Filters');
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [media, setMedia] = useState<HTMLImageElement | HTMLVideoElement | null>(null);
  const [note, setNote] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const grab = useRef('move');
  const pinch = useRef({ distance: 0, size: 7 });
  const file = job?.files[job.done.length];
  const isVideo = file?.type.startsWith('video/');
  const set = (patch: Partial<Edit>) => setEdit(old => ({ ...old, ...patch }));
  const filter = [FILTERS[edit.filter], `brightness(${edit.brightness}%) contrast(${edit.contrast}%) saturate(${edit.saturate}%)`].join(' ').trim();
  const plain = edit.filter === 'Normal' && edit.brightness === 100 && edit.contrast === 100 && edit.saturate === 100;

  useEffect(() => {
    const onChange = (event: Event) => {
      const input = event.target as HTMLInputElement;
      if (input?.type !== 'file' || !NAMES.includes(input.name) || input.dataset.edited) return;
      const files = Array.from(input.files ?? []);
      if (!files.length || files.length > 10 || files.some(f => f.type === 'image/gif' || (files.length > 1 && f.type.startsWith('video/')))) return;
      event.stopPropagation();
      setJob({ input, files, done: [] });
    };
    window.addEventListener('change', onChange, true);
    return () => window.removeEventListener('change', onChange, true);
  }, []);

  useEffect(() => {
    if (!file) return;
    setEdit(START); setMedia(null); setDuration(0); setPlaying(false); setNote('');
    setTab(file.type.startsWith('video/') ? 'Trim' : 'Filters');
    const url = URL.createObjectURL(file);
    let video: HTMLVideoElement | null = null;
    if (file.type.startsWith('video/')) {
      video = document.createElement('video');
      video.playsInline = true;
      video.preload = 'auto';
      const ready = () => { const d = video!.duration; setDuration(d); set({ end: Math.min(d, MAX_VIDEO_SECONDS) }); setMedia(video); };
      video.onloadeddata = () => {
        if (Number.isFinite(video!.duration)) return ready();
        // Camera recordings report no length until the browser seeks to the end.
        video!.ondurationchange = () => { if (Number.isFinite(video!.duration)) { video!.ondurationchange = null; video!.currentTime = 0; ready(); } };
        video!.currentTime = 1e7;
      };
      video.onerror = () => setNote('Ye video is browser mein nahi khul rahi.');
      video.onloadedmetadata = () => { if (!video!.currentTime) video!.currentTime = 0.001; }; // phones load no frame until a seek
      video.src = url;
      video.load();
    } else {
      const img = new Image();
      img.onload = () => setMedia(img);
      img.src = url;
    }
    return () => { video?.pause(); URL.revokeObjectURL(url); };
  }, [file]);

  function render(c: HTMLCanvasElement, cropping: boolean) {
    const source = media!;
    const mw = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
    const mh = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
    const side = edit.rotate % 180 !== 0;
    const w = side ? mh : mw;
    const h = side ? mw : mh;
    const view = cropping ? FULL : edit.crop;
    const scale = Math.min(1, 1920 / Math.max(w * view.w, h * view.h));
    const width = Math.round(w * view.w * scale);
    const height = Math.round(h * view.h * scale);
    if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
    const ctx = c.getContext('2d')!;
    ctx.save();
    ctx.filter = filter;
    ctx.translate((w / 2 - view.l * w) * scale, (h / 2 - view.t * h) * scale);
    ctx.scale(edit.flip ? -1 : 1, 1);
    ctx.rotate((edit.rotate * Math.PI) / 180);
    ctx.drawImage(source, (-mw * scale) / 2, (-mh * scale) / 2, mw * scale, mh * scale);
    ctx.restore();
    if (!cropping) { drawText(ctx, width, height, edit); return; }
    const x = edit.crop.l * width, y = edit.crop.t * height, cw = edit.crop.w * width, ch = edit.crop.h * height;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.rect(x, y, cw, ch);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = width / 200;
    ctx.strokeRect(x, y, cw, ch);
    ctx.fillStyle = '#d4af37';
    const dot = width / 28;
    [[x, y], [x + cw, y], [x, y + ch], [x + cw, y + ch]].forEach(([px, py]) => { ctx.beginPath(); ctx.arc(px, py, dot, 0, Math.PI * 2); ctx.fill(); });
  }

  useEffect(() => {
    if (!media) return;
    let frame = 0;
    const video = media instanceof HTMLVideoElement ? media : null;
    if (video) video.muted = edit.mute;
    const draw = () => {
      if (!canvas.current) return;
      render(canvas.current, tab === 'Crop');
      if (video) {
        if (!video.paused && video.currentTime >= edit.end) video.currentTime = edit.start;
        frame = requestAnimationFrame(draw);
      }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [media, edit, filter, tab]);

  if (!job || !file) return null;
  const video = media instanceof HTMLVideoElement ? media : null;

  function send(input: HTMLInputElement, files: File[]) {
    const data = new DataTransfer();
    files.forEach(f => data.items.add(f));
    input.files = data.files;
    input.dataset.edited = '1';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    delete input.dataset.edited;
  }
  function advance(next: Job) {
    if (next.done.length < next.files.length) { setJob(next); return; }
    send(next.input, next.done);
    setJob(null);
  }
  function remove() {
    advance({ ...job!, files: job!.files.filter((_, i) => i !== job!.done.length) });
  }
  function next() {
    if (video) {
      const out = new File([file!], file!.name, { type: file!.type });
      const cropped = edit.crop.w < 1 || edit.crop.h < 1;
      if (edit.start > 0 || edit.end < duration || edit.mute || edit.text || !plain || cropped) videoEdits.set(out, { ...edit, crop: cropped ? edit.crop : undefined, filter: plain ? 'none' : filter });
      advance({ ...job!, done: [...job!.done, out] });
      return;
    }
    render(canvas.current!, false);
    canvas.current!.toBlob(blob => { if (blob) advance({ ...job!, done: [...job!.done, new File([blob], `photo-${job!.done.length + 1}.webp`, { type: blob.type })] }); }, 'image/webp', 0.92);
  }
  function setCover() {
    const input = job!.input.form?.querySelector<HTMLInputElement>('input[name="cover_media"]');
    if (!input) return;
    render(canvas.current!, false);
    canvas.current!.toBlob(blob => { if (blob) { send(input, [new File([blob], 'cover.webp', { type: blob.type })]); setNote('Thumbnail set ho gaya.'); } }, 'image/webp', 0.85);
  }
  function play() {
    if (!video) return;
    if (video.paused) { if (video.currentTime < edit.start || video.currentTime >= edit.end) video.currentTime = edit.start; void video.play(); setPlaying(true); }
    else { video.pause(); setPlaying(false); }
  }
  const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
  const spread = () => { const [a, b] = [...pointers.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  function down(e: PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) { pinch.current = { distance: spread(), size: edit.size }; return; }
    const box = e.currentTarget.getBoundingClientRect();
    const { l, t, w, h } = edit.crop;
    const near = (x: number, y: number) => Math.hypot(e.clientX - box.left - x * box.width, e.clientY - box.top - y * box.height) < 36;
    grab.current = near(l, t) ? 'lt' : near(l + w, t) ? 'rt' : near(l, t + h) ? 'lb' : near(l + w, t + h) ? 'rb' : 'move';
  }
  function up(e: PointerEvent<HTMLCanvasElement>) { pointers.current.delete(e.pointerId); }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const last = pointers.current.get(e.pointerId);
    if (!last) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      if (tab === 'Text' && pinch.current.distance) set({ size: clamp((pinch.current.size * spread()) / pinch.current.distance, 3, 25) });
      return;
    }
    const box = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - last.x) / box.width;
    const dy = (e.clientY - last.y) / box.height;
    if (tab === 'Text') setEdit(o => ({ ...o, x: clamp(o.x + dx), y: clamp(o.y + dy) }));
    if (tab !== 'Crop') return;
    setEdit(o => {
      let { l, t, w, h } = o.crop;
      const g = grab.current;
      if (g === 'move') { l = clamp(l + dx, 0, 1 - w); t = clamp(t + dy, 0, 1 - h); }
      else {
        if (g[0] === 'l') { const n = clamp(l + dx, 0, l + w - 0.15); w += l - n; l = n; } else w = clamp(w + dx, 0.15, 1 - l);
        if (g[1] === 't') { const n = clamp(t + dy, 0, t + h - 0.15); h += t - n; t = n; } else h = clamp(h + dy, 0.15, 1 - t);
      }
      return { ...o, crop: { l, t, w, h } };
    });
  }
  function preset(name: string) {
    const want = RATIOS[name];
    if (!want) { set({ crop: FULL }); return; }
    const mw = video ? video.videoWidth : (media as HTMLImageElement).naturalWidth;
    const mh = video ? video.videoHeight : (media as HTMLImageElement).naturalHeight;
    const frame = edit.rotate % 180 !== 0 ? mh / mw : mw / mh;
    const w = Math.min(1, want / frame);
    const h = Math.min(1, frame / want);
    set({ crop: { l: (1 - w) / 2, t: (1 - h) / 2, w, h } });
  }
  const slider = (label: string, key: 'brightness' | 'contrast' | 'saturate' | 'size' | 'start' | 'end', min: number, max: number, step = 1) => (
    <label>{label}: {Number(edit[key].toFixed(1))}
      <input type="range" min={min} max={max} step={step} value={edit[key]} onChange={e => {
        const n = Number(e.target.value);
        if (key === 'start') { set({ start: Math.max(0, Math.min(n, edit.end - 1)) }); if (video) video.currentTime = n; }
        else if (key === 'end') { set({ end: Math.min(duration, Math.max(n, edit.start + 1)) }); if (video) video.currentTime = n; }
        else set({ [key]: n });
      }} />
    </label>
  );
  const chips = (items: string[], active: string, pick: (v: string) => void) => (
    <div className="qe-row">{items.map(v => <button type="button" key={v} aria-pressed={active === v} onClick={() => pick(v)}>{v}</button>)}</div>
  );

  return (
    <div className="qe" role="dialog" aria-label="Media editor">
      <style>{css}</style>
      <div className="qe-top">
        <button type="button" onClick={() => { job.input.value = ''; setJob(null); }}>✕</button>
        <b>Edit {job.files.length > 1 ? `${job.done.length + 1}/${job.files.length}` : isVideo ? 'video' : 'photo'}</b>
        <button type="button" onClick={() => picker.current?.click()}>Replace</button>
        <button type="button" onClick={remove}>Remove</button>
        <button type="button" className="qe-go" disabled={!media} onClick={next}>Next</button>
      </div>
      <input ref={picker} type="file" hidden accept={isVideo ? 'video/mp4,video/webm' : 'image/jpeg,image/png,image/webp'} onChange={e => { const f = e.target.files?.[0]; if (f) setJob({ ...job, files: job.files.map((old, i) => (i === job.done.length ? f : old)) }); e.target.value = ''; }} />
      <div className="qe-body">
        <div className="qe-stage">
          {!media && <span>{note || 'Loading…'}</span>}
          <canvas ref={canvas} hidden={!media} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        </div>
        <div className="qe-panel">
          <div className="qe-tabs">
            {(isVideo ? ['Trim', 'Crop', 'Filters', 'Adjust', 'Text'] : ['Filters', 'Adjust', 'Crop', 'Text']).map(t => <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}
            <button type="button" onClick={() => setEdit({ ...START, end: Math.min(duration, MAX_VIDEO_SECONDS) })}>Reset</button>
          </div>
          <div className="qe-tools">
            {video && <div className="qe-row">
              <button type="button" onClick={play}>{playing ? '❚❚ Pause' : '▶ Play'}</button>
              <button type="button" aria-pressed={edit.mute} onClick={() => set({ mute: !edit.mute })}>{edit.mute ? '🔇 Muted' : '🔊 Sound on'}</button>
              {job.input.form?.querySelector('input[name="cover_media"]') && <button type="button" onClick={setCover}>Set thumbnail</button>}
            </div>}
            {video && note && <label role="status">{note}</label>}
            {tab === 'Trim' && <>{slider('Start (sec)', 'start', 0, duration, 0.1)}{slider('End (sec)', 'end', 0, duration, 0.1)}<label>Selected: {(edit.end - edit.start).toFixed(1)}s (max {MAX_VIDEO_SECONDS}s)</label></>}
            {tab === 'Filters' && chips(Object.keys(FILTERS), edit.filter, v => set({ filter: v }))}
            {tab === 'Adjust' && <>{slider('Brightness', 'brightness', 50, 150)}{slider('Contrast', 'contrast', 50, 150)}{slider('Saturation', 'saturate', 0, 200)}</>}
            {tab === 'Crop' && <>
              {chips(Object.keys(RATIOS).map(r => (r === 'Original' ? 'Full' : r)), '', v => preset(v === 'Full' ? 'Original' : v))}
              {!isVideo && <div className="qe-row">
                <button type="button" onClick={() => set({ rotate: (edit.rotate + 90) % 360, crop: FULL })}>⟳ Rotate</button>
                <button type="button" aria-pressed={edit.flip} onClick={() => set({ flip: !edit.flip })}>⇋ Flip</button>
              </div>}
              <label>Konon ko kheench kar crop karein, andar se pakar kar hilayein.</label>
            </>}
            {tab === 'Text' && <>
              <input className="qe-text" placeholder="Text likhein" maxLength={60} value={edit.text} onChange={e => set({ text: e.target.value })} />
              <div className="qe-row">{COLORS.map(c => <button type="button" className="qe-dot" key={c} aria-label={c} aria-pressed={edit.color === c} style={{ background: c }} onClick={() => set({ color: c })} />)}</div>
              <div className="qe-row">
                <button type="button" onClick={() => set({ size: Math.max(3, edit.size - 1) })}>A− Chota</button>
                <button type="button" onClick={() => set({ size: Math.min(25, edit.size + 1) })}>A+ Bara</button>
              </div>
              {slider('Size', 'size', 3, 25)}<label>Ek ungli se hilayein, do ungliyon se chota bara karein.</label>
            </>}
          </div>
        </div>
      </div>
    </div>
  );
}
