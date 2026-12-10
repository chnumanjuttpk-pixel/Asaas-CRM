import {installBubbleDrag} from './movable-bubble.mjs';
import {attachStaffCalls} from './staff-call.mjs';

export function attachStaffChat({getContext, request, updateOutbox, verifyDevice, openNotifications, previewCall}) {
  const tones = {Soft:[440,554], Bell:[698,880], Digital:[480,720,480], Off:[]};
  let audio;
  const soundKey = (context,kind) => 'asaas-chat-sound:' + JSON.stringify([context.companyId,context.actorId,kind]);
  function chosenSound(context,kind) {
    try {
      const value = localStorage.getItem(soundKey(context,kind));
      if (Object.hasOwn(tones,value)) return value;
    } catch {}
    return kind === 'call' ? 'Bell' : 'Soft';
  }
  function playSound(kind, name) {
    const context = getContext();
    if (!context) return;
    const notes = tones[name || chosenSound(context,kind)];
    if (!notes?.length) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      audio ||= new Audio();
      void audio.resume().catch(() => {});
      const start = audio.currentTime;
      notes.forEach((note,index) => {
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        const at = start + index * .13;
        oscillator.frequency.value = note;
        gain.gain.setValueAtTime(.075,at);
        gain.gain.exponentialRampToValueAtTime(.001,at + .16);
        oscillator.connect(gain).connect(audio.destination);
        oscillator.start(at);
        oscillator.stop(at + .17);
      });
    } catch {}
  }
  const panel = document.createElement('section');
  panel.className = 'staff-chat-panel';
  panel.addEventListener('pointerdown',() => {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      audio ||= new Audio();
      void audio.resume().catch(() => {});
    } catch {}
  },{once:true});
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Staff Chat');
  panel.innerHTML = `<header><strong>Quick chat</strong><button type="button" data-chat-close aria-label="Close chat">×</button></header>
    <div class="staff-chat-directory">
      <div class="staff-inbox-title"><strong>Inbox</strong><button type="button" data-chat-group>New group</button></div>
      <input type="search" aria-label="Find staff" placeholder="Search by name or @username">
      <div class="staff-inbox-filters" aria-label="Filter conversations">
        <button type="button" data-inbox-filter="all" aria-pressed="true">All</button>
        <button type="button" data-inbox-filter="unread" aria-pressed="false">Unread</button>
        <button type="button" data-inbox-filter="group" aria-pressed="false">Groups</button><button type="button" data-inbox-filter="requests" aria-pressed="false">Requests</button>
      </div>
      <div class="staff-chat-people"></div>
      <div class="staff-inbox-tools"><button type="button" data-chat-history hidden>Staff Chat History</button><button type="button" data-chat-alerts>Phone notifications</button><button type="button" data-chat-sounds>Sounds</button><button type="button" data-chat-my-art>My profile</button></div>
    </div>
    <div class="staff-chat-conversation">
      <div class="staff-thread-top"><button type="button" data-chat-back aria-label="Back to conversations">←</button>
        <div class="staff-thread-identity"><button type="button" data-chat-person>Select a staff member</button><small data-chat-presence></small></div>
        <div class="staff-thread-tools"><button type="button" data-chat-gallery hidden>Media</button></div>
      </div>
      <div data-chat-locked hidden></div>
      <div class="staff-chat-selection" hidden><strong data-chat-count></strong><button type="button" data-chat-all>Select all</button><button type="button" data-chat-forward>Forward</button><button type="button" data-chat-delete>Delete</button><button type="button" data-chat-cancel>Cancel</button></div>
      <div class="staff-chat-pages"><button type="button" data-chat-older hidden>Load older messages</button><button type="button" data-chat-latest hidden>Back to latest</button></div>
      <div class="staff-chat-messages" role="log"></div>
      <div class="staff-chat-pending" aria-label="Queued messages"></div>
      <div class="staff-chat-send-status"><small role="status"></small><button type="button" data-chat-retry hidden>Retry</button></div>
      <form hidden><input aria-label="Message" placeholder="Write a message" maxlength="4000">
        <button type="button" data-chat-attach aria-label="Attach photo or video">＋</button><button type="button" data-chat-drive aria-label="Share large file from Google Drive" title="Share large file from Google Drive">Drive</button><input type="file" data-chat-file accept="image/png,image/jpeg,image/webp,video/mp4,video/webm" hidden>
        <button type="button" data-chat-emoji aria-label="Add emoji">☺</button><button type="button" data-chat-sticker aria-label="Send sticker">★</button><button>Send</button></form>
    </div>`;
  const bubbles = document.createElement('div');
  bubbles.className = 'staff-chat-bubbles';
  bubbles.setAttribute('aria-label', 'Unread staff chats');
  document.body.append(bubbles, panel);
  const bubbleDrag = installBubbleDrag({
    dockSelector:'.staff-chat-bubbles',triggerSelector:'.staff-chat-bubbles button',
    storageKey:'asaas-staff-bubble-position-v1'
  });
  const search = panel.querySelector('[type=search]');
  let inboxFilter = 'all';
  for (const control of panel.querySelectorAll('[data-inbox-filter]')) {
    control.onclick = () => {
      inboxFilter = control.dataset.inboxFilter;
      for (const option of panel.querySelectorAll('[data-inbox-filter]')) {
        option.setAttribute('aria-pressed',String(option === control));
      }
      refreshRoster(roster,true);
    };
  }
  const personName = panel.querySelector('[data-chat-person]');
  const presenceLabel = panel.querySelector('[data-chat-presence]');
  const historyButton = panel.querySelector('[data-chat-history]');
  const alertButton = panel.querySelector('[data-chat-alerts]');
  alertButton.hidden = !openNotifications;
  alertButton.onclick = async () => {
    try {await openNotifications();}
    catch (error) {report(error);}
  };
  let profile = {};
  let lastPresenceAt = 0;
  let lastTypingAt = 0;

  function sendPresence(typing) {
    const context = matchContext();
    if (!context || panel.hidden || !peer || !navigator.onLine) return;
    void request(context,'staffChatPresence',{peer,typing}).catch(() => {});
  }
  const people = panel.querySelector('.staff-chat-people');
  const older = panel.querySelector('[data-chat-older]');
  const latestButton = panel.querySelector('[data-chat-latest]');
  let olderBefore = null;
  let historyBefore = null;
  function resetPages() {
    olderBefore = historyBefore = null;
    older.hidden = latestButton.hidden = true;
  }
  older.onclick = () => {
    if (!olderBefore) return;
    historyBefore = olderBefore;
    messageSignature = '';
    void refresh();
  };
  latestButton.onclick = () => {
    historyBefore = null;
    messageSignature = '';
    void refresh();
  };
  const messages = panel.querySelector('.staff-chat-messages');
  window.addEventListener('pointerdown',event => {
    if (event.target.closest?.('.staff-chat-reactions')) return;
    for (const menu of messages.querySelectorAll('.staff-chat-reactions:not([hidden])')) menu.hidden = true;
  });
  const status = panel.querySelector('[role=status]');
  const retry = panel.querySelector('[data-chat-retry]');
  const pending = panel.querySelector('.staff-chat-pending');
  const dayFormat = new Intl.DateTimeFormat('en-PK',{timeZone:'Asia/Karachi',dateStyle:'medium'});
  const form = panel.querySelector('form');
  const renderPending = items => {
    const context = getContext();
    if (context && lockEnabled(context,peer) && unlocked !== peer) {pending.replaceChildren();return;}
    const pendingItems = stagingMessage && !items.some(item=>item.messageId===stagingMessage.messageId) ?
      [...items,stagingMessage] : items;
    const queued = pendingItems.filter(item => item.peer === peer && !confirmedSends.has(item.messageId));
    const sent = [...confirmedSends.values()].filter(item => item.peer === peer);
    pending.replaceChildren(...[...sent,...queued].map(item => {
      const row = document.createElement('div');
      row.textContent = (item.body || item.sticker || item.attachment?.name || 'Attachment') +
        (confirmedSends.has(item.messageId) ? ' · Sent' : item.failed ? ' · Failed' : ' · Pending');
      if (item.failed && !confirmedSends.has(item.messageId)) {
        const update = async change => {
          try {
            await updateOutbox(context,list => list.flatMap(entry =>
              entry.messageId === item.messageId ? change(entry) : [entry]));
            if (matchContext()?.scope !== context.scope) return;
            renderPending(matchContext().outbox);
            void flushOutbox();
          } catch (error) {report(error);}
        };
        const reason = document.createElement('small');
        reason.textContent = item.failed;
        row.append(reason,button('Retry',() => update(entry => [{...entry,failed:undefined}])),
          button('Remove',() => update(() => [])));
        if (item.body) row.append(button('Edit',() => {
          const field = document.createElement('textarea');
          field.value = item.body;
          field.maxLength = 4000;
          field.setAttribute('aria-label','Edit failed message');
          prompt('Edit failed message',[field,button('Send again',() => {
            if (!field.value.trim()) return;
            void update(entry => [{...entry,body:field.value.trim(),failed:undefined}]);
            dialog.close();
          })]);
          field.focus();
        }));
      }
      return row;
    }));
  };
  retry.onclick = () => {void flushOutbox();void refresh(true);};
  const input = form.querySelector('input');
  function driveMediaLink(value) {
    try {
      const url = new URL(value.trim());
      if (url.origin !== 'https://drive.google.com' || url.username || url.password) return null;
      const isFile = /^\/file\/d\/[\w-]+(?:\/view)?\/?$/.test(url.pathname);
      const isOpen = url.pathname === '/open' && /^[\w-]+$/.test(url.searchParams.get('id') || '');
      return isFile || isOpen ? url.href : null;
    } catch {return null;}
  }

  panel.querySelector('[data-chat-drive]').onclick = () => {
    const context = matchContext();
    const target = peer;
    if (!context || !target) return;
    const help = document.createElement('p');
    help.textContent = 'Upload your file in Google Drive, give the recipient Viewer access, then paste the file link.';
    const upload = document.createElement('a');
    upload.textContent = 'Open Google Drive';
    upload.href = 'https://drive.google.com/drive/my-drive';
    upload.target = '_blank';
    upload.rel = 'noopener';
    const field = document.createElement('input');
    field.type = 'url';
    field.setAttribute('aria-label','Google Drive file link');
    const error = document.createElement('small');
    const send = button('Send Drive file',async () => {
      const body = driveMediaLink(field.value);
      if (!body) {error.textContent = 'Paste a Google Drive file link.';return;}
      if (matchContext()?.scope !== context.scope || target !== peer) return;
      send.disabled = true;
      try {
        await updateOutbox(context,items => [...items,{peer:target,body,messageId:crypto.randomUUID()}]);
        if (matchContext()?.scope !== context.scope) return;
        if (error.isConnected) dialog.close();
        playSound('send');
        renderPending(matchContext().outbox);
        void flushOutbox();
      } catch (issue) {error.textContent = issue.message;send.disabled = false;}
    });
    prompt('Share large media',[help,upload,field,error,send]);
  };
  const fileInput = form.querySelector('[data-chat-file]');
  panel.querySelector('[data-chat-attach]').onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files[0];
    if (file?.size > 500000) {
      fileInput.value = '';
      status.textContent = 'Direct attachment limit is 500 KB. Use Drive for large photos or videos.';
      return;
    }
    if (file) status.textContent = 'Attached: ' + file.name;
  };
  const readFile = file => new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({name:file.name,data:reader.result});
    reader.onerror = () => reject(new Error('Could not read the attachment.'));
    reader.readAsDataURL(file);
  });
  let scope = '';
  let peer = '';
  let roster = [];
  let running = false;
  let messageSignature = '';
  let rosterLoaded = false;
  const confirmedSends = new Map();
  let stagingMessage;
  let lastRead = 0;
  let lastDelivered = 0;
  let refreshQueued = false;

  const selectedIds = new Set();
  let visibleMessages = [];
  const dialog = document.createElement('dialog');
  dialog.className = 'staff-chat-dialog';
  document.body.append(dialog);
  const isBackdrop = event => {
    const bounds = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < bounds.left || event.clientX >= bounds.right ||
      event.clientY < bounds.top || event.clientY >= bounds.bottom);
  };
  let startedOutside = false;
  dialog.addEventListener('pointerdown',event => {startedOutside = isBackdrop(event);});
  dialog.addEventListener('click',event => {
    if (startedOutside && isBackdrop(event)) dialog.close();
    startedOutside = false;
  });

  const selection = panel.querySelector('.staff-chat-selection');
  const galleryButton = panel.querySelector('[data-chat-gallery]');
  const button = (label, handler) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.onclick = handler;
    return node;
  };

  function prompt(title, fields) {
    const heading = document.createElement('h2');
    heading.textContent = title;
    dialog.replaceChildren(heading,...fields,button('Cancel',() => dialog.close()));
    if (!dialog.open) dialog.showModal();
  }

  function updateSelection() {
    selection.hidden = !selectedIds.size;
    selection.querySelector('[data-chat-count]').textContent = selectedIds.size + ' selected';
    for (const row of messages.querySelectorAll('[data-message-id]')) {
      row.classList.toggle('selected-message',selectedIds.has(row.dataset.messageId));
    }
  }

  function selectMessage(id) {
    if (selectedIds.has(id)) selectedIds.delete(id);
    else selectedIds.add(id);
    updateSelection();
  }

  const report = error => {status.textContent = error.message;};

  const lockPanel = panel.querySelector('[data-chat-locked]');
  let unlocked = '';
  let lockRevision = 0;
  const chatKey = (context,id) => 'asaas-chat-lock:' + JSON.stringify([context.companyId,context.actorId,id]);
  function lockEnabled(context,id) {
    try {return localStorage.getItem(chatKey(context,id)) === '1';}
    catch {return false;}
  }

  function changeChatLock(context,id,enable) {
    if (enable) localStorage.setItem(chatKey(context,id),'1');
    else localStorage.removeItem(chatKey(context,id));
    unlocked = '';
    lockRevision++;
    dialog.close();
    openPerson(id);
  }

  const pinKey = context => 'asaas-custom-chat-pin:' + JSON.stringify([context.companyId,context.actorId]);
  const pinAttemptKey = context => pinKey(context) + ':attempt';
  async function pinDigest(pin,salt) {
    const material = await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
    const bytes = new Uint8Array(await crypto.subtle.deriveBits(
      {name:'PBKDF2',hash:'SHA-256',salt:new Uint8Array(salt),iterations:600000},material,256));
    return Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  }

  async function checkChatPin(context,pin) {
    const stored = JSON.parse(localStorage.getItem(pinKey(context)) || 'null');
    if (!stored) return verifyDevice(context,pin);
    const attempts = JSON.parse(localStorage.getItem(pinAttemptKey(context)) || 'null');
    const now = Date.now();
    if (attempts?.until > now && attempts.count >= 5) throw new Error('Too many attempts. Try again in one minute.');
    if (await pinDigest(pin,stored.salt) !== stored.digest) {
      localStorage.setItem(pinAttemptKey(context),JSON.stringify({
        count:attempts?.until > now ? attempts.count + 1 : 1,until:now+60000
      }));
      throw new Error('Chat PIN is incorrect.');
    }
    localStorage.removeItem(pinAttemptKey(context));
  }

  function changePin(context) {
    const field = label => {
      const input = document.createElement('input');
      input.type = 'password';
      input.inputMode = 'numeric';
      input.autocomplete = 'off';
      input.placeholder = label;
      input.setAttribute('aria-label',label);
      return input;
    };
    const current = field('CRM device PIN');
    const next = field('New chat PIN');
    const confirm = field('Confirm chat PIN');
    const error = document.createElement('p');
    error.setAttribute('role','status');
    const save = button('Save chat PIN',async () => {
      if (!/^[0-9]{6,12}$/.test(next.value) || next.value !== confirm.value) {
        error.textContent = 'Enter the same 6–12 digit chat PIN twice.';
        return;
      }
      if (!current.value) {error.textContent = 'Enter your CRM device PIN.';return;}
      save.disabled = true;
      try {
        await verifyDevice(context,current.value);
        const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)));
        const digest = await pinDigest(next.value,salt);
        if (matchContext()?.scope !== context.scope || !dialog.open) return;
        localStorage.setItem(pinKey(context),JSON.stringify({salt,digest}));
        localStorage.removeItem(pinAttemptKey(context));
        unlocked = '';
        dialog.close();
        if (peer) openPerson(peer);
        status.textContent = 'Chat PIN saved on this device.';
      } catch (failure) {error.textContent = failure.message;}
      finally {save.disabled = false;}
    });
    prompt('Change chat PIN',[current,next,confirm,error,save]);
  }

  function verifyChat(context,id,remove=false) {
    const field = document.createElement('input');
    field.type = 'password';
    const label = localStorage.getItem(pinKey(context)) ? 'Chat PIN' : 'CRM device PIN';
    field.placeholder = label;
    field.setAttribute('aria-label',label);
    field.inputMode = 'numeric';
    field.autocomplete = 'off';
    const errorLabel = document.createElement('p');
    errorLabel.setAttribute('role','status');
    let verifying = false;
    const perform = async pin => {
      if (verifying) return;
      if (pin !== undefined && !pin) {errorLabel.textContent = 'Enter your CRM device PIN.';return;}
      verifying = true;
      try {
        if (pin === undefined) await verifyDevice(context);
        else await checkChatPin(context,pin);
        if (!dialog.open || matchContext()?.scope !== context.scope || peer !== id) return;
        if (remove) {changeChatLock(context,id,false);return;}
        unlocked = id;
        lockRevision++;
        dialog.close();
        openPerson(id);
      } catch (error) {errorLabel.textContent = error.message;}
      finally {verifying = false;}
    };
    const controls = [field,button('Unlock with PIN',() => perform(field.value)),errorLabel];
    if (context.biometric) controls.push(button('Use device verification',() => perform(undefined)));
    field.onkeydown = event => {if(event.key === 'Enter') void perform(field.value);};
    prompt(remove ? 'Remove this device’s chat lock' : 'Unlock chat',controls);
    field.focus();
  }


  function artField(label,kind,context,target) {
    const field = document.createElement('label');
    field.textContent = label;
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/jpeg,image/png,image/webp';
    field.append(file);
    file.onchange = async () => {
      try {
        const item = file.files[0];
        if (!item) return;
        if (item.size > 75000) throw new Error('Choose a photo up to 75 KB.');
        const artwork = await readFile(item);
        if (matchContext()?.scope !== context.scope) return;
        await request(context,'staffChatArtwork',{kind,peer:target,image:artwork.data});
        if (matchContext()?.scope !== context.scope) return;
        dialog.close();
        void refresh();
      } catch (error) {dialog.close();report(error);}
    };
    return field;
  }

  const soundsButton = panel.querySelector('[data-chat-sounds]');
  soundsButton.onclick = () => {
    const context = matchContext();
    if (!context) return;
    const rows = [['send','Send message'],['notification','New message'],['call','Incoming call']].map(([kind,title]) => {
      const row = document.createElement('label');
      const select = document.createElement('select');
      select.setAttribute('aria-label',title);
      for (const name of Object.keys(tones)) select.add(new Option(name,name));
      select.value = chosenSound(context,kind);
      select.onchange = () => {
        try {
          localStorage.setItem(soundKey(context,kind),select.value);
          playSound(kind,select.value);
        } catch (error) {report(error);}
      };
      row.append(title,select,button('Preview',() => playSound(kind,select.value)));
      return row;
    });
    const note = document.createElement('p');
    note.textContent = 'Sounds apply on this device while Asaas is open. Background alerts use your phone’s notification sound.';
    prompt('Chat sounds',[...rows,note]);
  };

  panel.querySelector('[data-chat-my-art]').onclick = () => {
    const context = matchContext();
    if (!context) return;
    const field = document.createElement('input');
    field.setAttribute('aria-label','Chat username');
    field.placeholder = '@username';
    field.maxLength = 25;
    field.autocomplete = 'off';
    const error = document.createElement('small');
    const save = button('Save username',async () => {
      save.disabled = true;
      try {
        const result = await request(context,'staffChatList',{contactAction:'saveUsername',username:field.value});
        if (matchContext()?.scope === context.scope && field.isConnected) {
          field.value = '@' + result.username;
          error.textContent = 'Username saved.';
        }
      } catch (issue) {error.textContent = issue.message;}
      finally {save.disabled = false;}
    });
    save.disabled = true;
    prompt('My chat profile',[field,save,error,artField('Profile photo','photo',context),artField('Cover photo','cover',context)]);
    request(context,'staffChatList',{contactAction:'myUsername'}).then(result => {
      if (!field.isConnected) return;
      if (typeof result?.username !== 'string') throw new Error('Deploy the updated StaffChat.gs first.');
      field.value = result.username ? '@' + result.username : '';
      save.disabled = false;
    }).catch(issue => {if (field.isConnected) error.textContent = issue.message;});
  };
  personName.onclick = () => {
    if (!matchContext() || !peer) return;
    const items = [];
    for (const [key,alt] of [['cover','Cover photo'],['photo','Profile photo']]) {
      if (!profile[key]) continue;
      const image = document.createElement('img');
      image.src = profile[key];
      image.alt = alt;
      image.style.maxWidth = key === 'cover' ? '100%' : '96px';
      items.push(image);
    }
    items.push(button('Shared media',() => galleryButton.click()),button('Chat preferences',openConversationSettings));
    prompt(personName.textContent,items);
  };

  historyButton.onclick = async () => {
    const context = matchContext();
    if (!context?.owner) return;
    const loading = document.createElement('p');
    loading.textContent = 'Loading staff conversations…';
    prompt('Staff Chat History',[loading]);
    try {
      const records = await request(context,'staffChatHistory',{});
      if (matchContext()?.scope !== context.scope || !dialog.open || !loading.isConnected) return;
      const openThread = thread => button(thread.name + ' · ' + thread.count,async () => {
        try {
          const rows = await request(context,'staffChatHistory',{thread:thread.id});
          if (matchContext()?.scope !== context.scope) return;
          prompt(thread.name,[button('Back to staff',listStaff),...rows.map(row => {
            const text = document.createElement('p');
            text.textContent = row.sender + ' · ' + dayFormat.format(new Date(row.at)) +
              (row.deleted ? ' · Deleted' : '') + ': ' + (row.body || row.attachment || 'Attachment');
            if (row.attachment) text.append(button('Open attachment',async () => {
              try {
                const result = await request(context,'staffChatHistory',{thread:thread.id,messageId:row.id});
                if (matchContext()?.scope !== context.scope) return;
                const item = document.createElement(result.mime.startsWith('video/') ? 'video' : 'img');
                item.src = result.data;
                item.style.maxWidth = '100%';
                if (item.tagName === 'VIDEO') item.controls = true;
                else item.alt = row.attachment;
                prompt(row.attachment,[item]);
              } catch (error) {dialog.close();report(error);}
            }));
            return text;
          })]);
        } catch (error) {dialog.close();report(error);}
      });
      const members = new Map();
      for (const thread of records) {
        for (const member of thread.members || []) members.set(member.id,member);
      }
      function listStaff() {
        const notice = document.createElement('p');
        notice.textContent = 'Select a staff member to see their conversations.';
        const directory = document.createElement('div');
        directory.className = 'staff-history-directory';
        for (const member of [...members.values()].sort((a,b) => a.name.localeCompare(b.name))) {
          directory.append(button(member.name,() => prompt(member.name,[
            button('Back to staff',listStaff),
            ...records.filter(thread => thread.members?.some(person => person.id === member.id)).map(openThread)
          ])));
        }
        if (!members.size) directory.append(...records.map(openThread));
        if (!records.length) directory.textContent = 'No conversations recorded yet.';
        prompt('Staff Chat History',[notice,directory]);
      }
      listStaff();
    } catch (error) {if (loading.isConnected) loading.textContent = error.message;}
  };
  let typingTimer;
  input.addEventListener('input',() => {
    clearTimeout(typingTimer);
    if (!input.value.trim() || Date.now() - lastTypingAt < 2500) return;
    const target = peer;
    typingTimer = setTimeout(() => {
      if (sending || peer !== target || !input.value.trim()) return;
      lastTypingAt = Date.now();
      sendPresence(true);
    },500);
  });

  panel.querySelector('[data-chat-group]').onclick = () => {
    const context = matchContext();
    if (!context) return;
    const name = document.createElement('input');
    name.placeholder = 'Group name';
    name.setAttribute('aria-label','Group name');
    name.maxLength = 80;
    name.required = true;
    const choices = roster.filter(item => item.kind === 'person' && (!item.contactStatus || item.contactStatus === 'accepted')).map(item => {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = item.id;
      label.append(box, item.name);
      return label;
    });
    prompt('New staff group',[name,...choices,button('Create group', async () => {
      const members = choices.map(row => row.firstChild).filter(box => box.checked).map(box => box.value);
      name.setCustomValidity(!name.value.trim() ? 'Enter a group name.' : !members.length ? 'Select at least one staff member.' : '');
      if (!name.reportValidity()) return;
      try {
        const group = await request(context,'staffChatGroup',{name:name.value,members});
        if (matchContext()?.scope !== context.scope) return;
        dialog.close();
        rosterLoaded = false;
        openPerson(group.id);
      } catch (error) {dialog.close();report(error);}
    })]);
  };

  function applyConversationSettings() {
    const settings = roster.find(item => item.id === peer)?.settings;
    panel.dataset.theme = settings?.theme || 'Default';
    panel.dataset.chatDepth = settings?.depth || 'depth';
  }
  function openConversationSettings() {
    const context = matchContext();
    const target = peer;
    if (!context || !target) return;
    const current = roster.find(item => item.id === target)?.settings || {};
    const theme = document.createElement('select');
    theme.setAttribute('aria-label','Chat theme');
    for (const name of ['Default','Midnight','Emerald','Sunset']) theme.add(new Option(name,name));
    theme.value = current.theme || 'Default';
    const checkbox = (text, value) => {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !!value;
      label.append(box,text);
      return label;
    };
    const pin = document.createElement('select');
    pin.setAttribute('aria-label','Pin position');
    for (const [value,label] of [['none','Unpinned'],['top','Pin to top'],['bottom','Pin to bottom']]) pin.add(new Option(label,value));
    pin.value = current.pinPosition || (current.pin ? 'top' : 'none');
    const depth = document.createElement('select');
    depth.setAttribute('aria-label','Chat appearance');
    depth.add(new Option('Flat','flat'),new Option('3D','depth'));
    depth.value = current.depth || 'depth';
    const themePreview = document.createElement('div');
    themePreview.className = 'staff-chat-theme-preview';
    themePreview.append('Chat appearance preview');
    const previewTheme = () => {
      themePreview.dataset.theme = theme.value;
      themePreview.dataset.chatDepth = depth.value;
    };
    theme.onchange = depth.onchange = previewTheme;
    previewTheme();
    const favourite = checkbox('Favourite',current.favourite);
    const lock = lockEnabled(context,target)
      ? button('Remove lock on this device',() => verifyChat(context,target,true))
      : button('Lock on this device',() => {
          try {changeChatLock(context,target,true);}
          catch (error) {dialog.close();report(error);}
        });
    const tabs = document.createElement('div');
    tabs.className = 'staff-settings-links';
    tabs.append(button('My profile',() => panel.querySelector('[data-chat-my-art]').click()),
      button('Gallery',() => galleryButton.click()),button('Sounds',() => soundsButton.click()));
    prompt('Chat settings',[tabs,theme,depth,themePreview,pin,favourite,lock,button('Change chat PIN',() => changePin(context)),artField('Chat wallpaper','wallpaper',context,target),button('Save changes',async () => {
      try {
        await request(context,'staffChatPreferences',{peer:target,theme:theme.value,depth:depth.value,pinPosition:pin.value,favourite:favourite.firstChild.checked});
        if (matchContext()?.scope !== context.scope) return;
        dialog.close();
        rosterLoaded = false;
        void refresh();
      } catch (error) {dialog.close();report(error);}
    })]);
  }
  galleryButton.onclick = async () => {
    const context = matchContext();
    const target = peer;
    if (!context || !target) return;
    const loading = document.createElement('p');
    loading.textContent = 'Loading gallery…';
    prompt('Shared media',[loading]);
    let files;
    try {
      files = await request(context,'staffChatMedia',{peer:target,gallery:true});
      if (!Array.isArray(files)) throw new Error('Deploy the updated StaffChat.gs to load the full gallery.');
    } catch (error) {
      if (loading.isConnected) loading.textContent = error.message;
      return;
    }
    if (!dialog.open || !loading.isConnected || matchContext()?.scope !== context.scope || peer !== target) return;
    const filters = document.createElement('div');
    filters.className = 'staff-gallery-filters';
    const grid = document.createElement('div');
    const filterButtons = [];
    const renderGallery = filter => {
      grid.replaceChildren();
      const days = new Map();
      for (const message of files) {
        const video = message.attachment.mime.startsWith('video/');
        if (filter === 'photos' && video || filter === 'videos' && !video) continue;
        const day = dayFormat.format(new Date(message.at));
        if (!days.has(day)) {
          const title = document.createElement('h3');
          title.textContent = day;
          const items = document.createElement('div');
          items.className = 'staff-gallery-grid';
          grid.append(title,items);
          days.set(day,items);
        }
        const tile = button(message.attachment.name,() => openMedia(context,target,message));
        tile.className = 'staff-gallery-tile';
        if (video) tile.prepend('▶ ');
        days.get(day).append(tile);
      }
      if (!days.size) grid.textContent = 'No shared media for this filter.';
      for (const control of filterButtons) control.setAttribute('aria-pressed',String(control.dataset.filter === filter));
    };
    for (const [key,label] of [['all','All'],['photos','Photos'],['videos','Videos']]) {
      const control = button(label,() => renderGallery(key));
      control.dataset.filter = key;
      filterButtons.push(control);
      filters.append(control);
    }
    prompt('Shared media',[filters,grid]);
    renderGallery('all');
  };

  async function openMedia(context,target,message) {
    const loading = document.createElement('p');
    loading.textContent = 'Opening attachment…';
    prompt(message.attachment.name,[loading]);
    try {
      const result = await request(context,'staffChatMedia',{peer:target,messageId:message.id});
      if (matchContext()?.scope !== context.scope || target !== peer || !dialog.open || !loading.isConnected) return;
      const media = document.createElement(message.attachment.mime.startsWith('video/') ? 'video' : 'img');
      media.src = result.data;
      media.className = 'staff-media-original';
      if (media.tagName === 'VIDEO') {
        media.controls = true;
        media.playsInline = true;
      } else media.alt = message.attachment.name;
      const download = document.createElement('a');
      download.className = 'staff-media-download';
      download.href = result.data;
      download.download = message.attachment.name;
      download.textContent = '↓ Download';
      prompt(message.attachment.name,[media,download]);
    } catch (error) {
      if (loading.isConnected) loading.textContent = error.message;
    }
  }

  panel.querySelector('[data-chat-all]').onclick = () => {
    for (const message of visibleMessages) selectedIds.add(message.id);
    updateSelection();
  };
  panel.querySelector('[data-chat-cancel]').onclick = () => {selectedIds.clear();updateSelection();};
  panel.querySelector('[data-chat-delete]').onclick = () => {
    const context = matchContext();
    const target = peer;
    const ids = [...selectedIds];
    if (!context || !target || !ids.length) return;
    const remove = mode => async () => {
      try {
        await request(context,'staffChatDelete',{peer:target,ids,mode});
        if (matchContext()?.scope !== context.scope) return;
        dialog.close();
        selectedIds.clear();
        updateSelection();
        void refresh();
      } catch (error) {dialog.close();report(error);}
    };
    const actions = [button('Delete for me',remove('me'))];
    if (visibleMessages.filter(message => ids.includes(message.id)).every(message => message.from === context.actorId)) {
      actions.push(button('Delete for everyone',remove('everyone')));
    }
    prompt('Delete selected messages',actions);
  };
  panel.querySelector('[data-chat-forward]').onclick = () => {
    const context = matchContext();
    const source = peer;
    const selected = visibleMessages.filter(message => selectedIds.has(message.id));
    if (!context || !selected.length) return;
    prompt('Forward to',roster.map(item => button(item.name,async () => {
      try {
        const copies = [];
        for (const message of selected) {
          const attachment = message.attachment ? {
            name:message.attachment.name,
            data:(await request(context,'staffChatMedia',{peer:source,messageId:message.id})).data
          } : undefined;
          copies.push({peer:item.id,body:message.body,sticker:message.sticker,messageId:crypto.randomUUID(),attachment});
        }
        await updateOutbox(context,items => [...items,...copies]);
        if (matchContext()?.scope !== context.scope) return;
        dialog.close();
        selectedIds.clear();
        updateSelection();
        void flushOutbox();
      } catch (error) {dialog.close();report(error);}
    })));
  };
  panel.querySelector('[data-chat-emoji]').onclick = () => {
    const context = matchContext();
    if (!context) return;
    prompt('Emoji',['😀','👍','❤️','😂','🎉','🤝','✅'].map(emoji => button(emoji,() => {
      if (input.value.length + emoji.length <= input.maxLength) input.value += emoji;
      dialog.close();
      input.focus();
    })));
  };

  panel.querySelector('[data-chat-sticker]').onclick = () => {
    const context = matchContext();
    const target = peer;
    if (!context || !target) return;
    prompt('Stickers',['🎉','👋','👏','✨','💜','🤝'].map(sticker => button(sticker,async () => {
      try {
        const item = {peer:target,sticker,messageId:crypto.randomUUID()};
        await updateOutbox(context,items => [...items,item]);
        if (matchContext()?.scope !== context.scope) return;
        dialog.close();
        void flushOutbox();
      } catch (error) {dialog.close();report(error);}
    })));
  };

  function close() {
    panel.hidden = true;
    unlocked = '';
    lockRevision++;
    resetPages();
    peer = '';
    delete panel.dataset.conversation;
    calls.reset();
    if (dialog.open) dialog.close();
    selectedIds.clear();
    visibleMessages = [];
    updateSelection();
    galleryButton.hidden = true;
    lockPanel.hidden = true;
    personName.disabled = false;
    personName.textContent = 'Select a staff member';
    profile = {};
    presenceLabel.textContent = '';
    messages.style.backgroundImage = '';
    form.hidden = true;
    pending.replaceChildren();
    retry.hidden = true;
    input.value = '';
    fileInput.value = '';
    lastRead = 0;
    lastDelivered = 0;
    messageSignature = '';
    messages.replaceChildren();
  }

  function matchContext() {
    const current = getContext();
    const next = current?.scope || '';
    historyButton.hidden = !current?.owner;
    if (next !== scope) {
      close();
      roster = [];
      rosterLoaded = false;
      confirmedSends.clear();
      stagingMessage = undefined;
      search.value = '';
      people.replaceChildren();
      bubbles.replaceChildren();
      status.textContent = '';
      scope = next;
    }
    return current;
  }

  function showContactRequest(context,person) {
    const detail = document.createElement('p');
    const error = document.createElement('small');
    const actions = {
      new:[['Send chat request','sendRequest']],
      incoming:[['Accept','acceptRequest'],['Decline','declineRequest']],
      outgoing:[],
      declined:[]
    };
    detail.textContent = {
      new:'You can start chatting after this person accepts.',
      incoming:'This person sent you a chat request.',
      outgoing:'Waiting for this person to accept.',
      declined:'This chat request is closed.'
    }[person.contactStatus];
    const controls = actions[person.contactStatus].map(([title,contactAction]) => button(title,async () => {
      controls.forEach(control => {control.disabled = true;});
      try {
        const result = await request(context,'staffChatList',{contactAction,peer:person.id});
        if (matchContext()?.scope !== context.scope) return;
        person.contactStatus = result.status;
        refreshRoster(roster,true);
        if (dialog.open && detail.isConnected) {
          dialog.close();
          if (result.status === 'accepted') openPerson(person.id);
        }
        void refresh(true);
      } catch (issue) {error.textContent = issue.message;}
      finally {controls.forEach(control => {control.disabled = false;});}
    }));
    prompt(person.username ? '@' + person.username : person.name,[detail,...controls,error]);
  }

  function openPerson(id) {
    const context = matchContext();
    if (!context) return;
    const person = roster.find(item => item.id === id);
    if (person?.contactStatus && person.contactStatus !== 'accepted') {
      showContactRequest(context,person);
      return;
    }
    panel.hidden = false;
    panel.dataset.conversation = 'open';
    if (peer !== id) {
      peer = id;
      resetPages();
      if (unlocked !== id) unlocked = '';
      lockRevision++;
      calls.reset();
      selectedIds.clear();
      visibleMessages = [];
      profile = {};
      presenceLabel.textContent = '';
      messages.style.backgroundImage = '';
      updateSelection();
      input.value = '';
      fileInput.value = '';
      lastRead = 0;
    lastDelivered = 0;
      messageSignature = '';
      messages.replaceChildren();
    }
    personName.textContent = roster.find(person => person.id === id)?.name || 'Staff member';
    const locked = lockEnabled(context,id) && unlocked !== id;
    form.hidden = locked;
    galleryButton.hidden = locked;
    personName.disabled = locked;
    lockPanel.hidden = !locked;
    if (locked) {
      resetPages();
      calls.reset();
      profile = {};
      visibleMessages = [];
      selectedIds.clear();
      updateSelection();
      messageSignature = '';
      input.value = '';
      fileInput.value = '';
      messages.replaceChildren();
      pending.replaceChildren();
      presenceLabel.textContent = '';
      messages.style.backgroundImage = '';
      lockPanel.replaceChildren(button('Unlock chat',() => verifyChat(context,id)));
    }
    applyConversationSettings();
    if (!locked && !matchMedia('(max-width: 680px)').matches) input.focus();
    calls.paint();
    void refresh();
  }

  function refreshRoster(next, force = false) {
    const position = item => item.settings?.pinPosition === 'bottom' ? 2 :
      item.settings?.pinPosition === 'top' || item.settings?.pin ? 0 : 1;
    const sorted = [...next].sort((a,b) => position(a)-position(b) || Number(!!b.settings?.favourite)-Number(!!a.settings?.favourite) || (b.latest?.at||0)-(a.latest?.at||0));
    if (!force && JSON.stringify(sorted) === JSON.stringify(roster) && people.childElementCount) return;
    roster = sorted;
    applyConversationSettings();
    const query = search.value.trim().toLowerCase();
    const context = getContext();
    const filtered = roster.filter(person => (person.name.toLowerCase().includes(query) ||
      (person.username && person.username.includes(query.replace(/^@/,'')))) &&
      (inboxFilter === 'all' || (inboxFilter === 'unread' && person.unread > 0) ||
       (inboxFilter === 'group' && person.kind === 'group') ||
       (inboxFilter === 'requests' && ['incoming','outgoing'].includes(person.contactStatus))));
    for (const [container, entries] of [[people, filtered], [bubbles, roster.filter(person => person.unread).slice(0, 4)]]) {
      container.replaceChildren(...entries.map(person => {
        const button = document.createElement('button');
        button.type = 'button';
        const initials = document.createElement('span');
        initials.className = 'staff-chat-initials';
        initials.textContent = person.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
        const caption = document.createElement('span');
        caption.textContent = (person.settings?.pin ? '📌 ' : person.settings?.favourite ? '★ ' : '') + person.name + (person.unread ? ' · ' + person.unread : '');
        if (container === people) {
          const details = document.createElement('span');
          details.className = 'staff-inbox-row';
          const description = document.createElement('small');
          const isLocked = context && lockEnabled(context,person.id) && unlocked !== person.id;
          const requestLabel = {incoming:'Incoming request',outgoing:'Request pending',declined:'Request closed',new:'Send a chat request'}[person.contactStatus];
          description.textContent = requestLabel ? [person.username ? '@' + person.username : '',requestLabel].filter(Boolean).join(' · ') :
            isLocked ? 'Locked conversation' : person.latest ?
            (person.latest.mine ? 'You: ' : '') + person.latest.text : 'Start a conversation';
          details.append(caption,description);
          const activity = document.createElement('time');
          if (person.latest) activity.textContent = new Date(person.latest.at).toLocaleTimeString('en-PK',
            {timeZone:'Asia/Karachi',hour:'numeric',minute:'2-digit'});
          button.dataset.unread = String(!!person.unread);
          button.append(initials,details,activity);
        } else {
          button.append(initials,caption);
        }
        button.setAttribute('aria-pressed', String(peer === person.id));
        button.onclick = () => {openPerson(person.id);refreshRoster(roster,true);};
        return button;
      }));
    }
    bubbleDrag.restore();
    if (!filtered.length) people.textContent = roster.length ? 'No staff match your search.' : 'No active staff accounts yet.';
  }

  search.oninput = () => refreshRoster(roster,true);

  let sending = false;
  let sendError = '';
  let lastRosterAt = 0;

  async function flushOutbox() {
    const context = matchContext();
    const queued = context?.outbox.filter(item => !item.failed);
    if (!context || sending || !navigator.onLine || !queued.length) return;
    sending = true;
    const same = () => matchContext()?.scope === context.scope;
    sendError = '';
    const sent = new Set();
    const failures = new Map();
    try {
      for (const message of queued.slice(0,8)) {
        if (!same()) return;
        status.textContent = 'Sending…';
        try {
          await request(context,'staffChatSend',message);
          if (!same()) return;
          confirmedSends.set(message.messageId,message);
          if (confirmedSends.size > 100) confirmedSends.delete(confirmedSends.keys().next().value);
          renderPending(matchContext().outbox);
          status.textContent = 'Message sent.';
          sent.add(message.messageId);
        } catch (error) {
          if (!same()) return;
          if (/Conversation is unavailable|must accept your chat request first|storage limit|^Enter a message or add an attachment|^Upload a |^Attachments must|^This message ID belongs|^Too many pending attachments/i.test(error.message)) {
            failures.set(message.messageId,error.message);
            continue;
          }
          sendError = error.message;
          break;
        }
      }
      if (!same()) return;
      if (sent.size || failures.size) {
        try {
          await updateOutbox(context,items => items.filter(item => !sent.has(item.messageId)).map(item =>
            failures.has(item.messageId) ? {...item,failed:failures.get(item.messageId)} : item));
        } catch (error) {
          sendError ||= error.message;
        }
        if (!same()) return;
      }
      renderPending(matchContext().outbox);
      if (sendError) {nextOutboxRetry = Date.now() + 5000;status.textContent = 'Message still pending. ' + sendError;retry.hidden = false;}
      else {
        retry.hidden = true;
        nextOutboxRetry = 0;
        if (failures.size) status.textContent = 'Some messages failed. Edit, retry or remove them below.';
      }
    } finally {
      sending = false;
      if (same()) {
        if (!sendError && matchContext().outbox.some(item => !item.failed)) void flushOutbox();
        else void refresh();
      }
    }
  }

  let nextOutboxRetry = 0;

  async function refresh(forceRoster=false) {
    const context = matchContext();
    if (!context) return;
    if (running) {if (forceRoster) refreshQueued = true;return;}
    renderPending(context.outbox);
    if (!navigator.onLine) {
      status.textContent = 'Offline. Queued messages send when you reconnect.';
      return;
    }
    running = true;
    const same = () => matchContext()?.scope === context.scope;
    try {
      if (forceRoster || !rosterLoaded || Date.now()-lastRosterAt >= (panel.hidden ? 6000 : 12000)) {
        const next = await request(context,'staffChatList');
        if (!same()) return;
        if (rosterLoaded && next.some(item => item.unread && !item.latest?.mine &&
            (panel.hidden || item.id !== peer) &&
            item.latest?.at > (roster.find(previous => previous.id === item.id)?.latest?.at || 0))) {
          playSound('notification');
        }
        rosterLoaded = true;
        lastRosterAt = Date.now();
        refreshRoster(next);
      }
      const selected = peer;
      if (panel.hidden || !selected || (lockEnabled(context,selected) && unlocked !== selected)) return;
      const revision = lockRevision;
      const before = historyBefore;
      const result = await request(context, 'staffChatOpen', {peer:selected,heartbeat:!document.hidden,...(before ? {before} : {})});
      if (!same() || selected !== peer || panel.hidden || revision !== lockRevision || before !== historyBefore) return;
      olderBefore = result.olderBefore;
      older.hidden = !olderBefore;
      latestButton.hidden = !before;
      const previousNumber = messageSignature ? (visibleMessages.at(-1)?.number || 0) : undefined;
      if (!before && previousNumber != null && result.messages.some(message =>
        message.number > previousNumber && message.from !== context.actorId)) playSound('notification');
      visibleMessages = result.messages;
      for (const item of visibleMessages) confirmedSends.delete(item.id);
      renderPending(matchContext().outbox);
      profile = result.profile || {};
      messages.style.backgroundImage = result.wallpaper ? 'url("' + result.wallpaper + '")' : '';
      const availability = result.presence || [];
      const typing = availability.filter(item => item.typing).map(item => roster.find(person => person.id === item.id)?.name || 'Staff');
      const lastSeen = Math.max(0,...availability.map(item => item.lastSeen));
      presenceLabel.textContent = typing.length ? typing.join(', ') + ' typing…' :
        availability.some(item => item.online) ? 'Online' : lastSeen ? 'Last active ' + new Date(lastSeen).toLocaleString() : '';
      if (Date.now() - lastPresenceAt > 9000 && Date.now() - lastTypingAt > 8000) {
        lastPresenceAt = Date.now();
        if (!result.presenceUpdated) sendPresence(false);
      }
      const signature = JSON.stringify([result.messages,result.seen,result.delivered]);
      if (signature !== messageSignature) {
        const previousScroll = messages.scrollTop;
        const stickToBottom = !messageSignature || messages.scrollHeight - previousScroll - messages.clientHeight < 24;
        const openPickers = new Set([...messages.querySelectorAll('.staff-chat-reactions:not([hidden])')].map(node =>
          node.closest('[data-message-id]')?.dataset.messageId));
        messageSignature = signature;
        let previousDay = '';
        messages.replaceChildren(...result.messages.flatMap(message => {
          const row = document.createElement('div');
          row.className = message.from === context.actorId ? 'mine' : 'theirs';
          row.dataset.messageId = message.id;
          row.classList.toggle('staff-new-message',!before && previousNumber != null && message.number > previousNumber);
          row.tabIndex = 0;
          const fileLink = driveMediaLink(message.body || '');
          row.textContent = (message.sender === 'You' ? '' : message.sender + ': ') + (fileLink ? '' : message.body);
          if (fileLink) {
            const link = document.createElement('a');
            link.href = fileLink;
            link.target = '_blank';
            link.rel = 'noopener';
            link.textContent = 'Open shared Drive file ↗';
            row.append(link);
          }
          if (message.sticker) {
            const sticker = document.createElement('span');
            sticker.className = 'staff-chat-sticker';
            sticker.textContent = message.sticker;
            row.append(sticker);
          }
          const showActions = () => {
            for (const open of messages.querySelectorAll('.staff-chat-reactions:not([hidden])')) open.hidden = true;
            reactions.hidden = false;
          };
          let press;
          let point;
          const stopPress = () => {clearTimeout(press);};
          row.addEventListener('pointerdown',event => {
            if (event.button !== 0 || event.target.closest('button,a')) return;
            point = {x:event.clientX,y:event.clientY};
            press = setTimeout(showActions,450);
          });
          row.addEventListener('pointermove',event => {
            if (point && Math.hypot(point.x-event.clientX,point.y-event.clientY)>10) stopPress();
          });
          for (const type of ['pointerup','pointercancel','pointerleave']) row.addEventListener(type,stopPress);
          row.addEventListener('contextmenu',event => {event.preventDefault();stopPress();showActions();});
          row.addEventListener('keydown',event => {
            if (event.target === row && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();showActions();reactions.querySelector('button')?.focus();
            }
          });
          if (message.attachment) row.append(button(message.attachment.name,
            () => openMedia(context,selected,message)));
          const time = document.createElement('small');
          const sentAt = new Date(message.at);
          time.textContent = sentAt.toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) +
            (message.from === context.actorId ? (result.seen >= message.number ? ' · ✓✓ Seen' : result.delivered >= message.number ? ' · ✓✓ Delivered' : ' · ✓ Sent') : '');
          const reactions = document.createElement('span');
          reactions.className = 'staff-chat-reactions';
          reactions.hidden = !openPickers.has(message.id);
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
                reactions.hidden = true;
                void refresh(true);
              } catch (error) {
                if (same()) status.textContent = error.message;
              }
            };
            reactions.append(control);
          }
          reactions.append(button('Select',() => {selectMessage(message.id);reactions.hidden = true;}),
            button('Close',() => {reactions.hidden = true;row.focus();}));
          if (message.body) reactions.append(button('Copy text',async () => {
            try {
              await navigator.clipboard.writeText(message.body);
              reactions.hidden = true;
              status.textContent = 'Message copied.';
            } catch (error) {report(error);}
          }));
          row.append(time,reactions);
          const day = dayFormat.format(sentAt);
          if (day === previousDay) return [row];
          previousDay = day;
          const divider = document.createElement('p');
          divider.className = 'staff-chat-day';
          divider.textContent = day;
          return [divider,row];
        }));
        updateSelection();
        messages.scrollTop = before ? 0 : !selectedIds.size && stickToBottom ? messages.scrollHeight : previousScroll;
      }
      const latest = result.readThrough || 0;
      if (!before && !document.hidden && latest > lastRead) {
        await request(context,'staffChatRead',{peer:selected,number:latest});
        if (same() && selected === peer) lastDelivered = lastRead = latest;
      } else if (!before && latest > lastDelivered) {
        await request(context,'staffChatDelivered',{peer:selected,number:latest});
        if (same() && selected === peer) lastDelivered = latest;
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
  panel.querySelector('[data-chat-back]').onclick = () => {
    close();
    panel.hidden = false;
    search.focus({preventScroll:true});
    void refresh();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const context = matchContext();
    const body = input.value.trim();
    const file = fileInput.files[0];
    if (!context || !peer || (lockEnabled(context,peer) && unlocked !== peer) || (!body && !file)) return;
    clearTimeout(typingTimer);
    const selected = peer;
    const submit = form.querySelector('button:not([type])');
    submit.disabled = true;
    playSound('send');
    const messageId = crypto.randomUUID();
    stagingMessage = {peer:selected,body:body||file?.name||'Attachment',messageId};
    renderPending(context.outbox);
    try {
      if (file && file.size > 500000) throw new Error('Attachment limit is 500 KB.');
      const attachment = file ? await readFile(file) : undefined;
      const item = {peer:selected,body,messageId,attachment};
      await updateOutbox(context, items => [...items, item]);
      if (matchContext()?.scope !== context.scope) return;
      if (selected === peer && input.value.trim() === body) input.value = '';
      if (selected === peer && fileInput.files[0] === file) fileInput.value = '';
      renderPending(matchContext().outbox);
      status.textContent = navigator.onLine ? 'Queued for sending.' : 'Saved on this device. Waiting for internet.';
      void flushOutbox();
    } catch (error) {
      if (matchContext()?.scope === context.scope) status.textContent = error.message;
    } finally {
      if (stagingMessage?.messageId === messageId) stagingMessage = undefined;
      const current = matchContext();
      if (current?.scope === context.scope) renderPending(current.outbox);
      submit.disabled = false;
    }
  };
  const calls = attachStaffCalls(panel.querySelector('.staff-thread-tools'), {
    getScope: () => {
      const context = getContext();
      return context && !panel.hidden && peer && (!lockEnabled(context,peer) || unlocked === peer) ? {context,peer,name:roster.find(item=>item.id===peer)?.name || personName.textContent} : null;
    },
    request: (scope,step,payload) => request(scope.context,'staffChatCall',{...payload,peer:scope.peer,step}),
    report,previewCall, onIncoming: () => playSound('call')
  });
  window.addEventListener('online', () => {void flushOutbox();void refresh(true);});
  window.addEventListener('offline', () => void refresh());
  document.addEventListener('visibilitychange', () => {if (!document.hidden) void refresh();});
  window.setInterval(() => {
    if (document.hidden) return;
    if (Date.now() >= nextOutboxRetry) void flushOutbox();
    if (!running && !sending) void refresh();
  }, 2500);
  return {
    mountPage(container) {
      if (!container || !matchContext()) return;
      panel.classList.add('full-chat-page');
      container.append(panel);
      panel.hidden = false;
      void refresh();
    },
    detachPage(staying = false) {
      if (!panel.classList.contains('full-chat-page')) return;
      panel.classList.remove('full-chat-page');
      if (!staying) close();
      panel.hidden = true;
      document.body.append(panel);
    },
    reset() {matchContext();}
  };
}
