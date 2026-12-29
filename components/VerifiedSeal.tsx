const points = Array.from({ length: 96 }, (_, i) => {
  const angle = (i / 96) * Math.PI * 2;
  const radius = 10.4 + 1.3 * Math.cos(angle * 8);
  return `${(12 + radius * Math.cos(angle)).toFixed(2)},${(12 + radius * Math.sin(angle)).toFixed(2)}`;
}).join(' ');

const colours: Record<string, string> = { blue: '#0095f6', golden: '#f5b301', red: '#e5243b', silver: '#aab4c0', white: '#fff', black: '#000' };

export function VerifiedSeal({ colour, title }: { colour: string; title: string }) {
  const tick = colour === 'white' || colour === 'silver' ? '#111' : '#fff';
  return <svg className="verified-seal" viewBox="0 0 24 24" width="1.15em" height="1.15em" role="img" aria-label={title}
    style={{ background: 'none', border: 0, borderRadius: 0, padding: 0, marginLeft: 5, verticalAlign: '-0.15em', flex: 'none' }}>
    <title>{title}</title>
    <polygon points={points} style={{ fill: colours[colour] ?? colours.blue }} />
    <path d="M7.4 12.3l3.1 3.1 6.1-6.4" style={{ fill: 'none', stroke: tick, strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
  </svg>;
}