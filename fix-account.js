const fs = require('fs');
const file = process.argv[2] || 'app/page.tsx';
const original = fs.readFileSync(file, 'utf8');
const crlf = original.includes('\r\n');
let code = original.replace(/\r\n/g, '\n');

function replaceRange(name, start, end, text) {
  const from = code.indexOf(start);
  if (from === -1 || code.indexOf(start, from + 1) !== -1) throw new Error(name + ': jagah nahi mili (ya ek se zyada)');
  const to = code.indexOf(end, from + start.length);
  if (to === -1) throw new Error(name + ': end nahi mila');
  code = code.slice(0, from) + text + code.slice(to);
}

// 1. Temporary client par signOut mat karo
replaceRange('Change 1', 'if (!retainPendingStorage) {', 'setAccountBusy(false);',
`if (!retainPendingStorage) {
        // signOut mat karein: ye saved account ka session bhi khatam kar deta hai
        Object.keys(localStorage)
          .filter(item => item.startsWith(pendingKey))
          .forEach(item => localStorage.removeItem(item));
      }
      `);

// 2. Refresh hua token saved account mein bhi save karo
const oldLine = "if (event === 'TOKEN_REFRESHED' && !identityChanged) return;";
replaceRange('Change 2', oldLine, '\n',
`if (event === 'TOKEN_REFRESHED' && !identityChanged) {
        if (nextSession) window.setTimeout(() => void rememberAccountSession(nextSession), 0);
        return;
      }`);

// 3. Switch se pehle latest session save karo
replaceRange('Change 3', 'const currentClient = getAccountAuthClient(session.user.id);', 'const targetClient = getAccountAuthClient(userId);',
`const live = await db.auth.getSession();
      if (live.error) throw live.error;
      const current = live.data.session ?? session;
      const currentClient = getAccountAuthClient(current.user.id);
      const currentStored = await currentClient.auth.getSession();
      if (currentStored.error) throw currentStored.error;
      if (currentStored.data.session?.access_token !== current.access_token) {
        const { error } = await currentClient.auth.setSession({
          access_token: current.access_token,
          refresh_token: current.refresh_token,
        });
        if (error) throw error;
      }

      `);

fs.writeFileSync(file + '.backup', original);
fs.writeFileSync(file, crlf ? code.replace(/\n/g, '\r\n') : code);
console.log('Ho gaya. 3 changes lag gaye. Backup: ' + file + '.backup');