// Scalloped verification seal. Colour comes from the .verified-<colour> class in badges.css.
const points = Array.from({ length: 96 }, (_, i) => {
  const angle = (i / 96) * Math.PI * 2;
  const radius = 10.6 + 1.1 * Math.cos(angle * 8);
  return `${(12 + radius * Math.cos(angle)).toFixed(2)},${(12 + radius * Math.sin(angle)).toFixed(2)}`;
}).join(' ');

export function VerifiedSeal({ colour, title }: { colour: string; title: string }) {
  return <svg className={`verified-seal verified-${colour}`} viewBox="0 0 24 24" role="img" aria-label={title}>
    <title>{title}</title>
    <polygon points={points} />
    <path d="M7.4 12.3l3.1 3.1 6.1-6.4" />
  </svg>;
}
