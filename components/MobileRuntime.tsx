'use client';
import { useEffect } from 'react';

const MANAGED = 'video.reel-video, .feed-autoplay-video-wrap video';

export function MobileRuntime() {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(error => {
        console.warn('Qlipzagram service worker could not register:', error);
      });
    }
    const videos = () => Array.from(document.querySelectorAll<HTMLVideoElement>(MANAGED));
    const stopAll = () => videos().forEach(v => v.pause());
    // Only one Reel / feed video may play at a time.
    const onPlay = (e: Event) => {
      const current = e.target as HTMLVideoElement;
      if (current.matches?.(MANAGED)) videos().forEach(v => { if (v !== current) v.pause(); });
    };
    const onHide = () => { if (document.hidden) stopAll(); };

    // Android back button closes an open chat or drawer first.
    let open: string | null = null;
    const sync = () => {
      const next = document.querySelector('.mobile-drawer') ? '.mobile-drawer-close'
        : window.matchMedia('(max-width: 767px)').matches && document.querySelector('.inbox-layout.mobile-chat-open') ? '.mobile-chat-back' : null;
      if (next === open) return;
      const had = open; open = next;
      if (next && !had) history.pushState({ ...history.state, trelqoLayer: true }, '');
      else if (!next && history.state?.trelqoLayer) history.back();
    };
    const onPop = () => {
      stopAll();
      if (open) { const button = document.querySelector<HTMLButtonElement>(open); open = null; button?.click(); }
    };
    const removed = new MutationObserver(records => {
      records.forEach(r => r.removedNodes.forEach(node => {
        if (!(node instanceof Element) || node.isConnected) return;
        (node.matches('video') ? [node as HTMLVideoElement] : Array.from(node.querySelectorAll('video'))).forEach(v => v.pause());
      }));
      sync();
    });
    removed.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

    // Keyboard-aware viewport height for the chat screen.
    const vv = window.visualViewport;
    const fit = () => {
      if (!vv) return;
      document.documentElement.style.setProperty('--vvh', `${vv.height}px`);
      document.documentElement.style.setProperty('--vvt', `${vv.offsetTop}px`);
    };
    fit();
    vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit);
    document.addEventListener('play', onPlay, true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', stopAll);
    window.addEventListener('popstate', onPop);
    return () => {
      removed.disconnect(); stopAll();
      vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit);
      document.removeEventListener('play', onPlay, true);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', stopAll);
      window.removeEventListener('popstate', onPop);
    };
  }, []);
  return null;
}
