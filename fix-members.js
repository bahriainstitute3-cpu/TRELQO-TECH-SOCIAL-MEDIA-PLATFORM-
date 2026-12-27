const fs = require('fs');
const file = ['app/page.tsx', 'src/app/page.tsx'].find(f => fs.existsSync(f));
if (!file) { console.log('page.tsx nahi mili. Script ko project folder se chalao.'); process.exit(1); }
const original = fs.readFileSync(file, 'utf8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';
let code = original.replace(/\r\n/g, '\n');
const fail = what => { console.log('Nahi mila: ' + what + '. File change nahi ki.'); process.exit(1); };
const swap = (from, to, what) => { if (!code.includes(from)) fail(what); code = code.replace(from, () => to); };

if (!code.includes("from 'react-dom'")) {
  swap("'use client';\n", "'use client';\n\nimport { createPortal } from 'react-dom';\n", 'use client');
}
if (!code.includes('allConversationMembers, setConversationMembers')) {
  swap('const [conversationMembers, setConversationMembers] = useState<ConversationMember[]>([]);',
    `const [allConversationMembers, setConversationMembers] = useState<ConversationMember[]>([]);
  const conversationMembers = useMemo(
    () => allConversationMembers.filter(member => member.conversation_id === activeConversation),
    [allConversationMembers, activeConversation],
  );`, 'conversationMembers state');
}
code = code.replace('const ownMember = conversationMembers.find(member => member.conversation_id === conversation.id',
  'const ownMember = allConversationMembers.find(member => member.conversation_id === conversation.id');
code = code.replace('conversationUserSettings, conversationMembers]);', 'conversationUserSettings, allConversationMembers]);');

const panel = `{groupMembersOpen && selectedConversation?.is_group && createPortal(
  <div className="modal-backdrop" role="presentation" onClick={() => setGroupMembersOpen(false)}>
    <section className="modal card" role="dialog" aria-modal="true" aria-label="Group members" onClick={event => event.stopPropagation()}
      style={{ display: 'flex', flexDirection: 'column', gap: 12, width: 'min(440px, 92vw)', maxHeight: '80dvh', overflowY: 'auto' }}>
      <div className="profile-section-heading" style={{ flexShrink: 0 }}>
        <h2>Members ({conversationMembers.filter(member => member.status !== 'declined').length})</h2>
        <button type="button" className="text-button" onClick={() => setGroupMembersOpen(false)}>Close</button>
      </div>
      {conversationMembers.some(member => member.user_id === session.user.id && member.role === 'admin') && (
        <div className="group-title-edit" style={{ flexShrink: 0 }}>
          <FormInput aria-label="Group name" value={newGroupTitle} onChange={event => setNewGroupTitle(event.target.value)} maxLength={80} placeholder="Group name" />
          <button className="button button-small" disabled={!newGroupTitle.trim()} onClick={() => void updateGroupTitle()}>Save name</button>
        </div>
      )}
      {conversationMembers.filter(member => member.status !== 'declined').map(member => {
        const person = profilesById[member.user_id];
        const ownRole = conversationMembers.find(item => item.user_id === session.user.id)?.role;
        return <div className="group-member-row" key={member.user_id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, minHeight: 48 }}>
          <Avatar name={person?.name ?? 'Member'} src={person?.avatar_url} />
          <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            <strong>{person?.name ?? 'Member'}</strong>
            <small className="muted">{member.role}{member.status === 'pending' ? ' · invited' : ''}</small>
          </span>
          {(ownRole === 'admin' && member.user_id !== session.user.id || member.user_id === session.user.id && member.role !== 'admin') &&
            <button className="text-button danger" onClick={() => void manageGroupMember(member.user_id, 'remove')}>{member.user_id === session.user.id ? 'Leave' : 'Remove'}</button>}
        </div>;
      })}
      {conversationMembers.some(member => member.user_id === session.user.id && member.role === 'admin') &&
        <button className="button button-outline button-small" style={{ flexShrink: 0 }} onClick={() => { setGroupMembersOpen(false); setGroupInviteMode(true); setNewGroupOpen(true); }}>＋ Add member</button>}
    </section>
  </div>,
  document.body
)}
                    `;
const start = code.indexOf('{groupMembersOpen && selectedConversation?.is_group &&');
const end = code.indexOf('<div className="chat-search-row">', start);
if (start < 0 || end < 0) fail('members panel');
code = code.slice(0, start) + panel + code.slice(end);

if (!fs.existsSync(file + '.backup')) fs.writeFileSync(file + '.backup', original);
fs.writeFileSync(file, code.replace(/\n/g, eol));
console.log('Ho gaya: ' + file + ' theek kar di. Backup: ' + file + '.backup');
