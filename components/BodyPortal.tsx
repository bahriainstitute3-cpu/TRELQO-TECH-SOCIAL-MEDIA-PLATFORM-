'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// Renders on <body> so position: fixed stays on screen while the page scrolls.
export function BodyPortal({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? <>{createPortal(children, document.body)}</> : null;
}
