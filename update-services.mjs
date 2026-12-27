// Run: node update-services.mjs path/to/ServicesSection.tsx
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const file = process.argv[2];
if (!file) throw new Error('ServicesSection.tsx ka path dein');
const original = readFileSync(file, 'utf8');
if (original.includes('ServicesSection.css')) throw new Error('Yeh file pehle hi update ho chuki hai');
let code = original.replace(/\r\n/g, '\n');

function swap(from, to) {
  if (!code.includes(from)) throw new Error('Code match nahi hua: ' + from);
  code = code.replace(from, () => to);
}
// "start" se "end" tak (end shamil nahi) badal deta hai
function between(start, end, to) {
  const a = code.indexOf(start);
  const b = code.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error('Code match nahi hua: ' + start);
  code = code.slice(0, a) + to + code.slice(b);
}

swap("import { LocationGate } from './LocationGate';", "import './ServicesSection.css';");

swap("const [sendingBookingDm, setSendingBookingDm] = useState(false);",
`const [sendingBookingDm, setSendingBookingDm] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const locationActive = Boolean(userCity.trim()) && !showAll;

  useEffect(() => {
    setShowAll(false);
  }, [userCity, userCountry]);`);

swap("async function loadAll() {",
`// Supabase ek baar mein limited rows deta hai, is liye pages mein sab load karein
  async function fetchAllServices() {
    const rows: ServiceCatalogRecord[] = [];
    for (;;) {
      const { data, error } = await db.from('services_catalog').select('*')
        .order('created_at', { ascending: false }).order('id')
        .range(rows.length, rows.length + 999);
      if (error) return { data: rows, error };
      if (!data?.length) return { data: rows, error: null };
      rows.push(...(data as ServiceCatalogRecord[]));
    }
  }

  async function loadAll() {`);

swap("db.from('services_catalog').select('*').order('created_at', { ascending: false }),", "fetchAllServices(),");

// Admin edit kare to service ka owner na badle
swap("owner: userId,", "owner: editingService?.owner ?? userId,");

between("const filteredServices = useMemo(", "return (\n    <section",
`const filteredServices = useMemo(() => {
    const words = search.toLowerCase().split(/\\s+/).filter(Boolean);
    const list = services.filter(s => {
      if (s.availability_status !== 'available') return false;
      if (locationActive && s.delivery_method !== 'remote' && !matchesExactCatalogLocation(s, userCity, userCountry)) return false;
      if (category && s.category !== category) return false;
      if (maxPrice && s.price > Number(maxPrice)) return false;
      const text = [s.title, s.description, s.category, s.location, s.city, s.country, s.delivery_method, s.pricing_type].join(' ').toLowerCase();
      return words.every(word => text.includes(word));
    });
    if (sortBy === 'price_asc') list.sort((a, b) => a.price - b.price);
    else if (sortBy === 'price_desc') list.sort((a, b) => b.price - a.price);
    return list;
  }, [services, search, category, maxPrice, sortBy, userCity, userCountry, locationActive]);

  `);

swap("{userCity ? `Showing services for ${userCity}` : 'Set your location to begin'}",
  "{locationActive ? `Showing services for ${userCity}` : 'Showing all services'}");

swap('<span className="grow" />',
`{userCity && <button type="button" className="button button-outline button-small" onClick={() => setShowAll(v => !v)}>{showAll ? \`Show \${userCity} only\` : 'Show all services'}</button>}
        <span className="grow" />`);

between("{!userCity ? <LocationGate", '<div className="filter-bar">', '');
const closing = /\n[ \t]*<\/>\}(?=\s*<\/>\s*\) : \()/;
if (!closing.test(code)) throw new Error('Browse tab ka closing tag match nahi hua');
code = code.replace(closing, '');

between("{loading ? <p", '<div className="catalog-grid">',
`{!loading && <p className="muted small" aria-live="polite">{filteredServices.length} services found</p>}
          {loading ? <p className="muted">Loading services…</p> : !filteredServices.length ? (
            <div className="card empty-state">
              <span className="empty-icon">✳</span>
              <h2>No services found</h2>
              <p className="muted">Try another search or filter.</p>
              <button type="button" className="button button-small" onClick={() => { setSearch(''); setCategory(''); setMaxPrice(''); setShowAll(true); }}>Show all services</button>
            </div>
          ) : (
            `);

swap('<FormInput name="customer_city" value={`${userCity}, ${userCountry}`} readOnly />',
  '<FormInput key={`${userCity}|${userCountry}`} name="customer_city" defaultValue={userCity ? `${userCity}, ${userCountry}` : \'\'} required placeholder="Karachi, Pakistan" />');

swap("defaultValue={editingService?.country ?? userCountry}", "defaultValue={editingService?.country ?? (userCountry || DEFAULT_COUNTRY)}");

const css = `.services-section, .services-section * { box-sizing: border-box; }
.services-section input, .services-section select, .services-section textarea { max-width: 100%; min-width: 0; }
.services-section .field-label { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.services-section .field-label :is(input, select, textarea) { width: 100%; }
.services-section .row { flex-wrap: wrap; }
.services-section .detail-modal { width: min(640px, 100%); max-height: 90dvh; overflow-y: auto; overflow-wrap: anywhere; }

@media (max-width: 640px) {
  .services-section :is(input, select, textarea) { font-size: 16px; }
  .services-section :is(.location-bar, .filter-bar, .form-grid-2) { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .services-section :is(.location-bar, .filter-bar) :is(input, select) { width: 100%; }
  .services-section .button { min-height: 44px; }
  .services-section form .button, .services-section .row.end .button { width: 100%; }
  .services-section .modal-backdrop { padding: 0; align-items: flex-end; }
  .services-section .detail-modal { width: 100%; max-width: 100%; max-height: 92dvh; margin: 0; border-radius: 16px 16px 0 0; padding: 16px 16px calc(16px + env(safe-area-inset-bottom, 0px)); }
  .services-section .spec-row { flex-direction: column; align-items: flex-start; gap: 2px; }
}
`;

writeFileSync(file + '.bak', original);
writeFileSync(join(dirname(file), 'ServicesSection.css'), css);
writeFileSync(file, code);
console.log('Done. Backup: ' + file + '.bak');
