'use client';
import { useEffect } from 'react';

// Old links open the Business section inside the main app.
export default function BusinessRedirect() {
  useEffect(() => { window.location.replace('/?view=%2Fbusiness'); }, []);
  return <p style={{ padding: 24 }}>Opening Business…</p>;
}
