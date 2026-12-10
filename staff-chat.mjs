export function attachStaffChat({getContext, request, updateOutbox}) {
  const panel = document.createElement('section');
  panel.className = 'staff-chat-panel';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Staff Chat');
  panel.innerHTML = `<header><strong>Staff Chat</strong><button type="button" data-chat-close aria-label="Close chat">×</button></header>
    <div class="staff-chat-directory"><input type="search" aria-label="Find staff" placeholder="Find staff"><div class="staff-chat-people"></div></div>
    <div class="staff-chat-conversation"><b data-chat-person>Select a staff member</b><div class="staff-chat-messages" role="log"></div>
    <form hidden><input aria-label="Message" placeholder="Write a message" required maxlength="4000"><button>Send</button></form>
    <div class="staff-chat-pending" aria-label="Queued messages"></div><small role="status"></small> <button type="button" data-chat-retry hidden>Retry</button></div>`;
  const bubbles = document.createElement('div');
  bubbles.className = 'staff-chat-bubbles';
  bubbles.setAttribute('aria-label', 'Unread staff chats');
  document.body.append(bubbles, panel);
  const search = panel.querySelector('[type=search]');
  const personName = panel.querySelector('[data-chat-person]');
  const people = panel.querySelector('.staff-chat-people');
  const messages = panel.querySelector('.staff-chat-messages');
  const status = panel.querySelector('[role=status]');
  const retry = panel.querySelector('[data-chat-retry]');
  const pending = panel.querySelector('.staff-chat-pending');
  const dayFormat = new Intl.DateTimeFormat('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium'});
  const form = panel.querySelector('form');
  const renderPending = items => {
    pending.replaceChildren(...items.filter(item => item.peer === peer).map(item => {
      const row = document.createElement('div');
      row.textContent = item.body + ' · Pending';
      return row;
    }));
  };
  retry.onclick = () => void refresh();
  const input = form.querySelector('input');
  let scope = '';
  let peer = '';
  let roster = [];
  let running = false;
  let messageSignature = '';
  let lastRead = 0;
  let refreshQueued = false;

  function close() {
    panel.hidden = true;
    peer = '';
    personName.textContent = 'Select a staff member';
    form.hidden = true;
    pending.replaceChildren();
    retry.hidden = true;
    input.value = '';
    lastRead = 0;
    messageSignature = '';
    messages.replaceChildren();
  }

  function matchContext() {
    const current = getContext();
    const next = current?.scope || '';
    if (next !== scope) {
      close();
      roster = [];
      search.value = '';
      people.replaceChildren();
      bubbles.replaceChildren();
      status.textContent = '';
      scope = next;
    }
    return current;
  }

  function openPerson(id) {
    if (!matchContext()) return;
    panel.hidden = false;
    if (peer !== id) {
      peer = id;
      input.value = '';
      lastRead = 0;
      messageSignature = '';
      messages.replaceChildren();
    }
    personName.textContent = roster.find(person => person.id === id)?.name || 'Staff member';
    form.hidden = false;
    input.focus();
    void refresh();
  }

  function refreshRoster(next, force = false) {
    if (!force && JSON.stringify(next) === JSON.stringify(roster) && people.childElementCount) return;
    roster = next;
    const query = search.value.trim().toLowerCase();
    const filtered = roster.filter(person => person.name.toLowerCase().includes(query));
    for (const [container, entries] of [[people, filtered], [bubbles, roster.filter(person => person.unread).slice(0, 4)]]) {
      container.replaceChildren(...entries.map(person => {
        const button = document.createElement('button');
        button.type = 'button';
        const initials = document.createElement('span');
        initials.className = 'staff-chat-initials';
        initials.textContent = person.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
        const caption = document.createElement('span');
        caption.textContent = person.name + (person.unread ? ' · ' + person.unread : '');
        button.append(initials, caption);
        button.setAttribute('aria-pressed', String(peer === person.id));
        button.onclick = () => {openPerson(person.id);refreshRoster(roster,true);};
        return button;
      }));
    }
    if (!filtered.length) people.textContent = roster.length ? 'No staff match your search.' : 'No active staff accounts yet.';
  }

  search.oninput = () => refreshRoster(roster,true);

  async function refresh() {
    const context = matchContext();
    if (!context) return;
    if (running) {refreshQueued = true; return;}
    renderPending(context.outbox);
    if (!navigator.onLine) {
      status.textContent = 'Offline. Queued messages send when you reconnect.';
      return;
    }
    running = true;
    retry.hidden = true;
    const same = () => matchContext()?.scope === context.scope;
    try {
      let sendError = '';
      let sentCount = 0;
      for (const message of context.outbox.slice(0, 8)) {
        status.textContent = 'Sending…';
        try {
          await request(context, 'staffChatSend', message);
          if (!same()) return;
          await updateOutbox(context, items => items.filter(item => item.messageId !== message.messageId));
          sentCount++;
        } catch (error) {
          if (!same()) return;
          sendError ||= error.message;
          if (!/Staff member is unavailable|storage limit/.test(error.message)) break;
        }
      }
      if (!same()) return;
      renderPending(matchContext().outbox);
      const next = await request(context, 'staffChatList');
      if (!same()) return;
      refreshRoster(next);
      status.textContent = sendError ? 'Message still pending. ' + sendError : sentCount ? 'Message sent.' : '';
      retry.hidden = !sendError;
      const selected = peer;
      if (panel.hidden || !selected) return;
      const result = await request(context, 'staffChatOpen', {peer: selected});
      if (!same() || selected !== peer || panel.hidden) return;
      const signature = JSON.stringify(result);
      if (signature !== messageSignature) {
        messageSignature = signature;
        let previousDay = '';
        messages.replaceChildren(...result.messages.flatMap(message => {
          const row = document.createElement('div');
          row.className = message.from === context.actorId ? 'mine' : 'theirs';
          row.textContent = message.body;
          const time = document.createElement('small');
          const sentAt = new Date(message.at);
          time.textContent = sentAt.toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) +
            (message.from === context.actorId ? (result.seen >= message.number ? ' · ✓✓ Seen' : ' · ✓ Sent') : '');
          const reactions = document.createElement('span');
          reactions.className = 'staff-chat-reactions';
          for (const emoji of ['👍','❤️','😂','🎉','😮']) {
            const control = document.createElement('button');
            control.type = 'button';
            const count = Object.values(message.reactions || {}).filter(value => value === emoji).length;
            const mine = message.reactions?.[context.actorId] === emoji;
            control.textContent = emoji + (count ? ' ' + count : '');
            control.setAttribute('aria-pressed',String(mine));
            control.onclick = async () => {
              if (!same() || selected !== peer) return;
              try {
                await request(context,'staffChatReact',{peer:selected,messageId:message.id,emoji:mine ? '' : emoji});
                void refresh();
              } catch (error) {
                if (same()) status.textContent = error.message;
              }
            };
            reactions.append(control);
          }
          const picker = document.createElement('details');
          const label = document.createElement('summary');
          label.textContent = 'React';
          picker.append(label,reactions);
          row.append(time,picker);
          const day = dayFormat.format(sentAt);
          if (day === previousDay) return [row];
          previousDay = day;
          const divider = document.createElement('p');
          divider.className = 'staff-chat-day';
          divider.textContent = day;
          return [divider,row];
        }));
        messages.scrollTop = messages.scrollHeight;
      }
      const latest = result.messages.at(-1)?.number || 0;
      if (!document.hidden && latest > lastRead) {
        await request(context, 'staffChatRead', {peer: selected, number: latest});
        if (same() && selected === peer) lastRead = latest;
      }
    } catch (error) {
      if (same()) {
        status.textContent = error.message;
        retry.hidden = false;
      }
    } finally {
      running = false;
      if (refreshQueued) {refreshQueued = false; void refresh();}
    }
  }

  panel.querySelector('[data-chat-close]').onclick = close;
  form.onsubmit = async event => {
    event.preventDefault();
    const context = matchContext();
    const body = input.value.trim();
    if (!context || !peer || !body) return;
    const selected = peer;
    const submit = form.querySelector('button');
    submit.disabled = true;
    try {
      const item = {peer: selected, body, messageId: crypto.randomUUID()};
      await updateOutbox(context, items => [...items, item]);
      if (matchContext()?.scope !== context.scope) return;
      if (selected === peer && input.value.trim() === body) input.value = '';
      renderPending(matchContext().outbox);
      status.textContent = navigator.onLine ? 'Queued for sending.' : 'Saved on this device. Waiting for internet.';
      void refresh();
    } catch (error) {
      if (matchContext()?.scope === context.scope) status.textContent = error.message;
    } finally {submit.disabled = false;}
  };
  window.addEventListener('online', () => void refresh());
  window.addEventListener('offline', () => void refresh());
  document.addEventListener('visibilitychange', () => {if (!document.hidden) void refresh();});
  window.setInterval(() => {if (!document.hidden) void refresh();}, 5000);
  return {
    mountPage(container) {
      if (!container || !matchContext()) return;
      panel.classList.add('full-chat-page');
      container.append(panel);
      panel.hidden = false;
      void refresh();
    },
    detachPage() {
      if (!panel.classList.contains('full-chat-page')) return;
      panel.classList.remove('full-chat-page');
      panel.hidden = true;
      document.body.append(panel);
    },
    reset() {matchContext();}
  };
}
