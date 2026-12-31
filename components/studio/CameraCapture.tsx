'use client';

import { useEffect, useRef, useState } from 'react';

type Props = { startInVideo?: boolean; onGallery: () => void; onClose: () => void; onCapture: (file: File) => void; onFallback: () => void };
const TYPES = ['video/mp4;codecs=avc1,mp4a', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

// Full-screen camera: tap the shutter for a photo, hold it to record video.
export default function CameraCapture({ startInVideo, onGallery, onClose, onCapture, onFallback }: Props) {
  const [mode, setMode] = useState<'photo' | 'video'>(startInVideo ? 'video' : 'photo');
  const [torch, setTorch] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const hold = useRef<number | null>(null);
  const limit = useRef<number | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('environment');
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [optical, setOptical] = useState<{ min: number; max: number } | null>(null);
  const zoomRef = useRef(1);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef({ distance: 0, zoom: 1 });
  const drag = useRef({ y: 0, zoom: 1 });
  const frame = useRef(0);
  const digital = optical ? 1 : zoom; // zoom done by cropping when the lens cannot

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setError('');
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) { setError('Camera needs HTTPS and a supported browser.'); return; }
    const picture = { facingMode: { ideal: facing }, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } };
    media.getUserMedia({ video: picture, audio: true })
      .catch(() => media.getUserMedia({ video: picture })) // microphone refused: camera still works
      .then(result => {
        if (cancelled) return result.getTracks().forEach(track => track.stop());
        stream.current = result;
        const lens = result.getVideoTracks()[0];
        const can = (lens.getCapabilities?.() ?? {}) as { zoom?: { min: number; max: number }; focusMode?: string[] };
        if (can.focusMode?.includes('continuous')) void lens.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
        setOptical(can.zoom ? { min: can.zoom.min, max: Math.min(can.zoom.max, 8) } : null);
        zoomRef.current = 1;
        setZoom(1);
        const element = video.current;
        if (!element) return;
        element.srcObject = result;
        void element.play().catch(() => undefined);
      })
      .catch(() => { if (!cancelled) setError('Camera could not be opened. Allow camera permission or use your device camera.'); });
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
    };
  }, [facing]);

  const track = stream.current?.getVideoTracks()[0];
  const hasFlash = ready && Boolean((track?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch);
  function toggleFlash() {
    void track?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }).then(() => setTorch(!torch)).catch(() => undefined);
  }

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    if (hold.current) window.clearTimeout(hold.current);
    if (limit.current) window.clearTimeout(limit.current);
    const active = recorder.current;
    if (active) { active.onstop = null; if (active.state === 'recording') active.stop(); }
  }, []);

  useEffect(() => {
    if (!recording) return;
    setSeconds(0);
    const timer = window.setInterval(() => setSeconds(value => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  function applyZoom(value: number) {
    const next = Math.min(optical?.max ?? 4, Math.max(optical?.min ?? 1, value));
    zoomRef.current = next;
    setZoom(next);
    if (optical) void stream.current?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ zoom: next } as MediaTrackConstraintSet] }).catch(() => undefined);
  }

  // Draws the centre of the source, cropped by the digital zoom.
  function crop(context: CanvasRenderingContext2D, source: CanvasImageSource, width: number, height: number) {
    const scale = optical ? 1 : zoomRef.current;
    context.drawImage(source, (width - width / scale) / 2, (height - height / scale) / 2, width / scale, height / scale, 0, 0, width, height);
  }

  async function takePhoto() {
    const element = video.current;
    const lens = stream.current?.getVideoTracks()[0];
    if (!ready || !element?.videoWidth || !lens) return;
    let source: HTMLVideoElement | ImageBitmap = element;
    const Still = (window as unknown as { ImageCapture?: new (track: MediaStreamTrack) => { takePhoto: () => Promise<Blob> } }).ImageCapture;
    if (Still) {
      try { source = await createImageBitmap(await new Still(lens).takePhoto()); } catch { /* use the preview frame */ }
    }
    const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;
    crop(context, source, width, height);
    canvas.toBlob(blob => { if (blob) onCapture(new File([blob], `trelqo-camera-${Date.now()}.jpg`, { type: 'image/jpeg' })); }, 'image/jpeg', 0.95);
  }

  // Without lens zoom, record a cropped canvas so the video is zoomed too.
  function recordingStream(source: MediaStream) {
    const element = video.current;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (optical || !element || !context || !canvas.captureStream) return source;
    const shrink = Math.min(1, 1920 / Math.max(element.videoWidth, element.videoHeight));
    canvas.width = element.videoWidth * shrink;
    canvas.height = element.videoHeight * shrink;
    const paint = () => {
      const scale = zoomRef.current;
      const w = element.videoWidth / scale, h = element.videoHeight / scale;
      context.drawImage(element, (element.videoWidth - w) / 2, (element.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
      frame.current = requestAnimationFrame(paint);
    };
    paint();
    return new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...source.getAudioTracks()]);
  }

  function startRecording() {
    hold.current = null;
    if (!stream.current || !window.MediaRecorder) return setError('Video recording is not supported by this browser.');
    const type = TYPES.find(item => MediaRecorder.isTypeSupported(item));
    if (!type) return setError('Video recording is not supported by this browser.');
    const chunks: Blob[] = [];
    const active = new MediaRecorder(recordingStream(stream.current), { mimeType: type, videoBitsPerSecond: 6_000_000 });
    active.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    active.onstop = () => {
      cancelAnimationFrame(frame.current);
      const mime = type.split(';')[0];
      onCapture(new File(chunks, `trelqo-camera-${Date.now()}.${mime.endsWith('mp4') ? 'mp4' : 'webm'}`, { type: mime }));
    };
    recorder.current = active;
    active.start();
    setRecording(true);
    limit.current = window.setTimeout(stopRecording, 60_000);
  }

  function stopRecording() {
    if (limit.current) window.clearTimeout(limit.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
    setRecording(false);
  }

  function release(takeIfTap: boolean) {
    if (hold.current) {
      window.clearTimeout(hold.current);
      hold.current = null;
      if (takeIfTap) { if (mode === 'video') startRecording(); else takePhoto(); }
    } else if (recorder.current?.state === 'recording') stopRecording();
  }

  return <div className="cam" role="dialog" aria-modal="true" aria-label="Camera">
    <style>{`
      .cam{position:fixed;inset:0;z-index:20000;background:#000;color:#fff;height:100dvh;overflow:hidden}
      .cam video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
      .cam button{border:0;color:#fff;background:#0008;border-radius:999px;cursor:pointer;font:inherit}
      .cam-top,.cam-bottom{position:absolute;left:0;right:0;z-index:1;display:flex;align-items:center;padding:0 18px}
      .cam-top{top:max(14px,env(safe-area-inset-top));justify-content:space-between}
      .cam-top button{min-width:46px;height:46px;padding:0 14px}
      .cam-bottom{bottom:max(24px,env(safe-area-inset-bottom));flex-direction:column;gap:12px;text-shadow:0 1px 4px #000}
      .cam .cam-shutter{width:82px;height:82px;background:#ffffff40;border:6px solid #fff;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
      .cam .cam-shutter[aria-pressed=true]{background:#ff2d55;transform:scale(1.2)}
      .cam-modes{display:flex;gap:8px}.cam-modes button{padding:9px 14px}.cam .cam-modes button[aria-pressed=true]{background:#fff;color:#000;text-shadow:none}
      .cam-error{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:14px;padding:30px;text-align:center}
      .cam-error button{padding:12px 20px}
    `}</style>
    <video ref={video} autoPlay muted playsInline onLoadedMetadata={() => setReady(true)} style={{ transform: `scale(${digital})${facing === 'user' ? ' scaleX(-1)' : ''}`, touchAction: 'none' }}
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId);
        fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const [one, two] = [...fingers.current.values()];
        if (two) pinch.current = { distance: Math.hypot(one.x - two.x, one.y - two.y), zoom: zoomRef.current };
      }}
      onPointerMove={event => {
        if (!fingers.current.has(event.pointerId)) return;
        fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const [one, two] = [...fingers.current.values()];
        if (two && pinch.current.distance) applyZoom(pinch.current.zoom * Math.hypot(one.x - two.x, one.y - two.y) / pinch.current.distance);
      }}
      onPointerUp={event => { fingers.current.delete(event.pointerId); }}
      onPointerCancel={event => { fingers.current.delete(event.pointerId); }} />
    {error && <div className="cam-error" role="status">{error}<button type="button" onClick={() => { onClose(); onFallback(); }}>Use device camera</button></div>}
    <div className="cam-top">
      <button type="button" aria-label="Close camera" onClick={onClose}>✕</button>
      {recording && <span>● {seconds}s</span>}
      <button type="button" disabled={recording} onClick={() => { setTorch(false); setReady(false); setFacing(value => value === 'user' ? 'environment' : 'user'); }}>Flip</button>
    </div>
    {!error && <div className="cam-bottom">
      <button type="button" className="cam-shutter" aria-label="Tap for photo, hold for video" aria-pressed={recording} disabled={!ready}
        onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { y: event.clientY, zoom: zoomRef.current }; if (recorder.current?.state !== 'recording') hold.current = window.setTimeout(startRecording, 350); }}
        onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId) && recorder.current?.state === 'recording') applyZoom(drag.current.zoom + (drag.current.y - event.clientY) / 60); }}
        onPointerUp={() => release(true)} onPointerCancel={() => release(false)} onContextMenu={event => event.preventDefault()}
        onClick={event => { if (event.detail !== 0) return; if (recording) stopRecording(); else if (mode === 'video') startRecording(); else takePhoto(); }} />
      <div className="cam-modes">
        {[1, 2, 3].map(level => <button type="button" key={level} aria-pressed={Math.round(zoom) === level} disabled={optical ? level > optical.max : false} onClick={() => applyZoom(level)}>{level}×</button>)}
      </div>
      <div className="cam-modes">
        <button type="button" aria-pressed={mode === 'photo'} disabled={recording} onClick={() => setMode('photo')}>Photo</button>
        <button type="button" aria-pressed={mode === 'video'} disabled={recording} onClick={() => setMode('video')}>Video</button>
        <button type="button" disabled={recording} onClick={onGallery}>Gallery</button>
        {hasFlash && <button type="button" aria-pressed={torch} onClick={toggleFlash}>Flash</button>}
      </div>
    </div>}
  </div>;
}
