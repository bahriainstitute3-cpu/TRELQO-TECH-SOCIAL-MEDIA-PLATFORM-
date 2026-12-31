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

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setError('');
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) { setError('Camera needs HTTPS and a supported browser.'); return; }
    const picture = { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } };
    media.getUserMedia({ video: picture, audio: true })
      .catch(() => media.getUserMedia({ video: picture })) // microphone refused: camera still works
      .then(result => {
        if (cancelled) return result.getTracks().forEach(track => track.stop());
        stream.current = result;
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

  function takePhoto() {
    const element = video.current;
    if (!ready || !element?.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    canvas.getContext('2d')?.drawImage(element, 0, 0);
    canvas.toBlob(blob => { if (blob) onCapture(new File([blob], `trelqo-camera-${Date.now()}.jpg`, { type: 'image/jpeg' })); }, 'image/jpeg', 0.92);
  }

  function startRecording() {
    hold.current = null;
    if (!stream.current || !window.MediaRecorder) return setError('Video recording is not supported by this browser.');
    const type = TYPES.find(item => MediaRecorder.isTypeSupported(item));
    if (!type) return setError('Video recording is not supported by this browser.');
    const chunks: Blob[] = [];
    const active = new MediaRecorder(stream.current, { mimeType: type, videoBitsPerSecond: 4_000_000 });
    active.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    active.onstop = () => {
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
    <video ref={video} autoPlay muted playsInline onLoadedMetadata={() => setReady(true)} style={{ transform: facing === 'user' ? 'scaleX(-1)' : undefined }} />
    {error && <div className="cam-error" role="status">{error}<button type="button" onClick={() => { onClose(); onFallback(); }}>Use device camera</button></div>}
    <div className="cam-top">
      <button type="button" aria-label="Close camera" onClick={onClose}>✕</button>
      {recording && <span>● {seconds}s</span>}
      <button type="button" disabled={recording} onClick={() => { setTorch(false); setReady(false); setFacing(value => value === 'user' ? 'environment' : 'user'); }}>Flip</button>
    </div>
    {!error && <div className="cam-bottom">
      <button type="button" className="cam-shutter" aria-label="Tap for photo, hold for video" aria-pressed={recording} disabled={!ready}
        onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); if (recorder.current?.state !== 'recording') hold.current = window.setTimeout(startRecording, 350); }}
        onPointerUp={() => release(true)} onPointerCancel={() => release(false)} onContextMenu={event => event.preventDefault()}
        onClick={event => { if (event.detail !== 0) return; if (recording) stopRecording(); else if (mode === 'video') startRecording(); else takePhoto(); }} />
      <div className="cam-modes">
        <button type="button" aria-pressed={mode === 'photo'} disabled={recording} onClick={() => setMode('photo')}>Photo</button>
        <button type="button" aria-pressed={mode === 'video'} disabled={recording} onClick={() => setMode('video')}>Video</button>
        <button type="button" disabled={recording} onClick={onGallery}>Gallery</button>
        {hasFlash && <button type="button" aria-pressed={torch} onClick={toggleFlash}>Flash</button>}
      </div>
    </div>}
  </div>;
}
