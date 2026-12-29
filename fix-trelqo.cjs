// TRELQO fix: Place order + Send on WhatsApp
// Project ke root folder mein rakh kar chalayein:  node fix-trelqo.cjs
const fs = require('fs'), path = require('path');
const NEW_CHECKOUT = 'ICBhc3luYyBmdW5jdGlvbiBzdWJtaXRDaGVja291dChldmVudDogRm9ybUV2ZW50PEhUTUxGb3JtRWxlbWVudD4pIHsKICAgIGV2ZW50LnByZXZlbnREZWZhdWx0KCk7CiAgICBpZiAoY2hlY2tvdXRCdXN5KSByZXR1cm47CiAgICBjb25zdCBmZCA9IG5ldyBGb3JtRGF0YShldmVudC5jdXJyZW50VGFyZ2V0KTsKICAgIHNldENoZWNrb3V0QnVzeSh0cnVlKTsKICAgIHRyeSB7CiAgICAgIGNvbnN0IG9yZGVyZWRDYXJ0ID0gY2FydC5maWx0ZXIoaXRlbSA9PiBpdGVtLnByb2R1Y3QpLm1hcChpdGVtID0+ICh7CiAgICAgICAgb3duZXI6IGl0ZW0ucHJvZHVjdCEub3duZXIsCiAgICAgICAgd2hhdHNhcHBfcGhvbmU6IGl0ZW0ucHJvZHVjdCEud2hhdHNhcHBfcGhvbmUsCiAgICAgICAgaXRlbUxpbmU6IGAke2l0ZW0ucHJvZHVjdCEubmFtZX0gw5cgJHtpdGVtLnF1YW50aXR5fSR7aXRlbS5zZWxlY3RlZF9zaXplID8gYCwgc2l6ZSAke2l0ZW0uc2VsZWN0ZWRfc2l6ZX1gIDogJyd9JHtpdGVtLnNlbGVjdGVkX2NvbG9yID8gYCwgY29sb3IgJHtpdGVtLnNlbGVjdGVkX2NvbG9yfWAgOiAnJ31gLAogICAgICB9KSk7CiAgICAgIGNvbnN0IHsgZGF0YTogb3JkZXJJZCwgZXJyb3IgfSA9IGF3YWl0IGRiLnJwYygncGxhY2Vfb3JkZXInLCB7CiAgICAgICAgc2hpcF9uYW1lOiBTdHJpbmcoZmQuZ2V0KCdzaGlwX25hbWUnKSA/PyAnJykudHJpbSgpLAogICAgICAgIHNoaXBfcGhvbmU6IFN0cmluZyhmZC5nZXQoJ3NoaXBfcGhvbmUnKSA/PyAnJykudHJpbSgpLAogICAgICAgIHNoaXBfYWRkcmVzczogU3RyaW5nKGZkLmdldCgnc2hpcF9hZGRyZXNzJykgPz8gJycpLnRyaW0oKSwKICAgICAgICBzaGlwX2NpdHk6IFN0cmluZyhmZC5nZXQoJ3NoaXBfY2l0eScpID8/ICcnKS50cmltKCksCiAgICAgICAgcGF5X21ldGhvZDogU3RyaW5nKGZkLmdldCgncGF5X21ldGhvZCcpID8/ICdjb2QnKSwKICAgICAgICBvcmRlcl9ub3RlczogU3RyaW5nKGZkLmdldCgnbm90ZXMnKSA/PyAnJykudHJpbSgpLAogICAgICB9KTsKICAgICAgaWYgKGVycm9yKSB7CiAgICAgICAgc2F5KGBDaGVja291dCBmYWlsZWQ6ICR7ZXJyb3IubWVzc2FnZX1gKTsKICAgICAgICByZXR1cm47CiAgICAgIH0KICAgICAgbGV0IG9yZGVyTnVtYmVyID0gU3RyaW5nKG9yZGVySWQgPz8gJ09yZGVyIHJlZmVyZW5jZSBwZW5kaW5nJyk7CiAgICAgIGxldCBwbGFjZWRUb3RhbCA9IGNhcnRTdWJ0b3RhbCArIGNhcnREZWxpdmVyeTsKICAgICAgaWYgKHR5cGVvZiBvcmRlcklkID09PSAnc3RyaW5nJykgewogICAgICAgIGNvbnN0IHsgZGF0YTogb3JkZXJSb3cgfSA9IGF3YWl0IGRiLmZyb20oJ29yZGVycycpLnNlbGVjdCgnb3JkZXJfbnVtYmVyLHRvdGFsJykuZXEoJ2lkJywgb3JkZXJJZCkubWF5YmVTaW5nbGUoKTsKICAgICAgICBpZiAob3JkZXJSb3cpIHsKICAgICAgICAgIG9yZGVyTnVtYmVyID0gb3JkZXJSb3cub3JkZXJfbnVtYmVyOwogICAgICAgICAgcGxhY2VkVG90YWwgPSBOdW1iZXIob3JkZXJSb3cudG90YWwpOwogICAgICAgIH0KICAgICAgfQogICAgICBjb25zdCBvd25lcklkcyA9IFsuLi5uZXcgU2V0KG9yZGVyZWRDYXJ0Lm1hcChpdGVtID0+IGl0ZW0ub3duZXIpKV07CiAgICAgIGNvbnN0IHByb2ZpbGVzUmVzdWx0ID0gb3duZXJJZHMubGVuZ3RoCiAgICAgICAgPyBhd2FpdCBkYi5mcm9tKCdwcm9maWxlcycpLnNlbGVjdCgnaWQsbmFtZSx1c2VybmFtZScpLmluKCdpZCcsIG93bmVySWRzKQogICAgICAgIDogeyBkYXRhOiBbXSwgZXJyb3I6IG51bGwgfTsKICAgICAgY29uc3Qgc2VsbGVyUHJvZmlsZXMgPSBuZXcgTWFwKCgocHJvZmlsZXNSZXN1bHQuZGF0YSA/PyBbXSkgYXMgeyBpZDogc3RyaW5nOyBuYW1lOiBzdHJpbmc7IHVzZXJuYW1lOiBzdHJpbmcgfVtdKS5tYXAoaXRlbSA9PiBbaXRlbS5pZCwgaXRlbV0pKTsKICAgICAgY29uc3QgZ3JvdXBlZENvbnRhY3RzID0gbmV3IE1hcDxzdHJpbmcsIE9yZGVyU2VsbGVyQ29udGFjdD4oKTsKICAgICAgb3JkZXJlZENhcnQuZm9yRWFjaChpdGVtID0+IHsKICAgICAgICBjb25zdCBzZWxsZXIgPSBzZWxsZXJQcm9maWxlcy5nZXQoaXRlbS5vd25lcik7CiAgICAgICAgY29uc3QgY3VycmVudCA9IGdyb3VwZWRDb250YWN0cy5nZXQoaXRlbS5vd25lcikgPz8gewogICAgICAgICAgdXNlcklkOiBpdGVtLm93bmVyLAogICAgICAgICAgbmFtZTogc2VsbGVyPy5uYW1lID8/ICdTZWxsZXInLAogICAgICAgICAgdXNlcm5hbWU6IHNlbGxlcj8udXNlcm5hbWUgPz8gJycsCiAgICAgICAgICB3aGF0c2FwcFBob25lczogW10sCiAgICAgICAgICBpdGVtTGluZXM6IFtdLAogICAgICAgICAgZG1TZW50OiBmYWxzZSwKICAgICAgICB9OwogICAgICAgIGN1cnJlbnQuaXRlbUxpbmVzLnB1c2goaXRlbS5pdGVtTGluZSk7CiAgICAgICAgaWYgKGl0ZW0ud2hhdHNhcHBfcGhvbmUgJiYgIWN1cnJlbnQud2hhdHNhcHBQaG9uZXMuaW5jbHVkZXMoaXRlbS53aGF0c2FwcF9waG9uZSkpIGN1cnJlbnQud2hhdHNhcHBQaG9uZXMucHVzaChpdGVtLndoYXRzYXBwX3Bob25lKTsKICAgICAgICBncm91cGVkQ29udGFjdHMuc2V0KGl0ZW0ub3duZXIsIGN1cnJlbnQpOwogICAgICB9KTsKICAgICAgY29uc3Qgc2hpcHBpbmdDaXR5ID0gU3RyaW5nKGZkLmdldCgnc2hpcF9jaXR5JykgPz8gJycpLnRyaW0oKTsKICAgICAgc2V0T3JkZXJGb2xsb3d1cCh7IG9yZGVyTnVtYmVyLCB0b3RhbDogcGxhY2VkVG90YWwsIGNpdHk6IGAke3NoaXBwaW5nQ2l0eX0ke3VzZXJDb3VudHJ5ID8gYCwgJHt1c2VyQ291bnRyeX1gIDogJyd9YCwgY29udGFjdHM6IFsuLi5ncm91cGVkQ29udGFjdHMudmFsdWVzKCldIH0pOwogICAgICBzYXkoJ09yZGVyIHBsYWNlZC4gQ2hvb3NlIGhvdyB0byBzZW5kIGl0cyBzdW1tYXJ5IHRvIHRoZSBzZWxsZXIuJyk7CiAgICAgIHNldFRhYignb3JkZXJzJyk7CiAgICAgIGF3YWl0IGxvYWRBbGwoKTsKICAgIH0gY2F0Y2ggKGVycm9yKSB7CiAgICAgIHNheShgQ2hlY2tvdXQgZmFpbGVkOiAke2Vycm9yIGluc3RhbmNlb2YgRXJyb3IgPyBlcnJvci5tZXNzYWdlIDogJ1BsZWFzZSB0cnkgYWdhaW4uJ31gKTsKICAgIH0gZmluYWxseSB7CiAgICAgIHNldENoZWNrb3V0QnVzeShmYWxzZSk7CiAgICB9CiAgfQoK';
const NEW_URL = 'ZXhwb3J0IGZ1bmN0aW9uIHdoYXRzYXBwQ2hhdFVybChwaG9uZTogc3RyaW5nLCBtZXNzYWdlID0gJycpOiBzdHJpbmcgfCBudWxsIHsKICBsZXQgZGlnaXRzID0gU3RyaW5nKHBob25lID8/ICcnKS5yZXBsYWNlKC9cRC9nLCAnJyk7IC8vIHNwYWNlLCArLCAtIGhhdGEgZG8KICBpZiAoZGlnaXRzLnN0YXJ0c1dpdGgoJzAwJykpIGRpZ2l0cyA9IGRpZ2l0cy5zbGljZSgyKTsgLy8gMDA5Mi4uLiAtPiA5Mi4uLgogIGlmICgvXjA/M1xkezl9JC8udGVzdChkaWdpdHMpKSBkaWdpdHMgPSAnOTInICsgZGlnaXRzLnJlcGxhY2UoL14wLywgJycpOyAvLyAwMzAwLi4uIC0+IDkyMzAwLi4uCiAgaWYgKGRpZ2l0cy5zdGFydHNXaXRoKCc5MjAnKSkgZGlnaXRzID0gJzkyJyArIGRpZ2l0cy5zbGljZSgzKTsgLy8gKzkyIDAzMDAuLi4gLT4gOTIzMDAuLi4KICBpZiAoIS9eWzEtOV1cZHs5LDE0fSQvLnRlc3QoZGlnaXRzKSkgcmV0dXJuIG51bGw7CiAgcmV0dXJuIGBodHRwczovL3dhLm1lLyR7ZGlnaXRzfSR7bWVzc2FnZSA/IGA/dGV4dD0ke2VuY29kZVVSSUNvbXBvbmVudChtZXNzYWdlKX1gIDogJyd9YDsKfQo=';
const decode = s => Buffer.from(s, 'base64').toString('utf8');
const norm = s => s.replace(/\r\n/g, '\n');
const read = p => norm(fs.readFileSync(p, 'utf8'));
const stop = msg => { console.error('RUK GAYA: ' + msg + '\nKoi file change nahi hui.'); process.exit(1); };

function find(dir, name, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) find(full, name, out);
    else if (e.name === name) out.push(full);
  }
  return out;
}
function one(name) {
  const found = find(process.cwd(), name);
  if (found.length !== 1) stop(name + ' ' + (found.length ? 'ek se zyada jagah mili:\n' + found.join('\n') : 'nahi mili. Project ke root folder se chalayein.'));
  return found[0];
}

const market = one('MarketplaceSection.tsx');
const form = one('WhatsAppForm.tsx');
const urlFile = path.join(path.dirname(form), '..', 'lib', 'whatsapp-url.ts');
if (!fs.existsSync(path.dirname(urlFile))) stop('lib folder nahi mila: ' + path.dirname(urlFile));

const changes = [[urlFile, decode(NEW_URL)]];

const current = read(market);
let updated = current.replace(/(['"])\.\.\/lib\/whatsapp\1/, "'../lib/whatsapp-url'");

const start = updated.search(/^[ \t]*async function submitCheckout\(/m);
const end = updated.search(/^[ \t]*function orderMessage\(/m);
if (start < 0 || end < start) stop('submitCheckout function nahi mila.');
const fixed = decode(NEW_CHECKOUT);
if (updated.slice(start, end).trim() !== fixed.trim()) {
  if (!/function say\(/.test(updated)) stop('say() function nahi mila.');
  updated = updated.slice(0, start) + fixed + updated.slice(end);
}
updated = updated.replace('disabled={checkoutBusy || cartHasDifferentCity}', 'type="submit" disabled={checkoutBusy}');
if (updated !== current) changes.push([market, updated]);

const formText = read(form);
if (!formText.includes("'../lib/whatsapp-url'")) {
  if (!formText.includes("'../lib/whatsapp'")) stop('WhatsAppForm.tsx mein whatsapp import nahi mila.');
  changes.push([form, formText.replace("'../lib/whatsapp'", "'../lib/whatsapp-url'")]);
}

for (const [file, text] of changes) {
  if (fs.existsSync(file) && !fs.existsSync(file + '.bak')) fs.copyFileSync(file, file + '.bak');
  fs.writeFileSync(file, text, 'utf8');
  console.log('OK  ' + path.relative(process.cwd(), file));
}
console.log('Ho gaya. Ab browser refresh karein. Purani files .bak naam se mehfooz hain.');