export function attachStaffCalls(container, {getScope, request, report, previewCall = false, onIncoming}) {
  const controls = document.createElement('div');
  controls.className = 'staff-call-controls';
  const invitationStatus = document.createElement('small');
  invitationStatus.className = 'staff-call-invitation';
  const screen = document.createElement('dialog');
  screen.className = 'staff-call-screen';
  screen.setAttribute('aria-label','Staff call');
  const body = document.createElement('div');
  body.className = 'staff-call-body';
  const badge = document.createElement('span');
  badge.className = 'staff-call-badge';
  const name = document.createElement('h2');
  const kind = document.createElement('p');
  const status = document.createElement('small');
  status.setAttribute('role','status');
  const media = document.createElement('div');
  media.className = 'staff-call-media';
  const button = (label, action) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.onclick = action;
    return node;
  };
  const voice = button('Voice call',() => void connect('voice'));
  const video = button('Video call',() => void connect('video'));
  const join = button('Join call',() => void connect());
  const leave = button('Leave call',() => disconnect());
  const mute = button('Mute',() => {
    const tracks = call?.stream.getAudioTracks() || [];
    const enable = !tracks.some(track => track.enabled);
    for (const track of tracks) track.enabled = enable;
    mute.textContent = enable ? 'Mute' : 'Unmute';
  });
  const camera = button('Camera off',() => {
    const tracks = call?.stream.getVideoTracks() || [];
    const enable = !tracks.some(track => track.enabled);
    for (const track of tracks) track.enabled = enable;
    camera.textContent = enable ? 'Camera off' : 'Camera on';
  });
  const timer = document.createElement('time');
  const actions = document.createElement('div');
  actions.className = 'staff-call-actions';
  actions.append(mute,camera,leave);
  body.append(kind,badge,name,status,timer,media,actions);
  screen.append(body);
  controls.append(voice,video,join,invitationStatus);
  container.append(controls);
  document.body.append(screen);
  let call;
  let invitation;
  let connecting = false;
  let polling = false;
  let nextIdleCheck = 0;
  let lastScope;
  let attempt = 0;
  let connectedAt = 0;

  function showScreen(scope,type) {
    const label = scope.name || 'Staff';
    name.textContent = label;
    badge.textContent = label.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
    kind.textContent = (type === 'video' ? 'Video call' : 'Voice call') + (previewCall ? ' · Preview' : '');
    screen.dataset.mode = type;
    connectedAt = 0;
    timer.textContent = '00:00';
    media.replaceChildren();
    camera.textContent = 'Camera off';
    if (!screen.open) screen.showModal();
  }

  function updateTimer() {
    if (!connectedAt || !screen.open) return;
    const seconds = Math.floor((Date.now()-connectedAt)/1000);
    timer.textContent = String(Math.floor(seconds/60)).padStart(2,'0') + ':' + String(seconds%60).padStart(2,'0');
  }

  screen.addEventListener('cancel',event=>{event.preventDefault();disconnect();});
  window.setInterval(updateTimer,1000);

  const sameScope = scope => {
    const active = getScope();
    return active?.context.scope === scope.context.scope && active.peer === scope.peer;
  };

  function paint() {
    controls.hidden = !getScope();
    voice.hidden = video.hidden = !!call || !!invitation;
    join.hidden = !invitation || !!call;
    leave.hidden = !screen.open;
    leave.textContent = call ? 'End call' : 'Close';
    mute.hidden = !call;
    camera.hidden = !call || screen.dataset.mode !== 'video';
    join.textContent = invitation?.mode === 'video' ? 'Join video call' : 'Join voice call';
    voice.disabled = video.disabled = join.disabled = connecting;
  }

  function showStream(stream, muted = false) {
    const node = document.createElement(stream.getVideoTracks().length ? 'video' : 'audio');
    node.autoplay = true;
    node.playsInline = true;
    node.muted = muted;
    node.controls = !muted;
    node.srcObject = stream;
    media.append(node);
    return node;
  }

  function disconnect() {
    const previous = call;
    attempt++;
    connecting = false;
    connectedAt = 0;
    call = undefined;
    invitation = undefined;
    if (previous && !previous.preview) {
      for (const {connection} of previous.connections.values()) connection.close();
      for (const track of previous.stream.getTracks()) track.stop();
      void request(previous.scope,'leave',{callId:previous.id}).catch(() => {});
    }
    media.replaceChildren();
    status.textContent = '';
    if (screen.open) screen.close();
    paint();
  }

  async function connect(mode) {
    const scope = getScope();
    if (!scope || connecting || call) return;
    const type = mode || invitation?.mode;
    const inviteId = invitation?.id;
    if (!type || (!previewCall && (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection))) {
      report(new Error('This browser does not support voice or video calls.'));
      return;
    }
    connecting = true;
    const currentAttempt = ++attempt;
    showScreen(scope,type);
    paint();
    if (previewCall) {
      connecting = false;
      status.textContent = 'Sample call screen · No mic or camera access';
      paint();
      return;
    }
    status.textContent = type === 'video' ? 'Waiting for camera and mic access…' : 'Waiting for mic access…';
    let stream;
    let state;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:true,video:type === 'video'});
      if (currentAttempt !== attempt || !sameScope(scope)) return;
      status.textContent = 'Connecting call…';
      state = await request(scope,mode ? 'start' : 'join',mode ? {mode} : {callId:inviteId});
      if (currentAttempt !== attempt || !sameScope(scope)) return;
      call = {id:state.id,scope,stream,iceServers:state.iceServers,connections:new Map(),seen:new Set()};
      invitation = undefined;
      mute.textContent = 'Mute';
      if (type === 'video') showStream(stream,true);
      status.textContent = 'Waiting for staff to join…';
    } catch (error) {
      if (currentAttempt === attempt && sameScope(scope)) {
        const message = error.name === 'NotAllowedError' ? 'Allow mic and camera access in your browser to start the call.' :
          error.name === 'NotFoundError' ? 'No mic or camera is available on this device.' : error.message;
        status.textContent = message;
        report(new Error(message));
      }
    } finally {
      if (call?.stream !== stream) {
        for (const track of stream?.getTracks() || []) track.stop();
        if (state) void request(scope,'leave',{callId:state.id}).catch(() => {});
      }
      if (currentAttempt === attempt) {
        connecting = false;
        paint();
        if (call) void poll();
      }
    }
  }

  function ensureConnection(active,id) {
    if (active.connections.has(id)) return active.connections.get(id);
    const connection = new RTCPeerConnection({iceServers:active.iceServers});
    const state = {connection,node:null,offered:false,outgoing:null,answerFor:null};
    active.connections.set(id,state);
    for (const track of active.stream.getTracks()) connection.addTrack(track,active.stream);
    connection.ontrack = event => {
      if (!state.node && event.streams[0]) state.node = showStream(event.streams[0]);
    };
    connection.onconnectionstatechange = () => {
      if (call !== active) return;
      if (connection.connectionState === 'connected') {
        if (!connectedAt) connectedAt=Date.now();
        status.textContent = 'Connected';
      }
      if (connection.connectionState === 'failed') {
        const relay = active.iceServers.some(server=>[server.urls].flat().some(url=>/^turns?:/.test(url)));
        status.textContent = relay ? 'Connection failed. Leave and rejoin to retry.' :
          'Direct call could not connect on this network. Configure a TURN relay for calls across networks.';
      }
    };
    return state;
  }

  async function signal(active,target,description) {
    const {connection} = ensureConnection(active,target);
    await connection.setLocalDescription(description);
    if (connection.iceGatheringState !== 'complete') {
      await new Promise(resolve => {
        let timer;
        const finish = () => {
          connection.removeEventListener('icegatheringstatechange',check);
          clearTimeout(timer);
          resolve();
        };
        const check = () => {if (connection.iceGatheringState === 'complete') finish();};
        connection.addEventListener('icegatheringstatechange',check);
        timer = setTimeout(finish,8000);
        check();
      });
    }
    if (call === active) {
      const state = ensureConnection(active,target);
      state.outgoing = connection.localDescription.toJSON();
    }
  }

  async function poll() {
    const scope = getScope();
    if (!scope || polling || connecting || previewCall) return;
    const scopeKey = scope.context.scope + ':' + scope.peer;
    if (!call && lastScope === scopeKey && Date.now() < nextIdleCheck) return;
    if (!call) {
      lastScope = scopeKey;
      nextIdleCheck = Date.now() + 10000;
    }
    polling = true;
    const active = call;
    try {
      if (!active) {
        const previousInvite = invitation?.id;
        invitation = await request(scope,'status',{});
        if (!sameScope(scope)) invitation = undefined;
        invitationStatus.textContent = invitation?.participants.length ? 'Incoming call' : '';
        if (invitation && !invitation.participants.length) invitation = undefined;
        if (invitation && invitation.id !== previousInvite) onIncoming?.();
        return;
      }
      const state = await request(scope,'poll',{callId:active.id});
      if (call !== active || !sameScope(scope)) return;
      const participants = state.participants.filter(id => id !== scope.context.actorId);
      for (const [id,value] of active.connections) {
        if (participants.includes(id)) continue;
        value.connection.close();
        value.node?.remove();
        active.connections.delete(id);
      }
      for (const event of state.signals) {
        if (call !== active) return;
        if (active.seen.has(event.id) || !participants.includes(event.from)) continue;
        const item = ensureConnection(active,event.from);
        const {connection} = item;
        if (event.sdp.type === 'offer') {
          if (item.answerFor === event.id) continue;
          if (connection.signalingState === 'stable') await connection.setRemoteDescription(event.sdp);
          if (connection.signalingState !== 'have-remote-offer') continue;
          await signal(active,event.from,await connection.createAnswer());
          item.answerFor = event.id;
        } else if (connection.signalingState === 'have-local-offer') {
          await connection.setRemoteDescription(event.sdp);
          item.outgoing = null;
          active.seen.add(event.id);
        }
      }
      await Promise.all(participants.filter(id => scope.context.actorId < id).map(async id => {
        const item = ensureConnection(active,id);
        if (item.offered || item.connection.remoteDescription || item.outgoing) return;
        if (item.connection.signalingState !== 'stable') return;
        await signal(active,id,await item.connection.createOffer());
      }));
      const sends = [];
      for (const [id,item] of active.connections) {
        if (!item.outgoing) continue;
        const description = item.outgoing;
        sends.push((async () => {
          await request(active.scope,'signal',{callId:active.id,to:id,sdp:description});
          if (call !== active || item.outgoing !== description) return;
          item.outgoing = null;
          if (description.type === 'offer') item.offered = true;
          if (item.answerFor) active.seen.add(item.answerFor);
        })());
      }
      const results = await Promise.allSettled(sends);
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
    } catch (error) {
      if (sameScope(scope)) {
        status.textContent = error.message;
        if (active && /call has ended|join the call/i.test(error.message)) disconnect();
      }
    } finally {
      polling = false;
      paint();
    }
  }

  window.setInterval(() => {if (!document.hidden || call) void poll();},2500);
  window.addEventListener('pagehide',() => {if (call || connecting) disconnect();});
  paint();
  return {reset:disconnect,paint};
}
