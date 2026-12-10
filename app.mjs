import {mountAsaasChat,openWorldChat} from './world-chat.mjs';
import {attachStaffChat} from './staff-chat.mjs';
import {API_URL,GOOGLE_CLIENT_ID} from './config.mjs';
import {applyCommand,bookingBalance,modules,permitted,planAllows,scheduleBalances,stages} from './core/workspace.mjs';
import {trialBalance} from './core/ledger.mjs';
import {getVault,makeKey,seal,unlock,clearVault,canUseDeviceUnlock,enableDeviceUnlock,removeDeviceUnlock,unlockWithDevice} from './vault.mjs';

const one = (selector,root=document) => root.querySelector(selector);
const app = one('#app');
const modal = one('#dialog');
const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const today = () => new Date().toLocaleDateString('en-CA');
const icon = {
  dashboard:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
  crm:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M22 21v-2a4 4 0 0 0-3-4 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M16 3a4 4 0 0 1 0 8',
  inventory:'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',
  sales:'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6',
  finance:'M3 8h18l-9-5z M6 10v7 M12 10v7 M18 10v7 M3 20h18',
  work:'M9 6h11 M9 12h11 M9 18h11 M3 6l1 1 2-2 M3 12l1 1 2-2 M3 18l1 1 2-2',
  settings:'M10 3h4l1 3 3 1 3 3v4l-3 1-1 3-3 3h-4l-1-3-3-1-3-3v-4l3-1 1-3z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  search:'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0 M15 15l5 5',
  fingerprint:'M3 12a9 9 0 0 1 18 0m-15 1v-1a6 6 0 0 1 12 0c0 3-1 6-2 8m-7-3c.7-2 .8-3 .8-5a2.2 2.2 0 0 1 4.4 0c0 4-1 7-2.2 9m-7-5 1 2m13-3 .4 3',
  lock:'M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4', back:'M19 12H5m7-7-7 7 7 7',
  arrow:'M4 12h15 M13 6l6 6-6 6', sync:'M20 7a8 8 0 0 0-13-2L4 8m0-5v5h5 M4 17a8 8 0 0 0 13 2l3-3m0 5v-5h-5',
  bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
  plus:'M12 5v14 M5 12h14', calendar:'M4 6h16v14H4z M8 3v6m8-6v6M4 10h16',
  menu:'M4 6h16M4 12h16M4 18h16', close:'M5 5l14 14M19 5L5 19'
};
const svg = name => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+(icon[name] ?? icon.work)+'"/></svg>';
const groups = {
  dashboard:['Dashboard',[]],crm:['CRM',['leads','clients','dealers']],
  inventory:['Inventory',['inventory','documents']],sales:['Sales',['booking','payments','commissions','approvals']],
  finance:['Finance',['finance','expenses','vouchers','accounts','budgets','reportViews','audit']],
  work:['Work',['followups','tasks','staff','staffChat','worldChat','attendance','payroll','templates']],
  settings:['Settings',['design','company','members','alerts','billing','health','connections','tickets']]
};
const labels = {staffChat:'Staff Chat',worldChat:'Asaas Chat',finance:'Reports',design:'Design Center',company:'Company',health:'Health & backup',connections:'Lead connections',platform:'Platform admin'};
const title = id => labels[id] ?? modules[id]?.name ?? 'Dashboard';
const statuses = ['Available','On Hold','Booked','Sold'];
const options = {
  stage:stages,status:['Open','In progress','Done'],source:['Walk-in','Referral','Facebook','Instagram','WhatsApp','Website','Other'],
  cash:['cash','bank','jazzcash','easypaisa'],frequency:['monthly','weekly','quarterly'],
  role:['Admin','Manager','Accountant','Sales Agent','Dealer','Viewer','Client']
};
const amountKeys = new Set(['price','salary','budget','amount']);
const displayDate = value => value ? new Date(value).toLocaleString() : '—';
let saved, key, salt, generation, workspace, session, actor, authEmail = '', emailRequested = false;
let route = 'dashboard', filter = '', statusFilter = '', sort = 'recent', limit = 50, pipeline = false;
let syncRunning = false, writing = false, nextRetry = 0, retryDelay = 1000, onlineError = '';
let passwordMode=false, resetPasswordMode=false, staffCodeMode=false;
let reportFrom='',reportTo='',dashboardFrom='',dashboardTo='';
let pinTries = 0, nextPin = 0, firstResult, openedAt = 0, activityAt = Date.now(), updateWorker;
let followupView='All';
const catalogViews=new Set(['leads','clients']);
let versionCounter = 0, themePreview = null, historyReady = false, lockQueued = false;
let scrollPositions = new Map();
let dialogDirty = false;
let installPrompt;
let camera;
let superRows = null;
let workspaceChoices = [];
let resumeRequested = false;
let deviceUnlockEnabled = false;
let unlockInProgress = false;

const amount = cents => new Intl.NumberFormat('en-PK',{style:'currency',currency:workspace?.currency ?? 'PKR',
  maximumFractionDigits:2,minimumFractionDigits:0}).format(Number(cents ?? 0)/100);
function cents(value) {
  const text = String(value ?? '0').trim() || '0';
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error('Enter a valid amount with up to two decimal places');
  const [whole,fraction=''] = text.split('.');
  const n = Number(whole)*100 + Number(fraction.padEnd(2,'0'));
  if (!Number.isSafeInteger(n)) throw new Error('Amount is too large');
  return n;
}

function toast(message) {
  const node = one('#toast');
  node.textContent = message;
  node.classList.add('shown');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('shown'),4500);
}

function errorText(error) {return error instanceof Error ? error.message : String(error);}
function download(name,blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),12000);
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"','""') + '"';
}

async function api(action,extra={},token=session?.token) {
  if (!navigator.onLine) throw new Error('You are offline');
  if (!API_URL) throw new Error('This web build needs an Apps Script deployment URL in config.mjs');
  const response = await fetch(API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},
    credentials:'omit',body:JSON.stringify({action,token,...extra}),signal:AbortSignal.timeout(18000)});
  if (!response.ok) throw new Error('Cloud request failed (' + response.status + ')');
  const payload = await response.json();
  if (!payload.ok) throw new Error(payload.error);
  return payload.data;
}

function active(section) {
  return (workspace?.collections?.[section] ?? []).filter(item => !item.deletedAt);
}

function available(id) {return availableFor(id,actor);}

function availableFor(id,subject) {
  if (['suppliers','stock','purchases'].includes(id)) return false;
  if (saved?.revoked) return id==='health';
  if (id === 'dashboard' || ['design','health'].includes(id)) return true;
  if (id === 'staffChat' || id === 'worldChat') return canOpenStaffChat(subject);
  if (id === 'connections') return ['Owner','Admin'].includes(subject?.role);
  if (id === 'platform') return session?.superAdmin === true;
  if (!planAllows(workspace?.subscription?.plan,id)) return false;
  if (id === 'company') return permitted(subject,'alerts','edit');
  if (id === 'finance') return permitted(subject,'vouchers','view');
  return permitted(subject,id,'view');
}

function info(section,id) {return active(section).find(row => row.id === id)?.values.name ?? '—';}
function choices(section) {return active(section).map(row => [row.id,row.values.name]);}

function applyLocal(state,command) {
  const hasAccounts = state.accounts.length > 0;
  const prepared = !hasAccounts && ['book','receipt'].includes(command.type) ? {
    ...state,accounts:[['cash','Asset'],['bank','Asset'],['jazzcash','Asset'],
      ['easypaisa','Asset'],['ar','Asset'],['sales','Income']].map(([id,type]) => ({id,type}))
  } : state;
  const result = applyCommand(prepared,actor,command,Date.now(),false);
  return !hasAccounts && prepared !== state ? {...result,accounts:[],vouchers:[],audit:[]} : result;
}

function project() {
  if (saved.revoked) {
    const {companyId,name,currency,revision}=saved.base;
    workspace={companyId,name,currency,revision,settings:{},subscription:{},collections:{},bookings:[],
      payments:[],commissions:[],vouchers:[],accounts:[],audit:[],conflicts:[],themes:{}};
    return;
  }
  workspace = saved.base;
  for (const cmd of saved.queue) {
    try {workspace = applyLocal(workspace,cmd);} catch { /* The authoritative server will return a rejection. */ }
  }
}

async function commit(next) {
  const newGeneration = await seal(key,salt,next,generation);
  saved = next;
  generation = newGeneration;
}

let pendingSave = Promise.resolve();
function command(partial) {
  const version = versionCounter;
  const next = pendingSave.then(async () => {
    while (writing && version === versionCounter) await new Promise(resolve=>setTimeout(resolve,20));
    if (version !== versionCounter) throw new Error('Workspace changed before this save');
    return saveCommand(partial);
  });
  pendingSave = next.catch(()=>{});
  return next;
}

async function saveCommand(partial) {
  if (!workspace || !key || saved.revoked) throw new Error('Verify your workspace access first');
  if (Date.now() > saved.leaseUntil) throw new Error('Reconnect and verify your license before entering changes');
  writing = true;
  const cmd = {id:crypto.randomUUID(),deviceId:saved.deviceId,companyId:workspace.companyId,
    at:Date.now(),date:today(),...partial};
  try {
    const next = applyLocal(workspace,cmd);
    await commit({...saved,queue:[...saved.queue,cmd]});
    workspace = next;
    statusView();
  } finally { writing = false; }
  if (navigator.onLine) void sync();
  return cmd;
}

async function sync(force=false) {
  if (!session || !workspace || !key || !navigator.onLine || syncRunning || writing ||
    (!force && Date.now() < nextRetry)) return;
  syncRunning = true;
  const counter = versionCounter;
  const queued = saved.queue.slice(0,12);
  const batch = [];
  let size = 0;
  for (const cmd of queued) {
    const length = JSON.stringify(cmd).length;
    if (batch.length && size+length > 1000000) break;
    batch.push(cmd);
    size += length;
  }
  statusView();
  try {
    const result = await api('sync',{companyId:workspace.companyId,revision:saved.base.revision,access:saved.access,commands:batch});
    if (counter !== versionCounter || !key || writing) return;
    if (result.actor.id !== actor.id || result.actor.companyId !== workspace.companyId) throw new Error('Workspace identity changed');
    const results = new Map(result.results.map(row => [row.id,row]));
    const rejected = batch.filter(cmd => results.get(cmd.id)?.rejected)
      .map(cmd => ({command:cmd,reason:results.get(cmd.id).rejected,at:Date.now()}));
    const queue = saved.queue.filter(cmd => !results.has(cmd.id));
    const base = result.workspace ?? saved.base;
    const scopeChanged = result.access !== saved.access || saved.revoked;
    const refreshLease = result.serverAt + 7*86400000 - saved.leaseUntil > 30*60000;
    if (!result.workspace && !results.size && !scopeChanged && !refreshLease) {
      retryDelay=1000;nextRetry=0;onlineError='';
      return;
    }
    writing = true;
    try {
      await commit({...saved,base,actor:result.actor,access:result.access,queue,revoked:false,leaseUntil:result.serverAt+7*86400000,
        failures:[...saved.failures,...rejected].slice(-100)});
      actor = result.actor;
      project();
    } finally {writing = false;}
    retryDelay = 1000;
    nextRetry = 0;
    onlineError = '';
    if (rejected.length) toast(rejected.length + ' change(s) rejected. Review Health & backup.');
    if (scopeChanged) {closeDialog(true);modal.replaceChildren();}
    if (!modal.open && (result.workspace || rejected.length || scopeChanged)) render({preserve:true});
  } catch (error) {
    onlineError = errorText(error);
    nextRetry = Date.now()+retryDelay;
    retryDelay = Math.min(60000,retryDelay*2);
    if (/Sign in again|Workspace access denied/.test(onlineError) && key) {
      if (/Workspace access denied/.test(onlineError) && !writing) {
        writing = true;
        try {
          const {companyId,name,currency}=saved.base;
          await commit({...saved,base:{companyId,name,currency,revision:-1},access:null,leaseUntil:0,revoked:true});
          closeDialog(true);
          modal.replaceChildren();
          project();
          route='health';
          render();
        } catch (saveError) {
          scheduleLock();
          toast(errorText(saveError));
        } finally {writing = false;}
      }
      toast('Cloud access needs verification. Reconnect from Health & backup.');
    }
  } finally {
    syncRunning = false;
    statusView();
  }
}

function statusView() {
  if (!saved || !workspace) return;
  const pending = saved.queue.length;
  const offline = !navigator.onLine;
  const status = offline ? 'Offline' : onlineError ? 'Sync error' : pending ? pending + ' pending' : syncRunning ? 'Syncing' : 'Synced';
  const pill = one('.sync-pill');
  if (pill) {
    pill.textContent=status;
    pill.dataset.state = offline || pending ? 'pending' : onlineError ? 'error' : 'ok';
    pill.title=onlineError || status;
  }
  const banner = one('#notice');
  if (banner) {
    const text = offline ? 'Working offline. ' + pending + ' change(s) waiting to sync.' :
      saved.leaseUntil < Date.now() ? 'Offline access needs a fresh license check. Reconnect before editing.' :
      onlineError ? 'Sync needs attention. Open Health & backup for details.' :
      updateWorker ? 'A new version is available.' : '';
    const value = text ? '<div class="notice">'+html(text)+(updateWorker ? ' <button data-go="update">Update</button>' : '')+'</div>' : '';
    if (banner.innerHTML !== value) banner.innerHTML=value;
  }
}

function scheduleLock() {
  if (!key || !workspace) return;
  if (writing) {lockQueued = true; return;}
  versionCounter++;
  key = null;
  saved = null;
  workspace = null;
  actor = null;
  session = null;
  themePreview = null;
  closeDialog(true);
  void initialize();
}

function navigation(go,replace=false) {
  if (!available(go) && go !== 'platform') {
    toast('This page is unavailable for your role');
    return;
  }
  if (modal.open && !closeDialog()) return;
  const previous = history.state?.section;
  if (previous) scrollPositions.set(previous,{filter,statusFilter,sort,limit,pipeline,y:window.scrollY});
  route=go;
  if (replace) history.replaceState({section:go},'',go === 'dashboard' ? location.pathname : '#'+go);
  else if (previous !== go) history.pushState({section:go},'',go === 'dashboard' ? location.pathname : '#'+go);
  const view=scrollPositions.get(go);
  filter=view?.filter ?? ''; statusFilter=view?.statusFilter ?? '';
  sort=view?.sort ?? 'recent'; limit=view?.limit ?? 50; pipeline=view?.pipeline ?? false;
  render();
  window.scrollTo(0,view?.y ?? 0);
}

function currentGroup() {
  return Object.entries(groups).find(([id,[,pages]]) => id === route || pages.includes(route))?.[0] ?? 'settings';
}

const profilePhotos = new Map();
function profilePhotoKey() {
  return 'crm-profile-photo:'+JSON.stringify([workspace.companyId,actor.id]);
}
function profilePhoto() {
  const storageKey=profilePhotoKey();
  if (profilePhotos.has(storageKey)) return profilePhotos.get(storageKey);
  try {return localStorage.getItem(storageKey)||'';} catch {return '';}
}
function saveProfilePhoto(photo) {
  const storageKey=profilePhotoKey();
  try {
    if (photo) localStorage.setItem(storageKey,photo);
    else localStorage.removeItem(storageKey);
  } catch (error) {
    if (error.name!=='SecurityError') throw error;
  }
  profilePhotos.set(storageKey,photo);
}
function profileAvatar() {
  return smallImage(profilePhoto(),'')||html((actor.email||actor.role).slice(0,1).toUpperCase());
}

function sidebar(theme) {
  const buttons = [...Object.entries(groups).map(([id,[label,pages]]) => {
    const first = id === 'dashboard' ? 'dashboard' : pages.find(available);
    return first ? '<button class="nav-item '+(currentGroup()===id?'selected':'')+'" data-go="'+first+
      '" title="'+label+'">'+svg(id)+'<span>'+label+'</span></button>' : '';
  }),session?.superAdmin ? '<button class="nav-item" data-go="platform">'+svg('settings')+'<span>Platform admin</span></button>' : ''];
  return '<aside class="sidebar"><button class="brand" data-go="dashboard"><img src="'+appIcon+'" alt="">'+
    '<span><strong>'+appName+'</strong></span></button>'+
    '<nav aria-label="Main navigation">'+buttons.join('')+'</nav><div class="sidebar-bottom">'+
    '<button class="nav-item" data-go="health">'+svg('sync')+'<span>Sync & backup</span></button>'+
    '<button class="nav-item" data-go="lock">'+svg('lock')+'<span>Lock workspace</span></button><button class="nav-item" data-go="logout"><span>Sign out</span></button></div></aside>';
}

function mobileDock() {
  const links = [['dashboard','Home','dashboard'],['leads','Leads','crm'],
    ['inventory','Inventory','inventory'],['followups','Follow-ups','calendar']];
  return '<nav class="mobile-dock" aria-label="Mobile navigation">'+links
    .filter(([id])=>id==='dashboard'||available(id))
    .map(([id,label,glyph])=>'<button data-go="'+id+'"'+(route===id?' aria-current="page"':'')+
      '>'+svg(glyph)+'<span>'+label+'</span></button>').join('')+
    '<button data-go="allSections">'+svg('menu')+'<span>More</span></button></nav>';
}

const themes = {
  'Violet Studio': ['#5b35b5','#f5f1fb','#ffffff','#211738','violet-studio'],
  'Dark Glass': ['#63e4db','#0b1628','#19283c','#eef8ff','dark-glass'],
  'Light Glass': ['#174dc8','#e7f5fb','#f5fcff','#122b4e','light-glass'],
  'Premium Dark Glass': ['#ffd498','#0e1023','#20243d','#fbf4ff','premium-glass'],
  'Onyx Gold': ['#f2cc77','#141311','#25221c','#fcf3dc','onyx-gold'],
  'Emerald Signature': ['#17634b','#eef6ef','#fcfff9','#132e26','emerald-signature'],
  'Slate Blue': ['#2957af','#edf3fc','#ffffff','#152748','slate-blue'],
  'Teal Command': ['#5aefe0','#091b22','#142d36','#eafcf9','teal-command']
};
const defaultPreset = 'Violet Studio';
const interfaceVersion = 'V19';
const appName = 'Asaas';
const appIcon = './icon-192.png';

function currentTheme() {return themePreview ?? workspace?.themes?.[actor?.id] ?? {};}
function themeApply(theme) {
  const root = document.documentElement;
  const name = Object.hasOwn(themes,theme.preset) ? theme.preset : defaultPreset;
  const [brand,background,surface,ink,preset] = themes[name];
  const previous = root.dataset.preset;
  const safe = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
  root.style.setProperty('--brand',safe(theme.primary) ? theme.primary : brand);
  root.style.setProperty('--bg',safe(theme.background) ? theme.background : background);
  root.style.setProperty('--accent',safe(theme.accent) ? theme.accent : brand);
  root.style.setProperty('--surface',surface);
  root.style.setProperty('--ink',ink);
  root.style.setProperty('--radius',({Sharp:'3px',Pill:'26px',Rounded:'14px'})[theme.radius] ?? '14px');
  root.style.setProperty('--density',({Compact:'9px',Comfortable:'14px',Spacious:'19px'})[theme.density] ?? '14px');
  const size = Math.max(13,Math.min(20,Number(theme.size)||15));
  root.style.fontSize = size+'px';
  root.style.setProperty('--font',({System:'Segoe UI, system-ui, sans-serif',Humanist:'Aptos, Calibri, system-ui, sans-serif',Serif:'Georgia, serif','Urdu Nastaliq':'Noto Nastaliq Urdu, serif'})[theme.font] ?? 'Segoe UI, system-ui, sans-serif');
  root.dataset.preset = preset;
  root.dataset.motion = theme.motion ?? 'On';
  root.dataset.animation = ['Fade','Slide','Scale'].includes(theme.animation) ? theme.animation : 'Slide';
  root.dataset.cards = name === defaultPreset ? 'Shadow' : 'Glass';
  root.dir = theme.direction === 'RTL' ? 'rtl' : 'ltr';
  if (previous && previous!==preset && root.dataset.motion==='On' &&
      matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    requestAnimationFrame(()=>one('#main')?.animate([
      {opacity:.82,transform:'translateY(4px)'},{opacity:1,transform:'none'}
    ],{duration:240,easing:'ease-out'}));
  }
}

function groupTabs() {
  const pages=groups[currentGroup()]?.[1].filter(available) ?? [];
  if (!pages.length || route==='platform') return '';
  return '<nav class="tabs" aria-label="Section pages">'+pages.map(id =>
    '<button class="'+(route===id?'active':'')+'" data-go="'+id+'">'+html(title(id))+'</button>').join('')+'</nav>';
}

function canOpenStaffChat(user=actor) {
  return Boolean(user && !saved?.revoked && user.chatEnabled !== false &&
    ['Owner','Admin','Manager','Accountant','Sales Agent','Viewer'].includes(user.role));
}

const staffChat = attachStaffChat({
  getContext: () => !resumeRequested && key && workspace && session?.token && canOpenStaffChat() ? {
    scope: [versionCounter, workspace.companyId, actor.id, session.token].join(':'),
    version: versionCounter, actorId: actor.id, owner: actor.role === 'Owner', companyId: workspace.companyId,
    token: session.token, biometric: canUseDeviceUnlock(), outbox: saved.staffChatOutbox ?? []
  } : null,
  openNotifications: phoneNotifications,
  verifyDevice: async (context, pin) => {
    const vault = await getVault();
    if (!vault) throw new Error('Set up the CRM device PIN first.');
    if (pin === undefined && !vault.biometric) throw new Error('Set up device unlock in CRM Settings first.');
    const verified = pin === undefined ? await unlockWithDevice(vault) : await unlock(pin,vault);
    if (context.version !== versionCounter || !key ||
        verified.data.actor?.id !== context.actorId || verified.data.base?.companyId !== context.companyId ||
        vault.generation !== generation) throw new Error('Open the original workspace to unlock this chat.');
  },
  request: (context, action, payload) => api(action, {...payload,companyId:context.companyId},context.token),
  updateOutbox: (context, update) => {
    const operation = pendingSave.then(async () => {
      while (writing && context.version === versionCounter) await new Promise(resolve => setTimeout(resolve,20));
      if (context.version !== versionCounter || !key || !canOpenStaffChat() ||
          actor.id !== context.actorId || workspace.companyId !== context.companyId ||
          session?.token !== context.token) throw new Error('Open the original workspace to send this message.');
      writing = true;
      try {
        const outbox = update(saved.staffChatOutbox ?? []);
        if (outbox.length > 100) throw new Error('The chat queue is full. Reconnect to send queued messages.');
        await commit({...saved,staffChatOutbox:outbox});
      } finally {writing = false;}
    });
    pendingSave = operation.catch(() => {});
    return operation;
  }
});

const requestAsaasChat = (operation,payload) => api('worldChat',{operation,payload},null);
let asaasChatPage;
let asaasChatSigninPage;

function render({preserve=false}={}) {
  asaasChatSigninPage?.dispose();
  asaasChatSigninPage = undefined;
  staffChat.reset();
  if (!workspace || !actor) return;
  if (!available(route)) route=saved?.revoked?'health':'dashboard';
  if (route !== 'worldChat' && asaasChatPage) {
    asaasChatPage.dispose();
    asaasChatPage = undefined;
  }
  document.title=appName;
  const y=window.scrollY;
  const theme=currentTheme();
  themeApply(theme);
  const nav=['Default','Bottom Tab Bar','Floating Dock','Left Sidebar','Icon Rail','Top Tabs','Hamburger Drawer','Command Palette'].includes(theme.nav) ? theme.nav : 'Default';
  const navClass = nav.toLowerCase().replaceAll(' ','-');
  staffChat.detachPage(route === 'staffChat');
  app.innerHTML='<div class="shell nav-'+navClass+'">'+sidebar(theme)+'<div class="workarea">'+
    '<header class="topbar"><div class="top-left"><button class="icon-btn menu-toggle" title="All sections" aria-label="All sections" data-go="allSections">'+svg('menu')+'</button>'+
    (workspace.settings.logoVisible!==false&&smallImage(workspace.settings.logo,'Company logo')?'<span class="header-logo">'+smallImage(workspace.settings.logo,'Company logo')+'</span>':'')+
    '<button class="search-launch" data-go="search">'+svg('search')+'<span>Search workspace</span><kbd>Ctrl K</kbd></button></div>'+
    '<div class="top-actions"><button class="icon-btn install-launch" title="Install app" aria-label="Install app" data-go="install">'+svg('plus')+'</button><button class="sync-pill" data-go="sync">Synced</button>'+
    (canOpenStaffChat()?'<button class="icon-btn" title="Staff Chat" aria-label="Staff Chat" data-go="staffChat">💬</button>':'')+
    (available('worldChat')?'<button type="button" class="icon-btn" title="Asaas Chat" aria-label="Asaas Chat" data-go="worldChat">🌐</button>':'')+
    '<button class="icon-btn" title="Notifications" data-go="notifications">'+svg('bell')+'</button>'+
    '<button class="avatar" title="My profile" aria-label="My profile" data-go="myProfile">'+profileAvatar()+'</button></div></header>'+
    mobileDock()+'<main id="main" tabindex="-1"><div id="notice"></div>'+
    (route === 'dashboard' ? '' : '<div class="crumb"><button data-go="back">'+svg('back')+' Back</button><span>Dashboard <span class="muted">/</span> '+html(title(route))+'</span></div>')+
    groupTabs()+page()+'</main></div></div>';
  if (route === 'staffChat') staffChat.mountPage(one('#staff-chat-page'));
  if (route === 'worldChat') {
    asaasChatPage ??= mountAsaasChat(requestAsaasChat);
    one('#asaas-chat-page').append(asaasChatPage.element);
  }
  if (!preserve) one('#main')?.classList.add('page-enter');
  statusView();
  if (preserve) window.scrollTo(0,y);
}

function heading(name,detail,actions='') {
  return '<section class="page-head"><div><h1>'+html(name)+'</h1><p>'+html(detail)+'</p></div><div class="head-actions">'+actions+'</div></section>';
}

function button(label,action,primary=false) {
  return '<button class="'+(primary?'primary':'secondary')+'" data-go="'+html(action)+'">'+html(label)+'</button>';
}

function sections(rows,columns,renderer) {
  if (!rows.length) return '<div class="empty"><div class="empty-icon">'+svg('work')+'</div><strong>No records to show</strong><p>New records will appear here.</p></div>';
  return '<div class="table-wrap"><table><thead><tr>'+columns.map(label => '<th scope="col">'+html(label)+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(renderer).join('')+'</tbody></table></div>';
}
const tr = (...cells) => '<tr>'+cells.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>';
const tag = text => '<span class="tag '+(text === 'Booked' || text === 'Pending' ? 'warm' : ['Available','Approved','Paid','Sold','Done','Won'].includes(text) ? 'green' : '')+'">'+html(text || '—')+'</span>';
const actionLink = (label,action) => '<button class="text-button" data-go="'+html(action)+'">'+html(label)+'</button>';

function matchesDashboardDate(date) {
  return Boolean(date) && (!dashboardFrom || date >= dashboardFrom) && (!dashboardTo || date <= dashboardTo);
}

function totals() {
  const current=workspace.bookings.filter(row=>!row.cancelledAt);
  const bookings=current.filter(row=>matchesDashboardDate(row.date));
  const receipts=workspace.payments.filter(row=>matchesDashboardDate(row.date));
  const sales=bookings.reduce((sum,row)=>sum+row.net,0);
  const collections=receipts.reduce((sum,row)=>sum+row.amount,0);
  const pending=current.reduce((sum,row)=>sum+bookingBalance(row),0);
  const leads=active('leads').filter(row=>!dashboardFrom&&!dashboardTo||
    matchesDashboardDate(row.createdAt?new Date(row.createdAt).toLocaleDateString('en-CA'):''));
  const open=leads.filter(row=>!['Won','Lost'].includes(row.values.stage)).length;
  const available=active('inventory').filter(row=>row.values.status==='Available').length;
  return {sales,collections,pending,open,available,leads,bookings,receipts};
}

function upcoming(includeFollowups=false) {
  const rows=workspace.bookings.filter(booking=>!booking.cancelledAt).flatMap(booking=>scheduleBalances(booking)
    .filter(row=>row.balance && row.due <= new Date(Date.now()+3*86400000).toISOString().slice(0,10))
    .map(row=>({name:info('clients',booking.client),reference:booking.id,due:row.due,
      status:row.due < today() ? 'Overdue' : 'Due soon',amount:row.balance})));
  if (includeFollowups&&available('followups')) rows.push(...active('followups')
    .filter(row=>row.values.due&&row.values.due<=today()&&row.values.status!=='Done')
    .map(row=>({name:row.values.name,due:row.values.due,status:'Follow-up',followup:row.id})));
  return rows.sort((a,b)=>a.due.localeCompare(b.due));
}

function alertsTable(rows) {
  return sections(rows,['Record','Due date','Status','Balance'],row=>tr(
    actionLink(row.name,row.followup ? 'details:followups:'+row.followup : 'bookingDetail:'+row.reference),
    html(row.due),tag(row.status),row.amount ? html(amount(row.amount)) : '—'));
}

function contactActions(value) {
  const digits=String(value??'').replace(/\D/g,'');
  const phone=digits.startsWith('0')?'92'+digits.slice(1):digits;
  return phone.length>=7 ? '<span class="contact-actions"><a class="contact-call" href="tel:+'+phone+
    '">Call</a><a class="contact-wa" href="https://wa.me/'+phone+
    '" target="_blank" rel="noopener noreferrer">WhatsApp</a></span>' : '';
}

function followupTiming(row,date=today()) {
  const due=row.values.due;
  return row.values.status==='Done'?'Done':!due?'Unscheduled':due<date?'Overdue':due===date?'Today':'Upcoming';
}

function followupCards(rows) {
  if (!rows.length) return '<p class="quiet-empty">No follow-ups here.</p>';
  return '<div class="followup-grid">'+rows.map(row=>{
    const {name,lead,due}=row.values;
    const contact=available('leads')&&active('leads').find(item=>item.id===lead)?.values;
    const timing=followupTiming(row);
    const formatted=due?new Date(due+'T00:00:00').toLocaleDateString('en-PK',{day:'numeric',month:'short',year:'numeric'}):'No date set';
    return '<article class="followup-card" data-timing="'+timing+'"><div class="followup-meta"><span class="followup-icon">'+
      svg('calendar')+'</span><span class="followup-badge">'+timing+'</span></div><h3>'+
      actionLink(name,'details:followups:'+row.id)+'</h3><p>'+html(contact?.name||'')+'</p>'+
      '<div class="followup-foot"><time datetime="'+html(due||'')+'">'+html(formatted)+'</time>'+
      contactActions(contact?.phone)+(timing!=='Done'&&permitted(actor,'followups','edit')?button('Done','followupDone:'+row.id):'')+'</div></article>';
  }).join('')+'</div>';
}

function followupDashboard() {
  if (!available('followups')) return '';
  const rows=active('followups').filter(row=>row.values.status!=='Done')
    .sort((a,b)=>(a.values.due||'9999').localeCompare(b.values.due||'9999'));
  const filters=['All','Today','Upcoming','Overdue'];
  const matching=rows.filter(row=>followupView==='All'||followupTiming(row)===followupView);
  return '<section class="panel followup-panel"><div class="panel-head"><div><h2>Follow-ups &amp; visits</h2></div>'+
    '<div class="head-actions">'+(permitted(actor,'followups','add')?button('Add follow-up','new:followups',true):'')+
    button('View all','followups')+'</div></div><div class="followup-filters" aria-label="Follow-up status">'+
    filters.map(label=>'<button aria-pressed="'+(label===followupView)+'" data-go="followupFilter:'+label+'">'+label+
      ' <span>'+(label==='All'?rows.length:rows.filter(row=>followupTiming(row)===label).length)+'</span></button>').join('')+
    '</div>'+followupCards(matching.slice(0,8))+'</section>';
}

function dashboardCollections(receipts,total) {
  const months=new Map();
  for (const receipt of receipts) {
    const month=receipt.date.slice(0,7);
    months.set(month,(months.get(month)??0)+receipt.amount);
  }
  const points=[...months].sort(([a],[b])=>a.localeCompare(b)).slice(-8);
  const peak=Math.max(1,...points.map(([,value])=>value));
  const shape=points.length>1?points.map(([,value],index)=>
    (index*100/(points.length-1)).toFixed(2)+'% '+(100-value/peak*92).toFixed(2)+'%'
  ).join(','):'';
  return '<section class="panel overview-cash"><div class="panel-head"><div><h2>Collections</h2>'+
    '<p>Payments received in the selected date range</p></div>'+button('Receipts','dashboardList:payments')+'</div>'+
    '<strong class="cash-total">'+html(amount(total))+'</strong>'+
    (shape?'<div class="cash-area" aria-hidden="true"><i style="--area:polygon('+shape+',100% 100%,0 100%)"></i></div>':'')+
    (points.length?'<div class="cash-trend" role="group" aria-label="Collections by month">'+points.map(([month,value])=>
      '<div><span>'+html(amount(value))+'</span><i aria-hidden="true" style="--height:'+Math.max(3,value/peak*100)+'%"></i><small>'+html(month)+'</small></div>'
    ).join('')+'</div>':'<p class="muted">No receipts in this date range.</p>')+'</section>';
}

function dashboardCommissions() {
  const rows=workspace.commissions;
  const eligible=rows.filter(row=>row.eligible&&['Pending','Approved'].includes(row.status))
    .reduce((sum,row)=>sum+row.amount-row.paid,0);
  const paid=rows.reduce((sum,row)=>sum+row.paid,0);
  return '<section class="panel overview-commission"><div class="panel-head"><h2>Commissions</h2>'+
    button('View all','commissions')+'</div><div class="pair"><span>Eligible balance</span><b>'+html(amount(eligible))+
    '</b></div><div class="pair"><span>Total paid</span><b>'+html(amount(paid))+'</b></div></section>';
}

const karachiDate = new Intl.DateTimeFormat('en-PK',{timeZone:'Asia/Karachi',weekday:'long',day:'numeric',month:'short'});
const karachiTime = new Intl.DateTimeFormat('en-PK',{timeZone:'Asia/Karachi',hour:'numeric',minute:'2-digit',second:'2-digit',hour12:true});
const karachiHour = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',hour:'numeric',hourCycle:'h23'});
function displayName() {
  const custom = workspace?.displayNames?.[actor?.id];
  if (custom) return custom;
  const email = actor?.email?.toLowerCase() || '';
  const member = active('staff').find(row => row.values.email?.toLowerCase() === email);
  return member?.values.name || actor?.name || email.split('@')[0] || '';
}

function dashboardClock(now = new Date()) {
  const hour = Number(karachiHour.format(now));
  const name = displayName();
  const prefix = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return {date:karachiDate.format(now),time:karachiTime.format(now),prefix,name};
}

function dashboard() {
  const stats=totals();
  const preset=currentTheme().preset;
  const layout=({'Onyx Gold':'onyx','Emerald Signature':'emerald','Slate Blue':'slate','Teal Command':'teal'})[preset]||'classic';
  const teal=layout==='teal';
  const feature=layout!=='classic';
  const dueFollowups=available('followups') ? active('followups')
    .filter(row=>['Today','Overdue'].includes(followupTiming(row))).length : 0;
  const statsCards=[
    ['Leads in range',stats.leads.length,'crm','leads','violet'],
    ['Follow-ups due',dueFollowups,'calendar','followups','peach'],
    ['Collections',amount(stats.collections),'finance','payments','mint'],
    ['Bookings',stats.bookings.length,'sales','booking','blue'],
    ['Current outstanding',amount(stats.pending),'calendar','booking','peach'],
    ['Booking sales',amount(stats.sales),'sales','booking','violet'],
    ['Receipts',stats.receipts.length,'finance','payments','mint'],
    ['Current available stock',stats.available,'inventory','inventory','violet']
  ];
  const quick=[['Add lead','new:leads','leads','crm'],['New booking','newBooking','booking','sales'],
    ['Record payment','newReceipt','payments','finance'],['Add property','new:inventory','inventory','inventory']];
  const highlights=new Set(['Leads in range','Follow-ups due','Collections','Bookings']);
  const metricCard=([name,value,glyph,go,tint])=>'<button data-go="'+
    (go==='followups'?go:'dashboardList:'+go+(name==='Current outstanding'?':current':''))+'" class="metric"><span class="metric-icon '+tint+'">'+
    svg(glyph)+'</span><span class="metric-label">'+html(name)+'</span><strong>'+html(value)+'</strong>'+svg('arrow')+'</button>';
  const visibleStats=statsCards.filter(([,,,section])=>available(section));
  const grouped=new Map();
  for (const booking of stats.bookings) {
    const month=booking.date.slice(0,7);
    grouped.set(month,(grouped.get(month)??0)+booking.net);
  }
  const monthly=[...grouped.entries()].sort(([a],[b])=>a.localeCompare(b));
  const high=Math.max(...monthly.map(([,n])=>n),1);
  const leadCount = stats.leads.length;
  const won=stats.leads.filter(row=>row.values.stage==='Won').length;
  const conversion=leadCount ? Math.round(won/leadCount*100) : 0;
  const dealerTotals=active('dealers').map(row=>[row.values.name,stats.bookings.filter(booking=>booking.dealer===row.id)
    .reduce((sum,booking)=>sum+booking.net,0)]).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const financial=available('finance') ? financeTotals(true,dashboardFrom,dashboardTo) : null;
  const sources=new Map();
  for(const lead of stats.leads){
    const source=lead.values.source||'Unspecified';
    const count=sources.get(source)??[0,0];
    count[0]++;
    if(lead.values.stage==='Won') count[1]++;
    sources.set(source,count);
  }
  const todayCount=layout==='emerald'&&available('followups')?active('followups')
    .filter(row=>followupTiming(row)==='Today').length:null;
  const {date,time,prefix,name} = dashboardClock();
  return '<div class="overview layout-'+layout+'"><section class="dashboard-intro"><div class="overview-heading"><div class="date-label">'+svg('calendar')+
    '<span data-dashboard-date>'+html(date)+'</span><time data-dashboard-clock>'+html(time)+'</time>'+
    '</div><h1><span data-dashboard-greeting>'+html(prefix+', ')+'</span>'+
    '<button type="button" data-go="editDisplayName" data-dashboard-name title="Change display name" '+
    'style="font:inherit;letter-spacing:inherit;color:inherit;background:transparent;border:0;padding:0;text-align:start;cursor:pointer;overflow-wrap:anywhere">'+
    html(name||'Set your name')+'</button></h1><p>'+html(workspace.name)+'</p></div>'+
    (todayCount!==null?'<div class="overview-balance"><span>Today’s follow-ups</span><strong>'+todayCount+'</strong>'+
      button('Open today’s list','followupFilter:Today')+'</div>':
      available('payments')?'<div class="overview-balance"><span>Collections</span><strong>'+html(amount(stats.collections))+'</strong></div>':'')+
    '</section><div class="overview-tools"><div class="intro-actions">'+quick.filter(([, ,section])=>available(section)&&permitted(actor,section,'add')).map(([label,go,,glyph])=>
      '<button class="quick-tile" data-go="'+go+'">'+svg(glyph)+'<span>'+label+'</span></button>').join('')+(canOpenStaffChat()?'<button class="quick-tile" data-go="staffChat"><span>💬 Staff Chat</span></button>':'')+'</div>'+
    '<details class="overview-dates"'+(dashboardFrom||dashboardTo?' open':'')+'><summary>'+svg('calendar')+' Date range'+
    '<small>'+html(dashboardFrom||dashboardTo ? [dashboardFrom,dashboardTo].filter(Boolean).join(' – ') : 'All dates')+'</small></summary>'+
    '<form id="dashboard-filter" class="dashboard-filter">'+input('from','From date',dashboardFrom,'date')+input('to','To date',dashboardTo,'date')+
    '<div class="head-actions"><button type="submit" class="primary">Apply dates</button>'+
    button('All dates','clearDashboardDates')+'</div></form></details></div>'+
    '<div class="dashboard-priority"><div class="metrics">'+visibleStats.filter(([label])=>highlights.has(label)).map(metricCard).join('')+'</div>'+
    (feature?'<div class="overview-focus">'+(layout!=='slate'&&available('payments')?dashboardCollections(stats.receipts,stats.collections):'')+
      followupDashboard()+'</div>':followupDashboard())+'</div>'+
    '<div class="dashboard-grid overview-trends"><section class="panel overview-sales"><div class="panel-head"><div><h2>Monthly sales</h2><p>'+
    html((dashboardFrom||'All dates')+' — '+(dashboardTo||'Latest'))+'</p></div>'+tag('Bookings')+'</div>'+
    '<div class="bar-chart" role="img" aria-label="Sales by month">'+monthly.map(([day,n])=>
      '<div class="bar-column"><div class="bar" style="height:'+Math.max(2,Math.round(n/high*100))+
      '%" title="'+html(amount(n))+'"></div><small>'+day+'</small></div>').join('')+'</div></section>'+
    '<section class="panel overview-conversion"><div class="panel-head"><div><h2>Lead conversion</h2><p>Won leads as a share of all leads</p></div></div>'+
    '<div class="donut-area"><div class="donut" style="--progress:'+conversion+'%"><div><strong>'+conversion+
    '%</strong><span>Conversion</span></div></div><div><p><b>'+won+'</b> Won</p><p><b>'+stats.open+
    '</b> Active</p><p><b>'+leadCount+'</b> Total</p></div></div></section></div>'+
    '<div class="dashboard-grid overview-operations"><section class="panel"><div class="panel-head"><div><h2>Upcoming & overdue</h2><p>Installments</p></div></div>'+
    alertsTable(upcoming().slice(0,6))+'</section><section class="panel"><div class="panel-head"><div><h2>Top dealers</h2><p>Booked sales value</p></div></div>'+
    (dealerTotals.length ? dealerTotals.map(([name,n])=>'<div class="pair"><span>'+html(name)+'</span><b>'+html(amount(n))+'</b></div>').join('') :
      '<p class="muted">Assigned dealer sales appear here.</p>')+
    (financial ? '<div class="pair"><span>Income / expense</span><b>'+html(amount(financial.income))+' / '+html(amount(financial.expense))+'</b></div>' : '')+
    '</section></div>'+
    '<div class="dashboard-grid overview-insights">'+
    (available('leads')?'<section class="panel overview-pipeline"><h2>Lead pipeline</h2>'+
      stages.map(stage=>{
        const count=stats.leads.filter(row=>row.values.stage===stage).length;
        return '<div class="pair funnel-stage"><span>'+html(stage)+'</span><b>'+count+'</b>'+
          '<div class="funnel-track" aria-hidden="true"><i style="--fill:'+Math.round(count/Math.max(1,leadCount)*100)+'%"></i></div></div>';
      }).join('')+'</section>':'')+
      (available('inventory')?'<section class="panel overview-inventory"><div class="panel-head"><h2>Inventory status</h2>'+button('View inventory','inventory')+'</div>'+
        statuses.map(status=>{
          const inventory=active('inventory');
          const count=inventory.filter(row=>row.values.status===status).length;
          return '<div class="pair funnel-stage"><span>'+html(status)+'</span><b>'+count+'</b>'+
            '<div class="funnel-track" aria-hidden="true"><i style="--fill:'+Math.round(count/Math.max(1,inventory.length)*100)+'%"></i></div></div>';
        }).join('')+'</section>':'')+
      (teal&&available('commissions')?dashboardCommissions():'')+'</div>'+
    (available('leads')?'<section class="panel overview-sources"><h2>Lead sources</h2>'+
      sections([...sources],['Source','Leads','Won','Conversion'],([name,[count,wins]])=>
        tr(html(name),html(count),html(wins),html(Math.round(wins/count*100)+'%')))+'</section>':'')+
    '<div class="metrics overview-secondary">'+visibleStats.filter(([label])=>!highlights.has(label)).map(metricCard).join('')+'</div></div>';
}

function filteredRows(section) {
  const q=filter.trim().toLowerCase();
  const rows=active(section).filter(row=>(!statusFilter || [row.values.status,row.values.stage,row.values.category].includes(statusFilter)) &&
    (!q || Object.entries(row.values).some(([key,value])=>!['cover','attachment'].includes(key) && value.toLowerCase().includes(q))));
  if (sort==='name') rows.sort((a,b)=>a.values.name.localeCompare(b.values.name));
  if (sort==='price') rows.sort((a,b)=>Number(a.values.price||0)-Number(b.values.price||0));
  if (sort==='recent') rows.sort((a,b)=>b.updatedAt-a.updatedAt);
  return rows;
}

function selectOptions(items,current='',blank='') {
  return (blank ? '<option value="">'+html(blank)+'</option>' : '')+items.map(item=>{
    const [value,label]=Array.isArray(item)?item:[item,item];
    return '<option value="'+html(value)+'" '+(String(value)===String(current)?'selected':'')+'>'+html(label)+'</option>';
  }).join('');
}

function canExport(section) {return permitted(actor,section,'export');}
function exportsBar(section) {
  return canExport(section) ? button('PDF','pdf:'+section)+button('CSV','csv:'+section)+button('Excel','xlsx:'+section) : '';
}

function listTools(section,rows) {
  const tags=[...new Set(active(section).flatMap(row=>[row.values.status,row.values.stage,row.values.category]).filter(Boolean))];
  return '<div class="list-tools"><label class="inline-search">'+svg('search')+
    '<input id="list-filter" aria-label="Filter records" placeholder="Filter records…" value="'+html(filter)+'"></label>'+
    '<select id="status-filter" aria-label="Status or category">'+selectOptions(tags,statusFilter,'All statuses')+'</select>'+
    '<select id="sort-filter" aria-label="Sort">'+selectOptions([['recent','Most recent'],['name','Name A–Z'],['price','Price low to high']],sort)+'</select>'+
    (['leads','clients'].includes(section) && !pipeline?button(catalogViews.has(section)?'List view':'Catalog view','catalog:'+section):'')+
    (section === 'leads' ? button(pipeline?'Exit pipeline':'Pipeline','togglePipeline') : '')+
    (section === 'followups' ? button('Calendar','calendar') : '')+'<span class="muted">'+rows.length+' records</span></div>';
}

function smallImage(value,name) {
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value ?? '') ?
    '<img loading="lazy" src="'+html(value)+'" alt="'+html(name)+'">' : '';
}

function inventoryCards(rows) {
  if (!rows.length) return sections([],[],()=>{});
  return '<div class="card-grid">'+rows.map(row=>{
    const v=row.values;
    return '<button class="item-card property-card" data-go="details:inventory:'+row.id+'"><div class="cover property-cover">'+
      (smallImage(v.cover,v.name)||'<span class="property-symbol">'+svg('inventory')+'</span>')+
      '<span class="property-status">'+tag(v.status)+'</span></div><div class="item-body"><h3>'+html(v.name)+'</h3>'+
      '<p>'+html([v.category,v.size,v.location].filter(Boolean).join(' · '))+'</p><b>'+
      html(v.price ? amount(Math.round(Number(v.price)*100)) : '—')+'</b></div></button>';
  }).join('')+'</div>';
}

function peopleCards(section,rows) {
  if (!rows.length) return '<p class="quiet-empty">No records match.</p>';
  return '<div class="people-grid">'+rows.map(row=>{
    const v=row.values;
    const initials=v.name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
    return '<article class="person-card"><button type="button" class="person-open" aria-label="'+html(v.name)+'" data-go="details:'+section+':'+row.id+
      '"><span class="person-top"><span class="person-avatar">'+html(initials)+'</span>'+(v.stage?tag(v.stage):'')+
      '</span><strong>'+html(v.name)+'</strong><span class="muted">'+
      html([v.phone,v.interest||v.email||v.source].filter(Boolean).join(' · '))+'</span></button>'+contactActions(v.phone)+'</article>';
  }).join('')+'</div>';
}

function pipelineTable(rows) {
  return '<div class="kanban">'+stages.map(stage=>{
    const matches=rows.filter(item=>(item.values.stage || 'New')===stage);
    return '<section class="kanban-col" data-stage="'+stage+'"><header><b>'+stage+'</b><span>'+matches.length+'</span></header>'+
      matches.slice(0,limit).map(row=>'<button draggable="true" data-drag="'+row.id+'" data-go="details:leads:'+row.id+
      '"><b>'+html(row.values.name)+'</b><small>'+html(row.values.source ?? '')+'</small></button>').join('')+'</section>';
  }).join('')+'</div>';
}

function collection(section) {
  const rows=filteredRows(section);
  const add=permitted(actor,section,'add') ? button('+ Add '+title(section).replace(/s$/,''),'new:'+section,true) : '';
  const details={leads:'Track inquiries and move leads through the sales pipeline.',clients:'Find client records, bookings, payments and documents.',
    inventory:'Manage properties, project locations, prices and availability.',dealers:'Track dealer assignments, sales and commission balances.',
    followups:'Manage upcoming and overdue outreach.',tasks:'Assign work and track completion.'};
  const fields=Object.entries(modules[section].fields).filter(([key])=>!['cover','attachment','cnic','notes','body','description'].includes(key)).slice(0,6);
  const cell=(key,value)=>['status','stage'].includes(key)?tag(value):amountKeys.has(key) && value?html(amount(Math.round(Number(value)*100))):html(value || '—');
  return heading(title(section),details[section] ?? 'Manage '+title(section).toLowerCase()+' for this workspace.',exportsBar(section)+(permitted(actor,section,'add')?button('Import','import:'+section):'')+
    (section==='inventory'?button('Scan QR','scan')+button('Project map','plotMap'):'')+add)+
    listTools(section,rows)+'<div id="list-body">'+(section==='inventory' ? inventoryCards(rows.slice(0,limit)) :
    section==='leads' && pipeline ? pipelineTable(rows) :
    section==='followups' ? followupCards(rows.slice(0,limit)) :
    catalogViews.has(section) ? peopleCards(section,rows.slice(0,limit)) :
    sections(rows.slice(0,limit),[...fields.map(([,label])=>label),''],row=>tr(...fields.map(([key])=>
      key==='name'?actionLink(row.values.name,'details:'+section+':'+row.id):
      key==='lead'&&available('leads')?html(info('leads',row.values.lead)):cell(key,row.values[key])),
      actionLink('Open','details:'+section+':'+row.id)+
        (section==='followups'&&available('leads')?
          contactActions(active('leads').find(item=>item.id===row.values.lead)?.values.phone):''))))+
    (rows.length>limit ? '<div class="more">'+button('Show more','more')+'</div>' : '')+'</div>';
}

function bookingsPage() {
  const data=workspace.bookings.filter(row=>!filter || [row.id,info('clients',row.client),info('inventory',row.item)].some(v=>v.toLowerCase().includes(filter.toLowerCase())));
  return heading('Bookings','Manage sales, token receipts and installment schedules.',
    exportsBar('booking')+(permitted(actor,'booking','add')?button('+ New booking','newBooking',true):''))+
    '<div class="list-tools"><label class="inline-search">'+svg('search')+
    '<input id="list-filter" aria-label="Filter records" placeholder="Filter bookings…" value="'+html(filter)+'"></label></div>'+
    sections(data.slice().reverse(),['Client','Item','Date','Sale amount','Paid','Balance','Status'],row=>tr(
      actionLink(info('clients',row.client),'bookingDetail:'+row.id),html(info('inventory',row.item)),html(row.date),
      html(amount(row.net)),html(amount(row.paid)),html(amount(bookingBalance(row))),
      tag(row.cancelledAt?'Cancelled':bookingBalance(row)===0?'Sold':'Booked')));
}

function paymentsPage() {
  return heading('Receipts','Review money collected across cash and bank accounts.',exportsBar('payments')+
    (permitted(actor,'payments','add')?button('+ Record receipt','newReceipt',true):''))+
    sections(workspace.payments.slice().reverse(),['Date','Client','Account','Amount',''],row=>{
      const booking=workspace.bookings.find(item=>item.id===row.booking);
      return tr(html(row.date),html(clientLabel(booking?.client)),html(row.account),html(amount(row.amount)),
        canExport('payments') ? actionLink('Receipt PDF','receiptPdf:'+row.id) : '');
    });
}

function commissionsPage() {
  return heading('Commissions','Dealer bookings create commission records automatically. Review eligibility, approvals and payouts.',
    exportsBar('commissions')+(available('company')?button('Commission settings','companyCommission'):'') )+
    '<div class="summary-grid">'+[['Pending','Pending'],['Approved','Approved'],['Paid','Paid']].map(([label,status])=>
      '<section class="panel"><span class="muted">'+label+'</span><h2>'+html(amount(workspace.commissions
        .filter(row=>row.status===status).reduce((total,row)=>total+(status==='Paid'?row.paid:row.amount-row.paid),0)))+'</h2></section>').join('')+'</div>'+
    sections(workspace.commissions,['Dealer','Earned','Paid','Balance','Status',''],row=>tr(html(info('dealers',row.payeeId)),
      html(amount(row.amount)),html(amount(row.paid)),html(amount(row.status==='Cancelled'?0:row.amount-row.paid)),
      tag(row.status==='Pending'&&row.eligible?'Eligible':row.status),
      permitted(actor,'commissions','approve') ? row.status==='Pending'&&row.eligible?actionLink('Approve','commission:approve:'+row.id):
        row.status==='Approved'?actionLink('Pay','commission:pay:'+row.id):'' : ''));
}

function financeTotals(filtered=true,from=reportFrom,to=reportTo) {
  const vouchers=workspace.vouchers.filter(row=>!filtered||
    ((!from||row.payload.date>=from)&&(!to||row.payload.date<=to)));
  const asOf=workspace.vouchers.filter(row=>!filtered||!to||row.payload.date<=to);
  const sheet=new Map(trialBalance({...workspace,vouchers:asOf}).map(row=>[row.accountId,row.debit-row.credit]));
  const balance=trialBalance({...workspace,vouchers});
  const byId=new Map(balance.map(row=>[row.accountId,row.debit-row.credit]));
  const sum=(type,balances=byId)=>Number(workspace.accounts.filter(account=>account.type===type)
    .reduce((n,a)=>n+(balances.get(a.id)??0n),0n));
  return {assets:sum('Asset',sheet),liabilities:-sum('Liability',sheet),equity:-sum('Equity',sheet),
    earnings:-sum('Income',sheet)-sum('Expense',sheet),income:-sum('Income'),
    expense:sum('Expense'),balance,byId,vouchers};
}

function financePage() {
  const f=financeTotals();
  const unpaid=workspace.bookings.filter(row=>!row.cancelledAt&&bookingBalance(row)>0);
  const cash=f.vouchers.flatMap(row=>row.payload.lines.filter(line=>options.cash.includes(line.accountId))
    .map(line=>({...line,date:row.payload.date})));
  const cashIn=cash.reduce((sum,row)=>sum+row.debit,0);
  const cashOut=cash.reduce((sum,row)=>sum+row.credit,0);
  const shortcuts=[['Receipts','payments'],['Expenses','expenses'],['Staff payments','payroll'],['Vouchers','vouchers']];
  return heading('Finance','Cash movement, profit and loss, trial balance and receivables.',
    exportsBar('finance')+button('Save report view','saveReport')+(permitted(actor,'vouchers','add')?button('+ Post voucher','voucher',true):''))+
    '<section class="panel"><form id="report-filter" class="form-grid">'+
    input('from','From date',reportFrom,'date')+input('to','Through date',reportTo,'date')+
    '<div class="wide"><button class="primary" type="submit">Apply dates</button></div></form></section>'+
    '<nav class="intro-actions finance-shortcuts" aria-label="Finance shortcuts">'+
    shortcuts.filter(([,id])=>available(id)).map(([label,id])=>button(label,id)).join('')+'</nav>'+
    '<div class="summary-grid">'+[['Cash in',cashIn],['Cash out',cashOut],['Net cash movement',cashIn-cashOut],['Income',f.income],['Expenses',f.expense],['Net profit',f.income-f.expense],
      ['Assets',f.assets],['Liabilities',f.liabilities],['Equity incl. earnings',f.equity+f.earnings]].map(([name,n])=>
      '<div class="panel"><span class="muted">'+name+'</span><h2>'+html(amount(n))+'</h2></div>').join('')+
    '</div><section class="panel"><h2>Trial balance</h2>'+
    sections(f.balance,['Account','Debit','Credit'],row=>tr(
      actionLink(workspace.accounts.find(a=>a.id===row.accountId)?.name,'ledger:'+row.accountId),
      html(amount(row.debit)),html(amount(row.credit))))+'</section><section class="panel"><h2>Receivable aging</h2>'+
    sections(unpaid.flatMap(row=>scheduleBalances(row).filter(due=>due.balance).map(due=>({...due,client:row.client}))),
      ['Client','Due','Age','Balance'],row=>tr(html(info('clients',row.client)),html(row.due),
        html(Math.max(0,Math.floor((Date.parse(today())-Date.parse(row.due))/86400000))+' days'),html(amount(row.balance))))+
    '</section><section class="panel"><h2>Cash and bank activity</h2>'+
    sections(cash,
      ['Date','Account','In','Out'],row=>tr(html(row.date),html(row.accountId),html(amount(row.debit)),html(amount(row.credit))))+'</section>'+
    ((workspace.purchases??[]).some(row=>row.status==='Received'&&row.amount>row.paid)?
    '<section class="panel"><h2>Supplier payable aging</h2>'+
    sections((workspace.purchases??[]).filter(row=>row.status==='Received'&&row.amount>row.paid),
      ['Supplier','Received','Age','Balance'],row=>tr(html(info('suppliers',row.supplier)),html(row.receivedDate),
        html(Math.max(0,Math.floor((Date.parse(today())-Date.parse(row.receivedDate))/86400000))+' days'),
        html(amount(row.amount-row.paid))))+'</section>':'')+
    '<section class="panel"><h2>Expected installment collections</h2>'+
    sections(installmentForecast(),['Due month','Scheduled balance'],row=>tr(html(row.month),html(amount(row.total))))+
    '</section><section class="panel"><h2>Budget vs. actual</h2>'+
    sections(budgetPerformance(),['Budget','Month','Planned','Actual expense','Remaining'],row=>tr(html(row.name),html(row.period),
      html(amount(row.planned)),html(amount(row.actual)),html(amount(row.planned-row.actual))))+'</section>';
}

function vouchersPage() {
  return heading('Vouchers','Review the day book. Posted entries can be corrected with a reversal.',exportsBar('vouchers')+
    (permitted(actor,'vouchers','approve') ? button('Close a period','closePeriod'):'')+(permitted(actor,'vouchers','add') ? button('+ Post voucher','voucher',true):''))+
    sections(workspace.vouchers.slice().reverse(),['Date','Type','Reference','Amount',''],row=>tr(html(row.payload.date),
      tag(row.payload.type),html(row.payload.memo||row.id.slice(0,8)),html(amount(row.payload.lines.reduce((total,line)=>total+line.debit,0))),
      actionLink('Open','voucherDetail:'+row.id)));
}

function accountsPage() {
  return heading('Chart of accounts','Review ledgers and add business-specific accounts.',exportsBar('accounts')+
    (permitted(actor,'accounts','add')?button('+ New account','account',true):''))+
    sections(workspace.accounts,['Account','Type','Ledger'],row=>tr(html(row.name),tag(row.type),actionLink('Open','ledger:'+row.id)));
}

function input(name,label,value='',type='text',attributes='') {
  return '<label>'+html(label)+'<input name="'+name+'" type="'+type+'" value="'+html(value)+'" '+attributes+'></label>';
}
function textarea(name,label,value='') {
  return '<label>'+html(label)+'<textarea name="'+name+'">'+html(value)+'</textarea></label>';
}
function select(name,label,items,value='',blank='') {
  return '<label>'+html(label)+'<select aria-label="'+html(label)+'" name="'+name+'">'+selectOptions(items,value,blank)+'</select></label>';
}
function formPanel(name,detail,fields,save,options={}) {
  if (!showDialog(name,'<p class="muted">'+html(detail)+'</p><form class="dialog-form">'+
    '<div class="form-grid">'+fields+'</div><p class="form-error" role="alert" hidden></p>'+
    '<div class="dialog-actions"><button type="button" class="secondary" data-go="dialogClose">Cancel</button>'+
    '<button class="primary" type="submit">'+html(options.label ?? 'Save')+'</button></div></form>')) return;
  const form=one('form',modal);
  if (options.className) form.classList.add(options.className);
  form.addEventListener('input',()=>{dialogDirty=true;});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const submit=one('[type=submit]',form);
    const errorNode=one('.form-error',form);
    submit.disabled=true;
    errorNode.hidden=true;
    try {
      const result=await save(Object.fromEntries(new FormData(form)));
      closeDialog(true);
      render();
      options.afterSave?.(result);
    } catch (error) {
      errorNode.textContent=errorText(error);
      errorNode.hidden=false;
      submit.disabled=false;
    }
  });
}
function showDialog(name,body) {
  if (modal.open && !closeDialog()) return false;
  modal.innerHTML='<div class="dialog-head"><h2>'+html(name)+'</h2><button class="icon-btn" title="Close" data-go="dialogClose">'+svg('close')+'</button></div>'+body;
  dialogDirty=false;
  modal.classList.remove('nav-sheet');
  modal.showModal();
  return true;
}
  const isBackdrop = event => {
    const bounds = modal.getBoundingClientRect();
    return event.target === modal && (event.clientX < bounds.left || event.clientX >= bounds.right ||
      event.clientY < bounds.top || event.clientY >= bounds.bottom);
  };
  let startedOutside = false;
  modal.addEventListener('pointerdown',event => {startedOutside = isBackdrop(event);});
  modal.addEventListener('click',event => {
    if (startedOutside && isBackdrop(event)) closeDialog();
    startedOutside = false;
  });

function closeDialog(force=false) {
  if (!modal.open) return true;
  if (dialogDirty && !force && !confirm('Discard unsaved changes?')) return false;
  dialogDirty=false;
  if (camera) {camera.getTracks().forEach(track=>track.stop());camera=null;}
  modal.close();
  return true;
}

async function readFile(file,image,maxSize=1150) {
  if (!file?.size) return '';
  if (image) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 16000000) throw new Error('Choose a JPG, PNG or WebP image under 16 MB');
    const bitmap = await createImageBitmap(file);
    const canvas=document.createElement('canvas');
    const ratio=Math.min(1,maxSize/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*ratio));
    canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    bitmap.close();
    let quality=.77, output=canvas.toDataURL('image/jpeg',quality);
    while (output.length>270000&&quality>.25) output=canvas.toDataURL('image/jpeg',quality-=.1);
    if (output.length>270000) throw new Error('Could not compress this image enough');
    return output;
  }
  if (!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)||file.size>320000) {
    throw new Error('Choose a PDF or image under 320 KB');
  }
  return new Promise((resolve,reject)=>{
    const fileReader=new FileReader();
    fileReader.onload=()=>resolve(fileReader.result);
    fileReader.onerror=()=>reject(fileReader.error);
    fileReader.readAsDataURL(file);
  });
}

const list = columns => '<dl class="details-grid">'+columns.map(([label,value])=>'<div><dt>'+html(label)+'</dt>'+
  '<dd>'+html(value || '—')+'</dd></div>').join('')+'</dl>';

function recordForm(section,row,prefill={},afterSave) {
  if (!permitted(actor,section,row?'edit':'add')) throw new Error('Record permission denied');
  const values=row?.values ?? prefill;
  const entries = Object.entries(modules[section].fields)
    .filter(([name])=>section!=='inventory'||!['quantity','reorder'].includes(name))
    .map(([name,label])=>{
    const value=values[name] ?? '';
    if (['notes','description','body'].includes(name)) return textarea(name,label,value);
    if (['cover','attachment'].includes(name)) return input(name,label,'','file',
      'accept="'+(name==='cover'?'image/png,image/jpeg,image/webp':'image/png,image/jpeg,image/webp,application/pdf')+'"');
    if (name==='status') return select(name,label,section==='inventory' ?
      ['Available','On Hold',...(['Booked','Sold'].includes(value)?[value]:[])] : options.status,value);
    if (name==='stage' || name==='source') return select(name,label,options[name],value);
    const map={dealer:'dealers',client:'clients',item:'inventory',lead:'leads',employee:'staff'};
    if (map[name]) return select(name,label,name==='client'?clientChoices():choices(map[name]),value,'Select '+label.toLowerCase());
    if (name==='account') return select(name,label,workspace.accounts.map(a=>[a.id,a.name]),value,'Select account');
    return input(name,label,value,name==='due'?'date':name==='email'?'email':['phone','customerPhone'].includes(name)?'tel':'text',
      name==='name'?'required maxlength="160"':amountKeys.has(name)?'inputmode="decimal"':name==='rate'?'inputmode="decimal"':'');
  });
  const formSections=[
    ['Contact details','crm',['name','phone','email','cnic']],
    ['Property interest','inventory',['interest','budget','source']],
    ['Lead tracking','work',['stage','assigned','notes']]
  ];
  const fields=section==='leads'?formSections.map(([label,glyph,names])=>
    '<fieldset class="lead-section"><legend>'+svg(glyph)+html(label)+'</legend><div class="lead-fields">'+
    names.map(name=>entries[Object.keys(modules.leads.fields).indexOf(name)]).join('')+'</div></fieldset>').join(''):entries.join('');
  formPanel((row?'Edit ':'Add ')+title(section).replace(/s$/,''),
    section==='leads'?'Capture contact details, property interest and the sales stage.':'',fields,async data=>{
    for (const name of ['cover','attachment']) if (Object.hasOwn(data,name)) {
      const encoded=await readFile(data[name],name==='cover');
      if (encoded) data[name]=encoded; else delete data[name];
    }
    for (const name of amountKeys) if (data[name]) cents(data[name]);
    const patch=Object.fromEntries(Object.entries(data).filter(([key,value])=>!row||value!==values[key]));
    const recordId=row?.id ?? crypto.randomUUID();
    await command({type:'upsert',section,recordId,baseVersion:row?.version ?? 0,patch});
    toast('Record saved');
    return recordId;
  },{className:section==='leads'?'lead-form':'',afterSave});
}

function clientProfile(row,tab='overview') {
  const {id,values:v}=row;
  const bookings=workspace.bookings.filter(entry=>entry.client===id);
  const bookingIds=new Set(bookings.map(entry=>entry.id));
  const receipts=workspace.payments.filter(entry=>bookingIds.has(entry.booking));
  const documents=active('documents').filter(entry=>entry.values.client===id);
  const tabs=[['overview','Overview'],['bookings','Bookings'],['payments','Payments'],['documents','Documents'],['timeline','Timeline']];
  let content;
  if (tab==='bookings') content=sections(bookings,['Property','Sale','Paid','Balance'],entry=>tr(actionLink(info('inventory',entry.item),'bookingDetail:'+entry.id),html(amount(entry.net)),html(amount(entry.paid)),html(amount(bookingBalance(entry)))));
  else if (tab==='payments') content=sections(receipts,['Date','Amount'],entry=>tr(html(entry.date),html(amount(entry.amount))));
  else if (tab==='documents') content=sections(documents,['Document'],entry=>tr(actionLink(entry.values.name,'details:documents:'+entry.id)));
  else if (tab==='timeline') {
    const events=[...bookings.map(entry=>[entry.date,'Booking · '+info('inventory',entry.item),'bookingDetail:'+entry.id]),
      ...receipts.map(entry=>[entry.date,'Payment · '+amount(entry.amount),'bookingDetail:'+entry.booking])];
    events.sort((a,b)=>String(b[0]).localeCompare(String(a[0])));
    content=sections(events,['Date','Activity'],([date,label,go])=>tr(html(date),actionLink(label,go)));
  } else content=list(Object.entries(modules.clients.fields).filter(([key])=>v[key]).map(([key,label])=>[label,v[key]]));
  showDialog(v.name,'<section class="client-hero"><span class="person-avatar">'+html(v.name.slice(0,2).toUpperCase())+
    '</span><div><span>Outstanding balance</span><strong>'+html(amount(bookings.reduce((total,entry)=>total+bookingBalance(entry),0)))+
    '</strong></div>'+contactActions(v.phone)+'</section><nav class="profile-tabs" aria-label="Client profile sections">'+
    tabs.map(([key,label])=>'<button aria-pressed="'+(tab===key)+'" data-go="clientTab:'+id+':'+key+'">'+label+'</button>').join('')+'</nav>'+content+
    '<div class="dialog-actions">'+(canExport('clients')?button('Statement PDF','statement:clients:'+id):'')+
    (permitted(actor,'clients','delete')?button('Move to recycle bin','delete:clients:'+id):'')+
    (permitted(actor,'clients','edit')?button('Edit client','edit:clients:'+id,true):'')+'</div>');
}

function recordDetail(section,id) {
  if(!available(section)) throw new Error('Record permission denied');
  const row=active(section).find(item=>item.id===id);
  if (!row) throw new Error('Record unavailable');
  if (section==='clients') return clientProfile(row);
  const v=row.values;
  let extra = '';
  if (section==='dealers') {
    const rows=workspace.bookings.filter(booking=>booking.dealer===id);
    extra += '<h3>Bookings</h3>'+sections(rows,['Item','Price','Paid','Balance'],booking=>tr(
      actionLink(info('inventory',booking.item),'bookingDetail:'+booking.id),html(amount(booking.net)),
      html(amount(booking.paid)),html(amount(bookingBalance(booking)))));
    extra += '<h3>Commission ledger</h3>'+sections(workspace.commissions.filter(commission=>commission.payeeId===id),
      ['Earned','Paid','Status'],commission=>tr(html(amount(commission.amount)),html(amount(commission.paid)),tag(commission.status)));
    if (canExport(section)) extra += button('Statement PDF','statement:'+section+':'+id);
  }
  if (section==='inventory') {
    const gallery=active('documents').filter(item=>item.values.item===id&&item.values.attachment?.startsWith('data:image/'));
    if(gallery.length) extra+='<h3>Gallery</h3><div class="gallery-strip">'+gallery.map(item=>
      '<figure>'+smallImage(item.values.attachment,item.values.name)+'<figcaption>'+html(item.values.name)+'</figcaption></figure>').join('')+'</div>';
    extra+=button('Item QR','inventoryQr:'+id);
    if(permitted(actor,'documents','add')) extra+=button('Add gallery photo','galleryPhoto:'+id);
  }
  if (section==='inventory' && permitted(actor,'audit','view')) {
    const history=workspace.audit.filter(audit=>audit.section==='inventory'&&audit.after?.id===id&&
      (audit.before?.values.price!==audit.after.values.price||audit.before?.values.dealer!==audit.after.values.dealer));
    extra += '<h3>Price and assignment history</h3>'+sections(history,['Time','Price','Dealer'],
      audit=>tr(html(displayDate(audit.at)),html(audit.after.values.price || '—'),html(info('dealers',audit.after.values.dealer))));
  }
  if (section==='templates'&&canExport('templates')) extra+=button('Generate PDF','templatePdf:'+id);
  if (v.attachment) extra += button('Download attachment','attachment:'+id);
  const linkedLead=section==='followups'&&available('leads')&&active('leads').find(item=>item.id===v.lead);
  const phone=linkedLead?.values?.phone||v.phone||v.customerPhone;
  const stage=section==='leads'&&permitted(actor,'leads','edit')?
    '<label>Pipeline stage <select id="stage-change" data-id="'+id+'">'+selectOptions(stages,v.stage||'New')+'</select></label>':'';
  if(section==='leads') {
    const weights={'New':0,'Contacted':15,'Follow-up':30,'Negotiation':50,'Won':75,'Lost':0};
    const score=Math.min(100,(weights[v.stage]??0)+(v.phone?10:0)+(v.budget?10:0)+(v.interest?5:0));
    extra+='<p class="muted">Lead score: '+score+' / 100</p>';
  }
  const convert=section==='leads'&&v.stage==='Won'&&permitted(actor,'clients','add')?button('Convert to client','convert:'+id):'';
  const schedule=section==='leads'&&available('followups')&&permitted(actor,'followups','add')?
    button('Schedule follow-up / visit','followupFor:'+id):'';
  const edit=permitted(actor,section,'edit')?button('Edit','edit:'+section+':'+id,true):'';
  const remove=permitted(actor,section,'delete')?button('Move to recycle bin','delete:'+section+':'+id):'';
  if (section==='followups') {
    const timing=followupTiming(row);
    showDialog(v.name,'<div class="followup-card" data-timing="'+timing+'"><div class="followup-meta">'+
      '<span class="followup-badge">'+timing+'</span><time>'+html(v.due||'No date set')+'</time></div>'+
      list([['Lead',linkedLead?.values?.name||'—'],['Assigned to',v.assigned],['Notes',v.notes]])+'</div>'+
      '<div class="dialog-actions">'+contactActions(phone)+
      (edit&&v.status!=='Done'?button('Mark done','followupDone:'+id):'')+
      (edit?button('Edit / Reschedule','edit:followups:'+id,true):'')+remove+'</div>');
    return;
  }
  showDialog(v.name,(v.cover?'<div class="detail-cover">'+smallImage(v.cover,v.name)+'</div>':'')+
    list(Object.entries(modules[section].fields).filter(([key])=>!['cover','attachment','stage'].includes(key))
      .map(([key,label])=>[label,key==='lead'&&available('leads')?info('leads',v[key]):v[key]]))+stage+extra+
    '<div class="dialog-actions">'+contactActions(phone)+schedule+convert+
    (section==='staff'&&['Owner','Admin'].includes(actor.role)&&v.email?button('Set up staff login','staffLogin:'+id):'')+
    (section==='staff'&&available('payroll')?button('Advances & payments','staffPayments:'+id):'')+remove+edit+'</div>');
}

function clientLabel(id) {
  const client=active('clients').find(row=>row.id===id)?.values;
  return client ? [client.name,client.phone].filter(Boolean).join(' · ') : info('clients',id);
}

function clientChoices() {
  return active('clients').map(row=>[row.id,clientLabel(row.id)]);
}

function bookingForm(clientId='') {
  formPanel('New booking','Select an available item and set up payment terms.',
    select('client','Client',clientChoices(),clientId,'Choose client')+
    (permitted(actor,'clients','add')?'<div>'+button('Add client','bookingClient')+'</div>':'')+
    select('item','Available item',active('inventory').filter(item=>item.values.status==='Available').map(row=>[row.id,row.values.name]),'','Choose item')+
    input('price','Agreed price','','text','required inputmode="decimal"')+input('discount','Discount','0','text','inputmode="decimal"')+
    input('token','Token received','0','text','inputmode="decimal"')+select('cash','Token account',options.cash)+
    select('dealer','Dealer',choices('dealers'),'','Use item assignment')+
    input('date','Booking date',today(),'date','required')+input('count','Number of installments','12','number','required min="1" max="600"')+
    select('frequency','Frequency',options.frequency,'monthly')+input('firstDue','First due date',today(),'date','required'),async data=>{
      const cmd=await command({...data,type:'book',price:cents(data.price),discount:cents(data.discount),token:cents(data.token),count:Number(data.count)});
      toast(workspace.approvals?.some(row=>row.id===cmd.id)?'Discount approval requested':'Booking saved');
    });
  one('[name=item]',modal)?.addEventListener('change',event=>{
    const found=active('inventory').find(row=>row.id===event.target.value);
    const field=one('[name=price]',modal);
    if (found?.values.price) field.value=found.values.price;
  });
}

function receiptForm(selected='') {
  const rows=workspace.bookings.filter(row=>!row.cancelledAt&&bookingBalance(row)>0);
  formPanel('Record installment receipt',rows.length?'The receipt updates the booking balance and posts to the selected account.':
    'No active bookings have a balance due. Add a booking before recording an installment.',
    select('booking','Booking',rows.map(row=>[row.id,clientLabel(row.client)+' · '+info('inventory',row.item)+
      ' · '+amount(bookingBalance(row))]),selected,'Choose booking')+input('amount','Amount','','text','required inputmode="decimal"')+
    select('cash','Deposit account',options.cash)+input('date','Receipt date',today(),'date','required')+
    input('memo','Reference'),async data=>{
      await command({...data,type:'receipt',amount:cents(data.amount)});
      toast('Receipt saved');
    });
  const form=one('form',modal);
  if (form?.elements.booking) {
    form.elements.booking.required=true;
    if (!rows.length) one('[type=submit]',form).disabled=true;
  }
}

function bookingDetails(id) {
  const row=workspace.bookings.find(booking=>booking.id===id);
  if (!row) throw new Error('Booking unavailable');
  showDialog('Booking details',list([['Client',clientLabel(row.client)],['Item',info('inventory',row.item)],
    ['Sale price',amount(row.net)],['Paid',amount(row.paid)],['Balance',amount(bookingBalance(row))],
    ['Status',row.cancelledAt?'Cancelled':bookingBalance(row)===0?'Sold':'Booked']])+
    '<h3>Installment schedule</h3>'+sections(scheduleBalances(row),['#','Due date','Amount','Paid','Balance'],
      due=>tr(String(due.index),html(due.due),html(amount(due.amount+due.fee)),html(amount(due.paid)),html(amount(due.balance))))+
    '<div class="dialog-actions">'+(canExport('booking')?button('Schedule PDF','bookingPdf:'+id)+
      button('Agreement PDF','agreementPdf:'+id)+button('Quotation PDF','quotationPdf:'+id)+
      button('Invoice PDF','invoicePdf:'+id):'')+
    (!row.cancelledAt&&permitted(actor,'booking','approve')?button('Transfer booking','transferBooking:'+id)+
      button('Cancel booking','cancelBooking:'+id)+(workspace.settings.lateFee?.amount?
        button('Post overdue fees','lateFee:'+id):''):'')+
    (!row.cancelledAt&&bookingBalance(row)>0&&permitted(actor,'payments','add')?button('Record receipt','receiptFor:'+id,true):'')+'</div>');
}

function voucherForm() {
  const a=workspace.accounts.map(row=>[row.id,row.name]);
  const slots=Array.from({length:6},(_,i)=>'<div class="voucher-line">'+select('account'+i,'Account '+(i+1),a,'','Choose account')+
    input('debit'+i,'Debit','','text','inputmode="decimal"')+input('credit'+i,'Credit','','text','inputmode="decimal"')+'</div>').join('');
  formPanel('Post a voucher','Enter up to six lines. Debits and credits must balance.',
    select('kind','Voucher type',['Receipt','Payment','Journal','Contra'],'Journal')+input('date','Posting date',today(),'date','required')+
    input('memo','Reference or memo')+slots,async data=>{
      const lines=[];
      for (let i=0;i<6;i++) {
        if (data['account'+i] || data['debit'+i] || data['credit'+i]) lines.push({
          accountId:data['account'+i],debit:cents(data['debit'+i]),credit:cents(data['credit'+i])});
      }
      await command({type:'voucher',kind:data.kind,date:data.date,memo:data.memo,lines});
      toast('Voucher posted');
    },{label:'Post voucher'});
}

function voucherDetails(id) {
  const voucher=workspace.vouchers.find(row=>row.id===id);
  if (!voucher) throw new Error('Voucher unavailable');
  const p=voucher.payload;
  const reversed=workspace.vouchers.some(row=>row.payload.reversalOf===id);
  showDialog(p.type+' voucher',list([['Date',p.date],['Reference',p.memo],['Voucher ID',voucher.id]])+
    sections(p.lines,['Account','Debit','Credit'],line=>tr(html(workspace.accounts.find(a=>a.id===line.accountId)?.name),
      html(amount(line.debit)),html(amount(line.credit))))+
    '<div class="dialog-actions">'+(canExport('vouchers')?button('Voucher PDF','voucherPdf:'+id):'')+
    (!p.reversalOf&&!reversed&&workspace.manualVoucherIds?.includes(id)&&permitted(actor,'vouchers','approve')?button('Reverse voucher','reverse:'+id):'')+'</div>');
}

function ledgerDetail(id) {
  const account=workspace.accounts.find(row=>row.id===id);
  if (!account) throw new Error('Account unavailable');
  const rows=workspace.vouchers.flatMap(voucher=>voucher.payload.lines.filter(line=>line.accountId===id)
    .map(line=>({...line,date:voucher.payload.date,memo:voucher.payload.memo,id:voucher.id})));
  showDialog(account.name,sections(rows,['Date','Voucher','Debit','Credit'],row=>tr(html(row.date),
    actionLink(row.memo||'Open','voucherDetail:'+row.id),html(amount(row.debit)),html(amount(row.credit)))));
}

function designPage() {
  const theme=currentTheme();
  return heading('Design Center','Preview settings on this device and sync your preferred layout.',tag('UI '+interfaceVersion))+
    '<section class="panel"><form id="design-form" class="form-grid">'+
    select('preset','Theme',Object.keys(themes),Object.hasOwn(themes,theme.preset)?theme.preset:defaultPreset)+
    select('nav','Navigation',['Default','Bottom Tab Bar','Floating Dock','Left Sidebar','Icon Rail','Top Tabs',
      'Hamburger Drawer','Command Palette'],theme.nav ?? 'Default')+
    select('density','Density',['Compact','Comfortable','Spacious'],theme.density ?? 'Comfortable')+
    select('radius','Corners',['Sharp','Rounded','Pill'],theme.radius ?? 'Rounded')+
    select('animation','Page animation',['Fade','Slide','Scale'],theme.animation ?? 'Slide')+
    select('motion','Animation',['On','Reduced','Off'],theme.motion ?? 'On')+
    select('font','Font',['System','Humanist','Serif','Urdu Nastaliq'],theme.font ?? 'System')+
    input('size','Font size',theme.size ?? 15,'number','min="13" max="20"')+
    input('lockMinutes','Lock after idle minutes',theme.lockMinutes??15,'number','min="1" max="120"')+
    select('direction','Reading direction',['LTR','RTL'],theme.direction ?? 'LTR')+
    input('primary','Custom primary (optional)',theme.primary ?? '','text','placeholder="#5147c9" pattern="#[0-9a-fA-F]{6}"')+
    input('accent','Custom accent (optional)',theme.accent ?? '','text','placeholder="#5147c9" pattern="#[0-9a-fA-F]{6}"')+
    input('background','Custom background (optional)',theme.background ?? '','text','placeholder="#f5f6fa" pattern="#[0-9a-fA-F]{6}"')+
    '<div class="head-actions wide"><button class="primary">Save preferences</button>'+button('Reset','resetTheme')+
    button('Export JSON','exportTheme')+'<label class="secondary import-theme">Import JSON<input type="file" id="theme-import" accept="application/json"></label></div>'+
    '</form></section>';
}

function companyPage() {
  const rule=workspace.settings.commissionRule;
  const dealer=rule?.dealer;
  const mode=dealer && !['percentage','fixed'].includes(dealer.type)?'existing':dealer?.type??'percentage';
  const trigger=rule?.trigger?.type??'booking';
  return heading('Company settings','Set your business currency, approval threshold and default commission rules.')+
    '<section class="panel"><form id="company-form" class="form-grid">'+input('name','Company name',workspace.name,'text','required')+
    (workspace.settings.logo?'<div class="logo-settings">'+smallImage(workspace.settings.logo,'Current company logo')+'</div>':'')+
    input('logo','Company logo','','file','accept="image/jpeg,image/png,image/webp"')+
    select('logoVisible','Show company logo',[['yes','Show'],['no','Hide']],workspace.settings.logoVisible===false?'no':'yes')+
    (workspace.settings.logo?select('removeLogo','Saved logo',[['no','Keep'],['yes','Remove']],'no'):'')+
    input('currency','Currency code',workspace.currency,'text','required pattern="[A-Z]{3}"')+
    input('discountThreshold','Discount approval threshold (%)',workspace.settings.discountThreshold??10,'number','min="0" max="100" required')+
    input('lateFee','Flat late fee per installment',String((workspace.settings.lateFee?.amount??0)/100),'text','inputmode="decimal"')+
    input('lateDays','Days overdue for late fee',workspace.settings.lateFee?.days??1,'number','min="1" max="365"')+
    '<fieldset class="wide commission-controls" id="commission-controls"><legend>Automatic dealer commission</legend>'+
    '<p class="muted">Assign a dealer to the booking or property. A dealer’s own rate takes priority over this default.</p>'+
    '<div class="commission-fields">'+
    select('commissionMode','Default commission',[['percentage','Percentage of sale'],['fixed','Fixed amount'],
      ...(mode==='existing'?[['existing','Keep existing tiered rule']]:[])],mode)+
    input('commissionRate','Commission rate (%)',dealer?.type==='percentage'?dealer.rate/100:2,'number','min="0" max="100" step="0.01"')+
    input('commissionAmount','Fixed commission',dealer?.type==='fixed'?dealer.amount/100:0,'number','min="0" step="0.01"')+
    select('commissionTrigger','Eligible for approval',[['booking','On booking'],['full','On full payment'],['threshold','After payment percentage']],trigger)+
    input('commissionThreshold','Payment received (%)',rule?.trigger?.rate!=null?rule.trigger.rate/100:50,'number','min="0.01" max="99.99" step="0.01"')+
    '</div></fieldset>'+
    '<div class="wide"><button class="primary">Save company settings</button></div></form></section>';
}

function healthPage() {
  const rejected=saved.failures;
  return heading('Health & backup','Review the local queue, cloud connection and backup controls.',button('Sync now','sync',true))+
    '<div class="dashboard-grid"><section class="panel"><h2>Device and sync</h2>'+list([
      ['Queued',String(saved.queue.length)],['Rejected',String(rejected.length)],['Cloud revision',String(saved.base.revision)],
      ['Last sync result',onlineError||'Ready'],['Offline access until',displayDate(saved.leaseUntil)],
      ['Version','1.0'],['Local storage','Encrypted IndexedDB']])+
    '<div class="head-actions">'+button('Check device storage','storage')+button('Devices','devices')+
    (installPrompt?button('Install app','install'):'')+(onlineError.includes('Sign in again')?button('Reconnect account','reconnect'):'')+'</div></section>'+
    '<section class="panel"><h2>Drive backups</h2><p class="muted">Backups stay in the private workspace folder.</p><div class="head-actions">'+
    (actor.role==='Owner'?button('Create backup','backup')+button('Browse backups','backups'):'')+
    button('Change device PIN','pinChange')+button('Set sign-in password','setPassword')+button('Sign out on this device','logout')+'</div></section></div>'+
    '<section class="panel"><h2>Rejected changes</h2>'+sections(rejected.slice().reverse(),['Time','Action','Reason'],row=>tr(
      html(displayDate(row.at)),html(row.command.type),html(row.reason)))+'</section>'+
    '<section class="panel"><h2>Conflict log</h2>'+sections(workspace.conflicts.slice().reverse().slice(0,100),['Record','Applied fields','Skipped fields'],
      row=>tr(html(row.recordId),html(row.applied.join(', ')),html(row.skipped.join(', '))))+'</section>'+
    (permitted(actor,'inventory','delete')?'<section class="panel"><h2>Recycle bin</h2>'+
      sections(Object.entries(workspace.collections).flatMap(([section,rows])=>rows.filter(row=>row.deletedAt&&
        Date.now()-row.deletedAt<=30*86400000).map(row=>({...row,section}))),['Record','Section','Deleted',''],
        row=>tr(html(row.values.name),html(title(row.section)),html(displayDate(row.deletedAt)),actionLink('Restore','restore:'+row.section+':'+row.id)))+'</section>':'');
}

function alertsPage() {
  const prefs=workspace.settings.alerts ?? {};
  return heading('Gmail alerts','Configure scheduled installment and follow-up email.',button('Send test email','testEmail'))+
    '<section class="panel"><form id="alert-form" class="form-grid">'+select('enabled','Due and follow-up alerts',[['yes','Enabled'],['no','Disabled']],prefs.enabled===false?'no':'yes')+
    select('newLead','New lead email to Owner',[['no','Off'],['yes','On']],prefs.newLead?'yes':'no')+
    select('newFollowup','New follow-up email to Owner',[['no','Off'],['yes','On']],prefs.newFollowup?'yes':'no')+
    select('ownerFollowupDue','Due today email to Owner',[['no','Off'],['yes','On']],prefs.ownerFollowupDue?'yes':'no')+
    textarea('body','Installment email template',prefs.body||'Hello {client_name}, your installment of {amount} is due on {due_date}.')+
    '<div class="wide"><button class="primary">Save alert settings</button></div></form></section>'+
    ((actor.role==='Owner'||canOpenStaffChat())?'<section class="panel"><h2>Phone notifications</h2>'+button('Manage phone notifications','phoneNotifications')+'</section>':'')+
    '<section class="panel"><h2>Delivery log</h2>'+sections((workspace.mail ?? []).slice().reverse().slice(0,100),
      ['To','Subject','Status','Attempts'],row=>tr(html(row.to),html(row.subject),tag(row.status),html(row.attempts)))+'</section>';
}

function billingPage() {
  const data=workspace.subscription;
  return heading('Subscription','Review your plan or submit a manual payment for activation.')+
    '<section class="panel">'+list([['Plan',data.plan],['Expires',data.expires?displayDate(data.expires):'No expiry'],
      ['Pending plan',data.request?.plan]])+(actor.role==='Owner'?button('Submit payment','billingPayment',true):'')+'</section>';
}

function platformPage() {
  return heading('Platform administration','Review tenant usage and activate manual subscriptions.',button('Refresh','loadPlatform'))+
    '<section class="panel">'+sections(superRows??[],['Company','Users','Records','Plan','Expiry','Pending',''],
      row=>tr(html(row.name),html(row.users),html(row.records),html(row.subscription.plan),
      html(displayDate(row.subscription.expires)),html(row.subscription.request?.plan||'—'),
      actionLink('Manage','platformTenant:'+row.id)))+'</section>';
}

function page() {
  if (modules[route]?.fields) return collection(route);
  switch (route) {
    case 'dashboard': return dashboard();
    case 'staffChat': return heading('Staff Chat','')+'<section id="staff-chat-page"></section>';
    case 'worldChat': return heading('Asaas Chat','')+'<section id="asaas-chat-page"></section>';
    case 'booking': return bookingsPage();
    case 'payments': return paymentsPage();
    case 'commissions': return commissionsPage();
    case 'finance': return financePage();
    case 'expenses': case 'purchases': case 'stock': case 'payroll': case 'reportViews': case 'approvals': return activityPage(route);
    case 'accounts': return accountsPage();
    case 'vouchers': return vouchersPage();
    case 'audit': return heading('Activity log','Company changes, approvals and financial postings.',exportsBar('audit'))+
      sections(workspace.audit.slice().reverse().slice(0,200),['Time','User','Action','Section'],row=>
        tr(html(displayDate(row.at)),html(row.actorId),html(row.action),html(row.section||'Finance')));
    case 'connections': return heading('Lead connections','Set up the sources you use for automatic lead intake.',button('Import leads','import:leads'))+
      '<div class="people-grid">'+['WhatsApp','Facebook','Instagram','Website','Google Business','Other'].map(source=>
        '<section class="person-card"><span class="person-avatar">'+html(source.slice(0,2))+
        '</span><h3>'+html(source)+'</h3>'+
        button('Set up '+source,'leadConnection:'+source,true)+'</section>').join('')+'</div>';
    case 'design': return designPage();
    case 'company': return companyPage();
    case 'health': return healthPage();
    case 'alerts': return alertsPage();
    case 'billing': return billingPage();
    case 'platform': return platformPage();
    case 'members': return heading('Users','Invite team members by email and assign workspace access.',button('Manage members','membersList',true));
    default: return dashboard();
  }
}

function exportRows(section) {
  if (modules[section]?.fields) {
    const fields=Object.entries(modules[section].fields).filter(([key])=>!['cover','attachment'].includes(key));
    return [fields.map(([,name])=>name),...filteredRows(section).map(row=>fields.map(([key])=>row.values[key]??''))];
  }
  if (section==='finance') return [['Account','Debit','Credit'],...financeTotals().balance.map(row=>[
    workspace.accounts.find(a=>a.id===row.accountId)?.name,amount(row.debit),amount(row.credit)])];
  if (section==='booking') return [['Client','Property','Date','Total','Paid','Balance'],...workspace.bookings
    .filter(row=>!filter||[row.id,info('clients',row.client),info('inventory',row.item)].some(v=>v.toLowerCase().includes(filter.toLowerCase())))
    .map(row=>[info('clients',row.client),info('inventory',row.item),row.date,amount(row.net),amount(row.paid),amount(bookingBalance(row))])];
  if (section==='payments') return [['Date','Account','Amount','Booking'],...workspace.payments.map(row=>[row.date,row.account,amount(row.amount),row.booking])];
  if (section==='commissions') return [['Payee','Earned','Paid','Status'],...workspace.commissions.map(row=>[info('dealers',row.payeeId),amount(row.amount),amount(row.paid),row.status])];
  if (section==='vouchers') return [['Date','Type','Reference','Account','Debit','Credit'],...workspace.vouchers.flatMap(row=>
    row.payload.lines.map(line=>[row.payload.date,row.payload.type,row.payload.memo,line.accountId,amount(line.debit),amount(line.credit)]))];
  if (section==='accounts') return [['Account','Type'],...workspace.accounts.map(row=>[row.name,row.type])];
  if (section==='expenses') return [['Date','Expense','Category','Gross','Withheld','Account'],...(workspace.expenses??[])
    .map(row=>[row.date,row.name,row.category,amount(row.amount),amount(row.tax),row.account])];
  if (section==='purchases') return [['Date','Supplier','Item','Quantity','Total','Paid','Status'],...(workspace.purchases??[])
    .map(row=>[row.date,info('suppliers',row.supplier),info('inventory',row.item),row.quantity,amount(row.amount),amount(row.paid),row.status])];
  if (section==='stock') return [['Date','Item','Change','Balance','Memo'],...(workspace.stock??[])
    .map(row=>[row.date,info('inventory',row.item),row.quantity,row.balance,row.memo])];
  if (section==='payroll') return [['Date','Staff','Type','Amount','Account'],...payrollRows()
    .map(row=>[row.date,info('staff',row.employee),row.kind,amount(row.amount),row.cash])];
  if (section==='audit') return [['Time','User','Action','Section'],...workspace.audit.map(row=>[displayDate(row.at),row.actorId,row.action,row.section])];
  throw new Error('Export unavailable');
}

async function pdf(name,rows,options={}) {
  const {makePdf}=await import('./pdf.mjs');
  download(name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.pdf',
    await makePdf(name,workspace.name,rows,{logo:workspace.settings.logo,...options}));
}

async function exportList(section,format) {
  if (!canExport(section)) throw new Error('Export permission denied');
  const rows=exportRows(section);
  if (format==='pdf') return pdf(title(section),rows,section==='inventory'?{pictures:filteredRows(section).map(row=>row.values.cover)}:{});
  if (format==='xlsx') {
    const {writeWorkbook}=await import('./spreadsheets-vendor.mjs');
    return download(section+'.xlsx',await writeWorkbook(rows));
  }
  download(section+'.csv',new Blob(['\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
}

function safeAttachment(value) {
  if (!/^data:(application\/pdf|image\/(jpeg|png|webp));base64,[A-Za-z0-9+/=]+$/.test(value??'')) throw new Error('Attachment is unavailable');
  const [prefix,data]=value.split(',');
  const bytes=Uint8Array.from(atob(data),char=>char.charCodeAt(0));
  const type=prefix.slice(5).split(';')[0];
  return {file:new Blob([bytes],{type}),ext:type.split('/')[1]};
}

async function detailExport(action,id) {
  if (action==='receiptPdf') {
    if (!canExport('payments')) throw new Error('Export permission denied');
    const row=workspace.payments.find(payment=>payment.id===id);
    if (!row) throw new Error('Receipt unavailable');
    const booking=workspace.bookings.find(item=>item.id===row.booking);
    pdf('Payment receipt',[['Receipt',id],['Date',row.date],['Client',info('clients',booking?.client)],
      ['Property',info('inventory',booking?.item)],['Received',amount(row.amount)],['Account',row.account]],{qr:'CRM:receipt:'+row.id});
  } else if (action==='voucherPdf') {
    if (!canExport('vouchers')) throw new Error('Export permission denied');
    const row=workspace.vouchers.find(voucher=>voucher.id===id);
    if (!row) throw new Error('Voucher unavailable');
    pdf(row.payload.type+' voucher',[['Voucher',id],['Date',row.payload.date],['Reference',row.payload.memo],
      ['Account','Debit','Credit'],...row.payload.lines.map(line=>[line.accountId,amount(line.debit),amount(line.credit)])]);
  } else {
    if (!canExport('booking')) throw new Error('Export permission denied');
    const row=workspace.bookings.find(booking=>booking.id===id);
    if (!row) throw new Error('Booking unavailable');
    const header=[['Booking',id],['Client',info('clients',row.client)],['Property',info('inventory',row.item)],
      ['Booking date',row.date],['Agreed sale price',amount(row.net)],['Total received',amount(row.paid)]];
    if (action==='agreementPdf') header.push(['Client signature: ____________________'],['Company signature: ____________________']);
    return pdf(({agreementPdf:'Booking agreement',quotationPdf:'Quotation',invoicePdf:'Invoice'})[action]??'Installment schedule',
      [...header,['Due date','Amount','Paid','Balance'],
      ...scheduleBalances(row).map(due=>[due.due,amount(due.amount+due.fee),amount(due.paid),amount(due.balance)])]);
  }
}

function searchDialog() {
  showDialog('Search workspace','<label class="inline-search">'+svg('search')+
    '<input id="global-query" placeholder="Search clients, inventory, dealers and receipts…"></label>'+
    '<div id="search-results" class="search-results"></div>');
  const query=one('#global-query');
  const update=()=>{
    const q=query.value.trim().toLowerCase();
    const matches=Object.values(groups).flatMap(([,pages])=>pages).filter(available).filter(id=>!q||title(id).toLowerCase().includes(q))
      .map(id=>[title(id),id]);
    if (q) for (const section of ['leads','clients','inventory','dealers']) {
      for (const row of active(section).filter(row=>Object.entries(row.values).some(([key,value])=>
        ['name','phone','location','category'].includes(key)&&value.toLowerCase().includes(q))).slice(0,8)) {
        matches.push([row.values.name+' · '+title(section),'details:'+section+':'+row.id]);
      }
    }
    if (q) for (const row of workspace.payments.filter(row=>row.id.toLowerCase().includes(q)).slice(0,6)) {
      matches.push(['Receipt '+row.id.slice(0,8),'bookingDetail:'+row.booking]);
    }
    one('#search-results').innerHTML=matches.slice(0,35).map(([label,go])=>actionLink(label,go)).join('')||
      '<p class="muted">No matches.</p>';
  };
  query.addEventListener('input',update);
  update();
  query.focus();
}

async function membersDialog() {
  const rows=await api('members',{companyId:workspace.companyId});
  showDialog('Workspace users',sections(rows,['Email','Role','Access',''],row=>tr(html(row.email),tag(row.role),
    html(row.disabled?'Disabled':'Active'),row.role==='Owner'?'':actionLink('Edit','member:'+encodeURIComponent(row.email)+':'+row.role+
      ':'+(row.disabled?'yes':'no'))))+ '<div class="dialog-actions">'+button('Invite user','member',true)+'</div>');
}

function roleAccessPreview(role,disabled=false) {
  if(disabled) return '<p class="muted">This user cannot open the workspace while access is disabled.</p>';
  const subject={role};
  const recordScope={
    'Sales Agent':'Inventory is view-only. Leads, clients and related records are limited to the agent’s own or assigned records.',
    Client:'Bookings and receipts are limited to the linked client.',
    Dealer:'Property, client, booking and commission records are limited to the linked dealer.'
  };
  return (recordScope[role]?'<p class="muted">'+html(recordScope[role])+'</p>':'')+
    '<div class="role-access-groups">'+Object.entries(groups).filter(([key])=>key!=='dashboard').map(([, [group,pages]])=>
      '<section><h3>'+html(group)+'</h3><ul>'+pages.map(id=>
        '<li><span>'+html(title(id))+'</span><b data-access="'+(availableFor(id,subject)?'yes':'no')+'">'+
        (availableFor(id,subject)?'Can open':'No access')+'</b></li>').join('')+'</ul></section>'
    ).join('')+'</div>';
}

function roleAccessField(role,disabled=false,expanded=true) {
  return '<details class="wide role-access"'+(expanded?' open':'')+'><summary>What this role can open</summary>'+
    '<div class="role-access-preview">'+roleAccessPreview(role,disabled)+'</div></details>';
}

function staffCodeDialog(email,result) {
  const expiry = new Intl.DateTimeFormat('en-PK',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Karachi'}).format(result.validUntil);
  const opened = showDialog('Staff sign-in code',
    '<p>'+html(email)+'</p><p>This code can be used once. It expires '+html(expiry)+' (Pakistan time).</p>'+
    '<p>The staff member opens Asaas, selects Use staff code, and enters their email and this code.</p>'+
    '<label>Staff sign-in code<input id="staff-code-value" readonly value="'+html(result.code)+'"></label>'+
    '<div class="dialog-actions"><button type="button" class="secondary" id="copy-staff-code">Copy code</button>'+
    button('Done','dialogClose')+'</div>');
  if (opened) one('#copy-staff-code',modal).onclick = async () => {
    const field=one('#staff-code-value',modal);
    try {await navigator.clipboard.writeText(field.value);toast('Staff code copied');}
    catch {field.select();}
  };
}

const staffPinField = () => input('code','Set a 6-digit staff code','','password',
  'required minlength="6" maxlength="6" pattern="[0-9]{6}" inputmode="numeric" autocomplete="new-password"');

function validateStaffPin(code) {
  if (!/^\d{6}$/.test(code)) throw new Error('Enter exactly six digits');
  if (/^(\d)\1{5}$/.test(code) || ['123456','654321','012345','543210'].includes(code)) {
    throw new Error('Choose a less predictable staff code');
  }
}

async function issueStaffCode(email,code) {
  const companyId=workspace.companyId;
  validateStaffPin(code);
  const result=await api('issueStaffLoginCode',{email,companyId,code});
  return workspace?.companyId===companyId ? result : null;
}

function staffPinForm(email) {
  formPanel('Set staff sign-in code','Choose a six-digit code. It can be used once and expires in 24 hours.',
    '<p class="wide">'+html(email)+'</p>'+staffPinField(),
    ({code})=>issueStaffCode(email,code),
    {label:'Save staff code',afterSave:result=>{if(result) staffCodeDialog(email,result);}});
}

async function staffLogin(id) {
  if(!['Owner','Admin'].includes(actor.role)) throw new Error('User management permission denied');
  const record=active('staff').find(row=>row.id===id);
  const email=record?.values.email?.trim().toLowerCase();
  if(!email) throw new Error('Save a staff email first.');
  const companyId=workspace.companyId;
  const loading = showDialog('Staff login','<p id="staff-access-loading" role="status">Checking staff access…</p>');
  if (!loading) return;
  const marker = one('#staff-access-loading',modal);
  let users;
  try {users=await api('members',{companyId});}
  catch (error) {
    if (modal.open && marker?.isConnected) marker.textContent=errorText(error);
    return;
  }
  if(workspace?.companyId!==companyId || !modal.open || !marker?.isConnected) return;
  const existing=users.find(user=>user.email===email);
  if(existing) return showDialog('Staff login', '<p>'+html(email)+'</p><p>'+
    html(existing.disabled?'Access disabled. Manage it in Workspace users.':'Workspace access is active as '+existing.role+'.')+
    '</p>'+roleAccessField(existing.role,existing.disabled,false)+
    (!existing.disabled && !['Owner','Client','Dealer'].includes(existing.role) && (existing.role!=='Admin'||actor.role==='Owner') ?
      button('Set 6-digit staff code','issueStaffCode:'+encodeURIComponent(email),true) : '')+button('Workspace users','membersList'));
  formPanel('Set up staff login','Enable the staff account and choose the six-digit code you will give the staff member.',
    '<p class="wide">'+html(email)+'</p>'+select('role','Staff role',['Sales Agent','Manager','Accountant','Viewer'],'Sales Agent')+
    staffPinField()+roleAccessField('Sales Agent'),async ({role,code})=>{
      validateStaffPin(code);
      await api('changeMember',{email,role,companyId,createOnly:true});
      try {return await issueStaffCode(email,code);}
      catch (error) {return {issueError:errorText(error)};}
    },{label:'Enable staff login',afterSave:result=>{
      if (result?.code) staffCodeDialog(email,result);
      else if (result?.issueError) toast('Access enabled. Reopen Staff login to set the code. '+result.issueError);
    }});
}

function memberForm(email='',role='Sales Agent',disabled='no') {
  formPanel(email?'Edit workspace access':'Invite a workspace user',
    'The member can sign in with the email address you enter here.',
    input('email','Email',email,'email','required')+select('role','Role',options.role,role)+
    select('disabled','Disable access',[['no','No'],['yes','Yes']],disabled)+
    select('clientId','Client portal record',choices('clients'),'','Only for Client role')+
    select('dealerId','Dealer profile',choices('dealers'),'','Only for Dealer role')+
    roleAccessField(role,disabled==='yes'),async data=>{
      await api('changeMember',{...data,disabled:data.disabled==='yes',companyId:workspace.companyId});
      toast('Workspace access saved');
    });
}

function calendarDialog() {
  const now=new Date();
  const year=now.getFullYear(),month=now.getMonth();
  const start=new Date(year,month,1).getDay();
  const days=new Date(year,month+1,0).getDate();
  const cells=Array(start).fill('<div></div>');
  for (let i=1;i<=days;i++) {
    const date=year+'-'+String(month+1).padStart(2,'0')+'-'+String(i).padStart(2,'0');
    const links=active('followups').filter(row=>row.values.due===date).map(row=>
      actionLink(row.values.name,'details:followups:'+row.id)).join('');
    cells.push('<div><b>'+i+'</b>'+links+'</div>');
  }
  showDialog(now.toLocaleDateString('en-PK',{month:'long',year:'numeric'}),
    '<div class="calendar">'+['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=>'<strong>'+day+'</strong>').join('')+cells.join('')+'</div>');
}

async function moveStage(id,stage) {
  const row=active('leads').find(item=>item.id===id);
  if (!row || !stages.includes(stage)) return;
  await command({type:'upsert',section:'leads',recordId:id,baseVersion:row.version,patch:{stage}});
  render({preserve:true});
}

async function phoneNotifications() {
  const owner = actor.role === 'Owner';
  if (!owner && !canOpenStaffChat()) throw new Error('Phone notifications are unavailable for this account.');
  if (!isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    throw new Error('This browser cannot receive phone notifications. On iPhone, open Asaas from your Home Screen.');
  const registration=await navigator.serviceWorker.getRegistration();
  if(!registration?.active) throw new Error('Open Asaas online and reload once before enabling notifications.');
  const identity={companyId:workspace.companyId,deviceId:saved.deviceId};
  const token=session?.token;
  let status;
  try {
    status=await api('phonePushStatus',identity,token);
  } catch (error) {
    const message=errorText(error);
    if (!/Unknown request|awaiting server setup/i.test(message)) throw error;
    const oldBackend=/Unknown request/i.test(message);
    showDialog('Phone notifications','<p class="muted">'+(oldBackend?
      'The live Apps Script deployment is running older code. Deploy the Asaas notification backend before enabling phone alerts.':
      'The notification backend is installed. Configure the push sender and Script Properties to turn on remote alerts.')+
      '</p><div class="dialog-actions">'+button('Test display on this phone','phoneDisplayTest')+'</div>');
    return;
  }
  const {publicKey,preferences}=status;
  if (!workspace || workspace.companyId!==identity.companyId || saved?.deviceId!==identity.deviceId) return;
  formPanel('Phone notifications','Choose which alerts to receive on this phone.',
    (owner ? select('lead','New lead',[['yes','On'],['no','Off']],preferences?.lead===false?'no':'yes')+
    select('followup','Follow-up due today',[['yes','On'],['no','Off']],preferences?.followup===false?'no':'yes') : '')+
    (canOpenStaffChat() ? select('chat','Staff Chat',[['yes','On'],['no','Off']],preferences?.chat===false?'no':'yes') : '')+
    (preferences?'<div class="wide">'+button('Send test notification','phonePushTest')+
      button('Disable on this phone','phonePushRemove')+'</div>':''),
    async data=>{
      if (Notification.permission==='default' && await Notification.requestPermission()!=='granted')
        throw new Error('Allow notifications in your browser settings and try again.');
      if (Notification.permission!=='granted') throw new Error('Notifications are blocked in browser settings.');
      const bytes=Uint8Array.from(atob(publicKey.replaceAll('-','+').replaceAll('_','/')+'='),ch=>ch.charCodeAt(0));
      let subscription=await registration.pushManager.getSubscription();
      if (subscription?.options.applicationServerKey) {
        const oldKey=new Uint8Array(subscription.options.applicationServerKey);
        if(oldKey.length!==bytes.length||bytes.some((byte,i)=>byte!==oldKey[i])){
          await subscription.unsubscribe();
          subscription=null;
        }
      }
      subscription??=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
      await api('phonePushSave',{...identity,subscription:subscription.toJSON(),lead:data.lead==='yes',followup:data.followup==='yes',chat:data.chat==='yes'},token);
    },{label:preferences?'Save phone notifications':'Enable phone notifications',afterSave:()=>toast('Phone notifications saved')});
}

async function action(raw) {
  if (raw === 'worldChat') return navigation('worldChat');
  if (raw === 'staffChat') return navigation('staffChat');
  const [verb,first,second,third]=raw.split(':');
  if (verb==='issueStaffCode') return staffPinForm(decodeURIComponent(first));
  if (verb==='companyCommission') {
    navigation('company');
    one('#commission-controls')?.scrollIntoView({block:'nearest'});
    one('[name=commissionMode]')?.focus({preventScroll:true});
    return;
  }
  if (verb==='replayMotion') {
    const main=one('#main');
    if (!main) return;
    main.classList.remove('page-enter');
    void main.offsetWidth;
    main.classList.add('page-enter');
    return;
  }
  if (verb==='setupDeviceUnlock') return formPanel('Set up device unlock',
    'Confirm your CRM PIN, then follow your device’s prompts. You may be asked to verify twice.',
    input('pin','Current CRM PIN','','password','required inputmode="numeric" autocomplete="current-password"'),
    async ({pin})=>{
      if (writing) throw new Error('Wait for the current save to finish');
      writing=true;
      try {
        const vault=await getVault();
        if(vault?.generation!==generation) throw new Error('Lock and reopen this workspace before changing device unlock');
        generation=await enableDeviceUnlock(pin,vault,actor.email||'CRM workspace');
        deviceUnlockEnabled=true;
      } finally {writing=false;}
    },{label:'Enable device unlock'});
  if (verb==='removeDeviceUnlock') {
    if (writing) throw new Error('Wait for the current save to finish');
    writing=true;
    try {
      const vault=await getVault();
      if(vault?.generation!==generation) throw new Error('Lock and reopen this workspace before changing device unlock');
      generation=await removeDeviceUnlock(vault);
      deviceUnlockEnabled=false;
    } finally {writing=false;}
    closeDialog(true);
    return toast('Device unlock removed');
  }
  if (verb==='myProfile') return showDialog('My profile','<div class="profile-photo-menu"><span class="avatar">'+
    profileAvatar()+'</span><span>'+html(displayName())+'<br><small>'+html(actor.email||actor.role)+'</small></span></div><div class="dialog-actions">'+
    button('Change display name','editDisplayName')+
    button(profilePhoto()?'Change photo':'Add photo','editProfilePhoto',true)+
    (profilePhoto()?button('Remove photo','removeProfilePhoto'):'')+
    (deviceUnlockEnabled?button('Remove device unlock','removeDeviceUnlock'):
      canUseDeviceUnlock()?button('Set up fingerprint / device unlock','setupDeviceUnlock'):'')+
    ((actor.role==='Owner'||canOpenStaffChat())?button('Phone notifications','phoneNotifications',true):'')+
    button('Lock workspace','lock')+button('Sign out','logout')+'</div>');
  if (verb==='editDisplayName') return formPanel('Change display name','This name appears in your dashboard greeting and Staff Chat.',
    input('name','Display name',displayName(),'text','required maxlength="60" autocomplete="name"'),
    async ({name})=>{await command({type:'displayName',name});});
  if (verb==='editProfilePhoto') return formPanel('Profile photo','Choose a photo for this device.',
    input('photo','Profile photo','','file','accept="image/jpeg,image/png,image/webp" required'),
    async ({photo})=>{
      if (!photo?.size) throw new Error('Choose a profile photo');
      saveProfilePhoto(await readFile(photo,true,128));
    });
  if (verb==='removeProfilePhoto') {
    saveProfilePhoto('');
    closeDialog(true);
    render({preserve:true});
    return;
  }
  if (verb==='new') return recordForm(first);
  if (verb==='edit') return recordForm(first,active(first).find(row=>row.id===second));
  if (verb==='details') return recordDetail(first,second);
  if (verb==='pdf'||verb==='csv'||verb==='xlsx') return exportList(first,verb);
  if (['receiptPdf','bookingPdf','agreementPdf','voucherPdf','quotationPdf','invoicePdf'].includes(verb)) return detailExport(verb,first);
  if (verb==='delete'||verb==='restore') {
    if (verb==='delete'&&!confirm('Move this record to the recycle bin?')) return;
    await command({type:verb,section:first,recordId:second});
    closeDialog(true);render();
    return;
  }
  if (verb==='attachment') {
    const row=active('documents').find(item=>item.id===first);
    if (!row) throw new Error('Attachment unavailable');
    const {file,ext}=safeAttachment(row.values.attachment);
    return download(row.values.name.replace(/[^a-z0-9]+/gi,'-')+'.'+ext,file);
  }
  if (verb==='convert') {
    const row=active('leads').find(item=>item.id===first);
    if (!row || row.values.stage!=='Won') throw new Error('Only won leads can be converted');
    const clientId=crypto.randomUUID();
    const patch=Object.fromEntries(Object.entries(row.values).filter(([field])=>Object.hasOwn(modules.clients.fields,field)));
    await command({type:'upsert',section:'clients',recordId:clientId,baseVersion:0,patch});
    closeDialog(true);render();
    return bookingForm(clientId);
  }
  if (verb==='statement') {
    if (!canExport(first)) throw new Error('Export permission denied');
    const record=active(first).find(row=>row.id===second);
    if (!record) throw new Error('Record unavailable');
    const rows=workspace.bookings.filter(booking=>booking[first==='clients'?'client':'dealer']===second);
    if (first==='clients') {
      const entries=workspace.payments.filter(payment=>rows.some(booking=>payment.booking===booking.id));
      return pdf('Client statement',[[record.values.name],['Property','Sale amount','Paid','Balance'],
        ...rows.map(booking=>[info('inventory',booking.item),amount(booking.net),amount(booking.paid),
          amount(bookingBalance(booking))]),['Payment date','Amount'],
        ...entries.map(payment=>[payment.date,amount(payment.amount)])]);
    }
    return pdf('Dealer statement',[[record.values.name],['Earned','Paid','Balance','Status'],
      ...workspace.commissions.filter(row=>row.payeeId===second).map(row=>
        [amount(row.amount),amount(row.paid),amount(row.status==='Cancelled'?0:row.amount-row.paid),row.status])]);
  }
  if (verb==='import') return importForm(first);
  if (verb==='plotMap') {
    const projects=Map.groupBy(active('inventory'),row=>row.values.project||'Unassigned project');
    return showDialog('Project plot map',[...projects].map(([project,rows])=>'<h3>'+html(project)+'</h3>'+
      '<div class="plot-map">'+rows.map(row=>'<button class="secondary" data-go="details:inventory:'+row.id+'">'+
        html(row.values.name)+' '+tag(row.values.status)+'</button>').join('')+'</div>').join('')||
      '<p class="muted">Add inventory with a project name to create a map.</p>');
  }
  if (verb==='galleryPhoto') return formPanel('Add inventory photo','Photos are compressed on this device and saved for offline viewing.',
    input('name','Photo title','','text','required')+input('attachment','Photo','','file','accept="image/jpeg,image/png,image/webp" required'),
    async data=>{
      const patch={name:data.name,item:first,attachment:await readFile(data.attachment,true)};
      await command({type:'upsert',section:'documents',recordId:crypto.randomUUID(),baseVersion:0,patch});
      toast('Gallery photo saved');
    });
  if (verb==='templatePdf') return templateDialog(first);
  if (verb==='inventoryQr') {
    const row=active('inventory').find(item=>item.id===first);
    if (!row) throw new Error('Item unavailable');
    const {qrImage}=await import('./pdf.mjs');
    const image=await qrImage('CRM:inventory:'+row.id);
    return showDialog(row.values.name+' QR','<img class="qr-image" src="'+html(image)+'" alt="Inventory QR">'+
      '<div class="dialog-actions"><a class="secondary" href="'+html(image)+'" download="inventory-qr.png">Download QR</a></div>');
  }
  if (verb==='scan') return scanDialog();
  if (verb==='lateFee') {
    if(!confirm('Post configured fees to eligible overdue installments?')) return;
    await command({type:'lateFee',booking:first});closeDialog(true);render();return toast('Late fees posted');
  }
  if (verb==='decision') {
    if(!confirm(first==='approve'?'Approve and post this booking?':'Reject this booking request?')) return;
    await command({type:'decide',approval:second,approve:first==='approve'});
    render();return toast('Approval updated');
  }
  if (verb==='transferBooking') return formPanel('Transfer booking','Select the client who will take over this booking.',
    select('client','New client',choices('clients'),'','Choose client'),async data=>{
      await command({type:'transfer',booking:first,client:data.client});toast('Booking transferred');
    });
  if (verb==='expense') return formPanel('Record expense','Save an expense and post its finance voucher.',
    input('name','Expense description','','text','required')+input('category','Category','','text','required')+
    input('amount','Gross amount','','text','required inputmode="decimal"')+input('tax','Tax withheld','0')+
    select('account','Credit account',[...options.cash,['ap','Payables']])+select('supplier','Supplier',choices('suppliers'),'','If payable')+
    input('date','Posting date',today(),'date','required')+input('attachment','Attachment','','file',
      'accept="image/jpeg,image/png,image/webp,application/pdf"'),async data=>{
      await command({...data,type:'expense',amount:cents(data.amount),tax:cents(data.tax),attachment:await readFile(data.attachment,false)});
      toast('Expense posted');
    });
  if (verb==='expenseFile') {
    const row=workspace.expenses.find(item=>item.id===first);
    const {file,ext}=safeAttachment(row?.attachment);return download('expense-attachment.'+ext,file);
  }
  if (verb==='stockMove') return formPanel('Record stock movement','Enter a positive quantity to add stock or a negative quantity to remove stock.',
    select('item','Inventory item',choices('inventory'),'','Choose item')+
    input('quantity','Quantity change','','number','required step="1"')+input('date','Date',today(),'date','required')+
    input('memo','Reference'),async data=>{await command({...data,type:'stock',quantity:Number(data.quantity)});toast('Stock updated');});
  if (verb==='purchase') return formPanel('New purchase order','Receiving this order will increase stock and create a supplier payable.',
    select('supplier','Supplier',choices('suppliers'),'','Choose supplier')+select('item','Item',choices('inventory'),'','Choose item')+
    input('quantity','Quantity','','number','required min="1"')+input('unitCost','Unit cost','','text','required inputmode="decimal"')+
    input('date','Order date',today(),'date','required'),async data=>{
      await command({...data,type:'purchase',quantity:Number(data.quantity),unitCost:cents(data.unitCost)});toast('Purchase order created');
    });
  if (verb==='receivePurchase'||verb==='payPurchase') return formPanel(verb==='receivePurchase'?'Receive order':'Pay supplier',
    'This action posts a finance voucher.',input('date','Posting date',today(),'date','required')+
    (verb==='payPurchase'?input('amount','Payment amount','','text','required')+select('cash','Payment account',options.cash):''),
    async data=>{await command({...data,type:verb,purchase:first,amount:cents(data.amount)});toast('Purchase order updated');});
  if (verb==='payroll') return formPanel('Staff payment','Post a salary, commission, advance or recovery.',
    select('employee','Staff member',choices('staff'),payrollEmployee,'Choose staff member')+select('kind','Type',['Salary','Advance','Recovery','Commission'])+
    input('amount','Amount','','text','required inputmode="decimal"')+select('cash','Cash or bank account',options.cash)+
    input('date','Posting date',today(),'date','required'),async data=>{
      await command({...data,type:'payroll',amount:cents(data.amount)});toast('Staff payment posted');
    });
  if (verb==='saveReport') return formPanel('Save report view','Preserve your selected financial report dates.',
    input('name','Report name','','text','required')+input('from','From date',reportFrom,'date')+
    input('to','Through date',reportTo,'date'),async data=>{await command({...data,type:'saveReport'});toast('Report view saved');});
  if (verb==='openReport') {
    const row=(workspace.reportViews?.[actor.id]??workspace.reportViews??[]).find(item=>item.id===first);
    if(!row) throw new Error('Report unavailable');
    reportFrom=row.from;reportTo=row.to;return navigation('finance');
  }
  if (verb==='newBooking') return bookingForm();
  if (verb==='bookingClient') {
    const form=one('form',modal);
    const draft=Object.fromEntries(new FormData(form));
    closeDialog(true);
    return recordForm('clients',undefined,{},id=>{
      bookingForm(id);
      for (const [field,value] of Object.entries(draft)) {
        if (field!=='client') one('form',modal).elements.namedItem(field).value=value;
      }
      dialogDirty=Object.entries(draft).some(([field,value])=>Boolean(value)&&['item','price','client'].includes(field));
    });
  }
  if (verb==='followupFor') {
    const lead=active('leads').find(row=>row.id===first);
    if (!lead||!available('leads')) throw new Error('Lead unavailable');
    return recordForm('followups',undefined,{lead:lead.id,due:today(),status:'Open'});
  }
  if (verb==='newReceipt'||verb==='receiptFor') return receiptForm(first);
  if (verb==='bookingDetail') return bookingDetails(first);
  if (verb==='cancelBooking') return formPanel('Cancel booking','Cancellation releases the item and posts the refund and unpaid commission reversal.',
    input('deduction','Retained deduction','0')+select('cash','Refund account',options.cash)+input('date','Posting date',today(),'date','required'),
    async data=>{await command({...data,type:'cancel',booking:first,deduction:cents(data.deduction)});toast('Booking cancelled');});
  if (verb==='commission') {
    const id=raw.split(':').slice(2).join(':');
    return formPanel(first==='approve'?'Approve commission':'Pay commission','This action posts a finance voucher.',
      input('date','Posting date',today(),'date','required')+(first==='pay'?input('amount','Payout amount','','text','required')+
      select('cash','Pay from',options.cash):''),async data=>{
      await command({...data,commission:id,type:first==='approve'?'approveCommission':'payout',amount:cents(data.amount)});
      toast('Commission updated');
    });
  }
  if (verb==='voucher') return voucherForm();
  if (verb==='voucherDetail') return voucherDetails(first);
  if (verb==='reverse') {
    const row=workspace.vouchers.find(voucher=>voucher.id===first);
    if (!row) throw new Error('Voucher unavailable');
    return formPanel('Reverse voucher','The original stays in the ledger.',input('date','Reversal date',today(),'date','required')+
      input('memo','Reason','','text','required'),async data=>{
      await command({...data,type:'voucher',kind:'Journal',reversalOf:first,
        lines:row.payload.lines.map(line=>({accountId:line.accountId,debit:line.credit,credit:line.debit}))});
      toast('Reversal posted');
    });
  }
  if (verb==='closePeriod') return formPanel('Close accounting period','Further postings are blocked for the selected month or year.',
    input('period','YYYY-MM or YYYY',today().slice(0,7),'text','required'),async data=>{
      await command({type:'close',period:data.period});
      toast('Period closed');
    });
  if (verb==='account') return formPanel('New account','Add an account to the chart of accounts.',
    input('name','Account name','','text','required')+select('kind','Account type',['Asset','Liability','Income','Expense','Equity']),
    async data=>{await command({...data,type:'account'});toast('Account added');});
  if (verb==='ledger') return ledgerDetail(first);
  if (verb==='staffLogin') return staffLogin(first);
  if (verb==='staffPayments') {
    if(!available('payroll')) throw new Error('Staff reports are unavailable.');
    payrollEmployee=first;
    return navigation('payroll');
  }
  if (verb==='member') return memberForm(first?decodeURIComponent(first):'',second,third);
  if (verb==='membersList') return membersDialog();
  if (verb==='billingPayment') return formPanel('Submit manual payment','Enter the payment reference and attach proof.',
    select('plan','Requested plan',['Basic','Pro','Enterprise'])+select('method','Payment method',['JazzCash','Easypaisa','Bank transfer'])+
    input('reference','Payment reference','','text','required')+input('proof','Screenshot or PDF','','file',
      'accept="application/pdf,image/png,image/jpeg,image/webp" required'),async data=>{
      await command({...data,type:'billingRequest',proof:await readFile(data.proof,data.proof?.type?.startsWith('image/'))});
      toast('Payment submitted for review');
    });
  if (verb==='loadPlatform') {
    superRows=await api('superList');
    render();
    return;
  }
  if (verb==='platformTenant') {
    const row=superRows?.find(item=>item.id===first);
    if (!row) throw new Error('Tenant unavailable');
    return formPanel(row.name,'Current plan: '+row.subscription.plan+
      (row.subscription.request?' · Payment reference: '+row.subscription.request.reference:''), 
      select('plan','Activate plan',['Basic','Pro','Enterprise'],row.subscription.request?.plan??'Pro')+
      input('days','Days','30','number','required min="1" max="3660"')+
      (row.subscription.request?.proof?'<div>'+button('View payment proof','proof:'+row.id)+'</div>':'')+
      (row.tickets?.length?'<div class="wide"><h3>Support tickets</h3>'+row.tickets.map(ticket=>
        '<p><b>'+html(ticket.name)+'</b><br>'+html(ticket.notes)+'</p>').join('')+'</div>':''),async data=>{
      await api('activate',{companyId:first,plan:data.plan,days:Number(data.days)});
      superRows=await api('superList');
      toast('Subscription activated');
    });
  }
  if (verb==='proof') {
    const proof=superRows?.find(item=>item.id===first)?.subscription.request?.proof;
    const {file,ext}=safeAttachment(proof);
    return download('payment-proof.'+ext,file);
  }
  if (verb==='devices') {
    const rows=await api('devices');
    return showDialog('Signed-in devices',sections(rows,['Signed in','Expires',''],row=>tr(html(displayDate(row.createdAt)),
      html(displayDate(row.until)),actionLink('Revoke session','revoke:'+row.id))));
  }
  if (verb==='revoke') {
    await api('revoke',{sessionId:first});
    toast('Remote session revoked');
    return action('devices');
  }
  if (verb==='backup') {
    await api('backup',{companyId:workspace.companyId});
    return toast('Drive backup created');
  }
  if (verb==='backups') {
    const rows=await api('backups',{companyId:workspace.companyId});
    return showDialog('Drive backups',sections(rows,['Backup','Created',''],row=>tr(html(row.name),html(displayDate(row.createdTime)),
      actionLink('Restore','restoreBackup:'+row.id))));
  }
  if (verb==='restoreBackup') {
    if (saved.queue.length) throw new Error('Sync queued changes before a backup restore');
    if (!confirm('Restore this backup? A copy of the current workspace will be kept.')) return;
    await api('restoreBackup',{companyId:workspace.companyId,backupId:first});
    closeDialog(true);
    await sync(true);
    return toast('Backup restored');
  }
  if (verb==='testEmail') {
    await api('testEmail',{companyId:workspace.companyId});
    return toast('Test email sent');
  }
  if (verb==='storage') {
    const estimate=await navigator.storage.estimate();
    const used=Math.ceil((estimate.usage||0)/1024/1024),capacity=Math.floor((estimate.quota||0)/1024/1024);
    const persistent=await navigator.storage.persist?.();
    return showDialog('This device’s storage',list([['Used',used+' MB'],['Browser allocation',capacity+' MB'],
      ['Persistent storage',persistent?'Granted':'Browser managed'],['Space check',capacity&&used/capacity>.8?'Space is low':'Available']]));
  }
  if (verb==='setPassword') return formPanel('Set sign-in password','Verify by email or Google before changing your sign-in password.',
    input('password','New password','','password','required minlength="12" autocomplete="new-password"'),async data=>{
      await api('setPassword',{password:data.password});
      toast('Sign-in password saved');
    });
  if (verb==='pinChange') return formPanel('Change device PIN','Use at least six digits on this device.',
    input('pin','New device PIN','','password','required inputmode="numeric" pattern="[0-9]{6,12}"'),async data=>{
      if (writing) throw new Error('A save is already in progress');
      writing=true;
      try {
        const nextSalt=crypto.getRandomValues(new Uint8Array(16));
        const nextKey=await makeKey(data.pin,nextSalt);
        generation=await seal(nextKey,nextSalt,saved,generation,null);
        key=nextKey;
        salt=nextSalt;
        deviceUnlockEnabled=false;
      } finally {writing=false;}
      toast('Device PIN changed');
    });
  if (verb==='exportTheme') return download('workspace-theme.json',new Blob([JSON.stringify(currentTheme(),null,2)],{type:'application/json'}));
  if (verb==='resetTheme') {
    themePreview=null;
    await command({type:'theme',theme:{}});
    return render();
  }
  if (verb==='search') return searchDialog();
  if (verb==='calendar') return calendarDialog();
  if (verb==='notifications') return showDialog('Notifications',
    ((actor.role==='Owner'||canOpenStaffChat())?button('Phone notifications','phoneNotifications',true):'')+alertsTable(upcoming(true)));
  if (verb==='phoneNotifications') return phoneNotifications();
  if (verb==='phoneDisplayTest') {
    if (!('Notification' in window)) throw new Error('This browser cannot display notifications.');
    const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
    if(permission!=='granted') throw new Error('Allow Asaas notifications in your phone settings.');
    const registration=await navigator.serviceWorker.getRegistration();
    if (!registration?.active) throw new Error('Reopen Asaas online before testing notifications.');
    await registration.showNotification('Asaas · Phone display test',{
      body:'Your phone can display Asaas notifications. Remote alerts need the push sender.',
      icon:'./icon-192.png',tag:'asaas-display-test',data:{kind:'test'}
    });
    return toast('Phone display test shown');
  }
  if (verb==='phonePushTest'||verb==='phonePushRemove') {
    await api(verb,{companyId:workspace.companyId,deviceId:saved.deviceId});
    if (verb==='phonePushRemove') {
      const registration=await navigator.serviceWorker.getRegistration();
      const subscription=await registration?.pushManager.getSubscription();
      if(subscription) await subscription.unsubscribe();
      closeDialog(true);
    }
    return toast(verb==='phonePushTest'?'Test notification sent':'Phone notifications disabled');
  }
  if (verb==='dialogClose') return closeDialog();
  if (verb==='back') {
    if (historyReady && history.state?.section!=='dashboard' && history.length>1) history.back();
    else navigation('dashboard',true);
    return;
  }
  if (verb==='sync') {
    await sync(true);
    return statusView();
  }
  if (verb==='togglePipeline') {pipeline=!pipeline;return render();}
  if (verb==='more') {limit+=50;return render({preserve:true});}
  if (verb==='lock') return scheduleLock();
  if (verb==='clearDashboardDates') {dashboardFrom='';dashboardTo='';return render({preserve:true});}
  if (verb==='leadConnection') {
    if(!available('connections')) throw new Error('Connection permission denied');
    const result=await api('leadConnection',{companyId:workspace.companyId,source:first,change:second});
    const payload=JSON.stringify({action:'receiveLead',companyId:workspace.companyId,intakeKey:result.intakeKey||'YOUR_KEY',
      eventId:'unique-provider-event-id',source:first,name:'Customer name',phone:'',email:''},null,2);
    return showDialog(first+' connection','<p>'+ (result.enabled?'Connection enabled.':'Connection disabled.')+
      '</p><p>Send a JSON POST to the Apps Script URL. Keep the connection key private. Creating a fresh key disables the previous key.</p>'+
      '<label>Apps Script URL<input readonly value="'+html(API_URL)+'"></label><label>JSON body<textarea readonly>'+html(payload)+'</textarea></label>'+
      '<div class="dialog-actions">'+button('Create / rotate key','leadConnection:'+first+':rotate',true)+
      (result.enabled?button('Disable key','leadConnection:'+first+':disable'):'')+'</div>');
  }
  if (verb==='clientTab') {
    const row=active('clients').find(entry=>entry.id===first);
    if (!row || !available('clients')) throw new Error('Client unavailable');
    return clientProfile(row,second);
  }
  if (verb==='dashboardList') {
    if (!available(first)) throw new Error('Record permission denied');
    const stats=totals();
    if (first==='booking') {
      const rows=second==='current'?workspace.bookings.filter(entry=>bookingBalance(entry)>0):stats.bookings;
      return showDialog(second==='current'?'Current outstanding':'Bookings in this date range',
        sections(rows,['Client','Property','Date','Balance'],entry=>tr(actionLink(clientLabel(entry.client),'bookingDetail:'+entry.id),html(info('inventory',entry.item)),html(entry.date),html(amount(bookingBalance(entry))))));
    }
    if (first==='payments') return showDialog('Receipts in this date range',sections(stats.receipts,['Client','Date','Amount'],entry=>{
      const booking=workspace.bookings.find(item=>item.id===entry.booking);
      return tr(actionLink(clientLabel(booking?.client),'bookingDetail:'+entry.booking),html(entry.date),html(amount(entry.amount)));
    }));
    if (first==='leads') return showDialog('Leads in this date range',peopleCards('leads',stats.leads));
    if (first==='inventory') return showDialog('Current available properties',inventoryCards(active('inventory').filter(entry=>entry.values.status==='Available')));
  }
  if (verb==='followupDone') {
    const row=active('followups').find(item=>item.id===first);
    if (!row || !permitted(actor,'followups','edit')) throw new Error('Follow-up unavailable');
    await command({type:'upsert',section:'followups',recordId:row.id,baseVersion:row.version,patch:{status:'Done'}});
    closeDialog(true);
    render({preserve:true});
    return toast('Follow-up completed');
  }
  if (verb==='followupFilter') {
    if (['All','Today','Upcoming','Overdue'].includes(first)) followupView=first;
    return render({preserve:true});
  }
  if (verb==='catalog'&&['leads','clients'].includes(first)) {
    if (catalogViews.has(first)) catalogViews.delete(first); else catalogViews.add(first);
    return render({preserve:true});
  }
  if (verb==='allSections') {
    const sections=Object.entries(groups).map(([group,[label,pages]])=>{
      const items=(group==='dashboard'?['dashboard']:pages).filter(available);
      return items.length?'<details class="menu-section"'+
        (matchMedia('(max-width:760px)').matches?' name="navigation-group"':' open')+'><summary>'+svg(group)+'<span>'+html(label)+'</span></summary>'+
        '<div class="menu-links">'+items.map(id=>button(id==='dashboard'?'Overview':title(id),id)).join('')+'</div></details>':'';
    }).join('');
    const opened=showDialog('All sections','<div class="all-sections">'+sections+
      (available('platform')?button('Platform admin','platform'):'')+button('Lock workspace','lock')+button('Sign out','logout')+'</div>');
    if (opened) modal.classList.add('nav-sheet');
    return;
  }
  if (verb==='menu') return one('.shell')?.classList.toggle('drawer-open');
  if (verb==='update') return updateWorker?.postMessage('activate-version');
  if (verb==='install') return requestInstall();
  if (verb==='logout') {
    if (writing) throw new Error('A save is already in progress');
    if (!navigator.onLine) throw new Error('Go online to sign out. You can lock this device while offline.');
    if (saved.queue.length || saved.staffChatOutbox?.length) throw new Error('Send or sync queued changes before signing out');
    if (!confirm('Sign out and remove the local copy of this workspace from this device?')) return;
    versionCounter++;
    writing=true;
    try {
      await api('logout',{companyId:workspace.companyId,deviceId:saved.deviceId});
      await clearVault(generation);
      authEmail='';passwordMode=false;resetPasswordMode=false;staffCodeMode=false;emailRequested=false;
    } finally { writing=false; }
    return scheduleLock();
  }
  if (verb==='reconnect') {
    resumeRequested=true;
    return authView('signin');
  }
  if (verb==='platform'&&session?.superAdmin) {
    navigation(verb);
    if (!superRows) await action('loadPlatform');
    return;
  }
  if (Object.hasOwn(labels,verb)||Object.hasOwn(modules,verb)||verb==='dashboard') return navigation(verb);
}

function authView(mode,message='') {
  asaasChatSigninPage?.dispose();
  asaasChatSigninPage = undefined;
  if (asaasChatPage) {
    asaasChatPage.dispose();
    asaasChatPage = undefined;
  }
  staffChat.reset();
  themeApply({});
  const inputs={
    resetPassword:input('password','New password','','password','required minlength="12" autocomplete="new-password"'),
    unlock:input('pin','Device PIN','','password','required inputmode="numeric" autocomplete="current-password"'),
    setup:input('pin','Create a device PIN','','password','required pattern="[0-9]{6,12}" inputmode="numeric" autocomplete="new-password"')+
      input('confirm','Confirm PIN','','password','required inputmode="numeric" autocomplete="new-password"'),
    signin:input('email','Email address',authEmail,'email','required autocomplete="email"')+
      (staffCodeMode?input('staffCode','Staff sign-in code','','password','required maxlength="12" pattern="([0-9]{6}|[A-Fa-f0-9]{12})" autocomplete="one-time-code"'):passwordMode?input('password','Password','','password','required minlength="12" autocomplete="current-password"'):emailRequested?input('code','Email code','','text','required pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code"'):''),
    choose:select('company','Company',workspaceChoices.map(row=>[row.id,row.name+' · '+row.role]),'','Create a new workspace')+
      input('name','New company name','','text','maxlength="100"'),
  };
  const primary={resetPassword:'Save new password',unlock:'Unlock workspace',setup:'Save PIN and open workspace',
    signin:(passwordMode||staffCodeMode)?'Sign in':emailRequested?'Verify code':'Email a sign-in code',choose:'Continue'};
  const titles={resetPassword:'Reset your password',unlock:'Welcome back',setup:'Secure this device',signin:'Sign in to your workspace',choose:'Open a workspace'};
  const details={resetPassword:'Email verified. Choose a new password of at least 12 characters.',unlock:'Use your device PIN to open your workspace, even offline.',
    setup:'Your PIN protects the local copy of your workspace on this device.',
    signin:staffCodeMode?'Enter the six-digit code given to you by your workspace owner.':(resetPasswordMode?'Request a code to reset your password. ':'')+'Use an email code'+(GOOGLE_CLIENT_ID?' or sign in with Google.':'.'),
    choose:'Select an existing company or enter a name to create one.'};
  const biometric=mode==='unlock'&&deviceUnlockEnabled&&canUseDeviceUnlock();
  const unlockDetails=mode==='unlock'&&!biometric?
    'Use your CRM PIN. To enable fingerprint on this phone, open your profile after unlocking.':
    details[mode];
  app.innerHTML='<main id="main" class="auth"><section class="auth-card"><div class="auth-brand"><div class="auth-lights" aria-hidden="true"></div>'+
    '<img alt="" src="'+appIcon+'"><div><b>'+appName+'</b></div><div class="auth-wave" aria-hidden="true"></div></div>'+
    '<div class="auth-content">'+(mode==='signin'&&!resumeRequested?'<section id="asaas-chat-signin" aria-label="Asaas Chat"></section>':'')+'<h1>'+titles[mode]+'</h1><p>'+unlockDetails+'</p>'+
    '<form id="auth-form" data-mode="'+mode+'">'+
    (biometric?'<button class="secondary biometric-entry" type="button" data-go="deviceUnlock">'+svg('fingerprint')+
      ' Use fingerprint / device unlock</button><div class="auth-divider"><span>or use your CRM PIN</span></div>':'')+inputs[mode]+
    (mode==='unlock'?'<div class="pin-keypad" aria-label="PIN keypad">'+
      ['1','2','3','4','5','6','7','8','9','0','Delete'].map(digit=>
        '<button type="button" data-go="pinKey:'+digit+'"'+(digit==='Delete'?' aria-label="Delete last digit"':'')+'>'+digit+'</button>'
      ).join('')+'</div>':'')+
    '<p class="form-error" id="auth-error" role="alert" '+(message?'':'hidden')+'>'+html(message)+'</p>'+
    '<button class="primary" type="submit">'+primary[mode]+'</button>'+
    (mode==='signin'&&!resumeRequested&&!resetPasswordMode?'<button class="text-button" type="button" id="staff-code-mode">'+
      (staffCodeMode?'Use an email code':'Use staff code')+'</button>':'')+
    (mode==='signin'&&!emailRequested&&!staffCodeMode?'<button class="text-button" type="button" id="password-mode">'+
      (passwordMode?'Use an email code':'Sign in with a password')+'</button>':'')+
    (mode==='signin'&&emailRequested?'<button class="text-button" type="button" id="change-email">Use a different email</button>':'')+
    (mode==='signin'&&resumeRequested?'<button class="text-button" type="button" id="cancel-reconnect">Return to workspace</button>':'')+
    (mode==='signin'&&!emailRequested&&!staffCodeMode?'<button class="text-button" type="button" id="forgot-password">Forgot password?</button>':'')+
    '</form><div id="google-button"></div>'+
    ((mode==='unlock')?'<button class="secondary" type="button" data-go="asaasChatSignin">Asaas Chat · Create account or sign in</button>':'')+
    (mode==='signin'&&!API_URL?'<p class="muted">Deployment setup is required before the first sign-in.</p>':'')+
    '</div></section></main>';
  const chatSignin = one('#asaas-chat-signin');
  if (chatSignin) {
    asaasChatSigninPage = mountAsaasChat(requestAsaasChat);
    chatSignin.append(asaasChatSigninPage.element);
  }
  if (mode==='signin'&&GOOGLE_CLIENT_ID&&navigator.onLine) {
    const init=()=>{
      if (!window.google?.accounts?.id||!one('#google-button')) return;
      google.accounts.id.initialize({client_id:GOOGLE_CLIENT_ID,callback:async response=>{
        try {await signedIn(await api('google',{credential:response.credential},undefined));}
        catch (error) {authError(errorText(error));}
      }});
      google.accounts.id.renderButton(one('#google-button'),{theme:'outline',size:'large'});
    };
    const existing=one('script[data-gis]');
    if (existing) init();
    else {
      const script=document.createElement('script');
      script.dataset.gis='true';script.src='https://accounts.google.com/gsi/client';script.async=true;
      script.addEventListener('load',init);document.head.append(script);
    }
  }
}
function authError(message) {
  const target=one('#auth-error');
  if (target) {target.textContent=message;target.hidden=false;}
}
async function signedIn(result) {
  if (resumeRequested) {
    if (result.email!==actor.email) throw new Error('Sign in with the workspace account already on this device');
    session=result;
    await commit({...saved,session:result});
    resumeRequested=false;
    onlineError='';
    render();
    await sync(true);
    return;
  }
  session=result;
  workspaceChoices=result.workspaces;
  if (result.staffCode) return enroll(workspaceChoices[0].id);
  if (resetPasswordMode) return authView('resetPassword');
  authView('choose');
}
async function enroll(id) {
  const result=await api('sync',{companyId:id,revision:-1,commands:[]});
  if (!result.workspace) throw new Error('Workspace could not be loaded');
  firstResult=result;
  authView('setup');
}

async function initialize(promptForDevice=false) {
  try {
    const vault=await getVault();
    deviceUnlockEnabled=Boolean(vault?.biometric);
    resumeRequested=false;
    if (vault) {
      authView('unlock');
      if (promptForDevice && deviceUnlockEnabled) {
        const prompt = () => {
          const unlockButton=one('#auth-form [data-go=deviceUnlock]');
          if (unlockButton && document.visibilityState==='visible') void useDeviceUnlock(unlockButton,true);
        };
        if (document.visibilityState==='visible') prompt();
        else document.addEventListener('visibilitychange',prompt,{once:true});
      }
    } else {authEmail='';emailRequested=false;authView('signin');}
  } catch (error) {authView('unlock','Saved workspace could not be read. Reopen this page in the same browser profile.');}
}

function reopenVault(vault,output) {
  salt=vault.salt;
  generation=vault.generation;
  key=output.key;
  saved=output.data;
  deviceUnlockEnabled=Boolean(vault.biometric);
  pinTries=0;
  nextPin=0;
  enter();
}

async function useDeviceUnlock(button,automatic=false) {
  if (unlockInProgress) return;
  unlockInProgress=true;
  button.disabled=true;
  const card=button.closest('.auth-card');
  card?.classList.add('auth-verifying');
  const label=button.textContent;
  button.textContent='Waiting for device verification…';
  try {
    const vault=await getVault();
    const output=await unlockWithDevice(vault);
    if ((await getVault())?.generation!==vault.generation) throw new Error('The saved workspace changed. Try again.');
    reopenVault(vault,output);
  } catch (error) {
    if (automatic) {
      authError('Tap Use fingerprint / device unlock to retry, or enter your CRM PIN.');
    } else {
      authError(error.name==='NotAllowedError'?'Device verification was cancelled. Try again or use your CRM PIN.':errorText(error));
    }
  } finally {
    unlockInProgress=false;
    button.disabled=false;
    button.textContent=label;
    card?.classList.remove('auth-verifying');
  }
}

function enter() {
  actor=saved.actor;
  session=saved.session;
  openedAt=Date.now();
  activityAt=Date.now();
  project();
  if (saved.revoked) {
    route='health';
    onlineError='Workspace access denied';
  } else {
    route=location.hash.slice(1)||'dashboard';
    if (!available(route)) route=saved?.revoked?'health':'dashboard';
  }
  if (route!=='dashboard'&&!historyReady) {
    const launch=route;
    history.replaceState({section:'dashboard'},'',location.pathname);
    history.pushState({section:launch},'','#'+launch);
  }
  historyReady=true;
  route=route||'dashboard';
  history.replaceState({section:route},'',route==='dashboard'?location.pathname:'#'+route);
  render();
  if (navigator.onLine) void sync(true);
}

document.addEventListener('submit',async event=>{
  const form=event.target;
  if (!['auth-form','company-form','design-form','alert-form','report-filter','dashboard-filter'].includes(form.id)) return;
  event.preventDefault();
  const submit=one('button[type=submit],button.primary',form);
  if (submit?.disabled) return;
  if (submit) submit.disabled=true;
  const data=Object.fromEntries(new FormData(form));
  try {
    if (form.id==='dashboard-filter') {
      if(data.from&&data.to&&data.from>data.to) throw new Error('From date must be before or equal to To date');
      dashboardFrom=data.from;dashboardTo=data.to;render({preserve:true});return;
    }
    if (form.id==='report-filter') {
      if(data.from&&data.to&&data.from>data.to) throw new Error('Choose a valid date range');
      reportFrom=data.from;reportTo=data.to;render();return;
    }
    if (form.id==='design-form') {
      themePreview=null;
      await command({type:'theme',theme:data});
      render();
      return toast('Design saved');
    }
    if (form.id==='company-form') {
      const existing=workspace.settings.commissionRule;
      const rule={
        trigger:{type:data.commissionTrigger,...(data.commissionTrigger==='threshold'?{rate:cents(data.commissionThreshold)}:{})},
        dealer:data.commissionMode==='existing'?existing.dealer:data.commissionMode==='fixed'?
          {type:'fixed',amount:cents(data.commissionAmount)}:{type:'percentage',rate:cents(data.commissionRate)},
        levels:existing?.levels??[]
      };
      await command({type:'settings',name:data.name,currency:data.currency,discountThreshold:Number(data.discountThreshold),commissionRule:rule,lateFee:{amount:cents(data.lateFee),days:Number(data.lateDays)},logoVisible:data.logoVisible!=='no',...(data.logo?.size?{logo:await readFile(data.logo,true)}:data.removeLogo==='yes'?{logo:''}:{})});
      render();return toast('Company settings saved');
    }
    if (form.id==='alert-form') {
      await command({type:'settings',name:workspace.name,currency:workspace.currency,discountThreshold:workspace.settings.discountThreshold,
        alerts:{enabled:data.enabled==='yes',body:data.body,newLead:data.newLead==='yes',newFollowup:data.newFollowup==='yes',ownerFollowupDue:data.ownerFollowupDue==='yes'}});
      render();return toast('Alert settings saved');
    }
    if (form.dataset.mode==='signin') {
      authEmail=data.email.trim().toLowerCase();
      if (staffCodeMode) await signedIn(await api('staffCodeSignIn',{email:authEmail,code:data.staffCode},undefined));
      else if (passwordMode) await signedIn(await api('password',{email:authEmail,password:data.password},undefined));
      else if (emailRequested) await signedIn(await api('verifyEmail',{email:authEmail,code:data.code},undefined));
      else {
        await api('startEmail',{email:authEmail},undefined);
        emailRequested=true;authView('signin');
      }
    } else if (form.dataset.mode==='resetPassword') {
      await api('setPassword',{password:data.password});
      resetPasswordMode=false;
      authView('choose');
    } else if (form.dataset.mode==='choose') {
      const id=data.company|| (await api('createWorkspace',{name:data.name})).id;
      await enroll(id);
    } else if (form.dataset.mode==='setup') {
      if (data.pin!==data.confirm) throw new Error('The PINs do not match');
      if (/^([0-9])\1+$/.test(data.pin)||['123456','654321','12345678'].includes(data.pin)) throw new Error('Choose a less predictable PIN');
      const local={base:firstResult.workspace,actor:firstResult.actor,access:firstResult.access,session,deviceId:crypto.randomUUID(),
        queue:[],failures:[],leaseUntil:firstResult.serverAt+7*86400000};
      salt=crypto.getRandomValues(new Uint8Array(16));
      key=await makeKey(data.pin,salt);
      generation=undefined;
      await commit(local);
      firstResult=null;
      try {await navigator.storage.persist?.();} catch {}
      enter();
    } else if (form.dataset.mode==='unlock') {
      if (unlockInProgress) return;
      if (Date.now()<nextPin) throw new Error('Wait before trying that PIN again');
      unlockInProgress=true;
      try {
        const vault=await getVault();
        if (!vault) throw new Error('No saved workspace on this browser');
        const output=await unlock(data.pin,vault);
        reopenVault(vault,output);
      } catch (error) {
        pinTries++;
        if (pinTries>=3) nextPin=Date.now()+Math.min(30000,1000*2**(pinTries-3));
        throw error;
      } finally {unlockInProgress=false;}
    }
  } catch (error) {
    if (form.id==='auth-form') authError(errorText(error)); else toast(errorText(error));
  } finally {if (submit) submit.disabled=false;}
});

document.addEventListener('click',event=>{
  const target=event.target.closest('[data-go],#change-email,#cancel-reconnect,#password-mode,#forgot-password,#staff-code-mode');
  if (!target) return;
  if (target.id==='staff-code-mode') {
    authEmail=one('[name=email]')?.value ?? authEmail;
    staffCodeMode=!staffCodeMode;
    resetPasswordMode=passwordMode=emailRequested=false;
    authView('signin');return;
  }
  if (target.id==='forgot-password') {
    authEmail=one('[name=email]')?.value ?? authEmail;
    resetPasswordMode=true;passwordMode=false;emailRequested=false;
    authView('signin');return;
  }
  if (target.id==='password-mode') {
    authEmail=one('[name=email]')?.value ?? authEmail;
    resetPasswordMode=false;passwordMode=!passwordMode;authView('signin');return;
  }
  if (target.id==='change-email') {
    emailRequested=false;authView('signin');return;
  }
  if (target.id==='cancel-reconnect') {
    resumeRequested=false;session=saved.session;render();return;
  }
  if (target.closest('form')&&target.tagName==='BUTTON') event.preventDefault();
  if (target.dataset.go==='install') {
    void requestInstall().catch(error=>toast(errorText(error)));
    return;
  }
  if (target.dataset.go?.startsWith('pinKey:')) {
    const field=one('#auth-form[data-mode=unlock] [name=pin]');
    const digit=target.dataset.go.slice(7);
    if(field) {
      if(digit==='Delete') field.value=field.value.slice(0,-1);
      else if(/^\d$/.test(digit)&&field.value.length<12) field.value+=digit;
    }
    return;
  }
  if (target.dataset.go==='deviceUnlock') {void useDeviceUnlock(target);return;}
  if (target.dataset.go==='dialogClose') return closeDialog();
  if (target.dataset.go==='asaasChatSignin') {openWorldChat(requestAsaasChat);return;}
  if (!workspace || !key) return;
  void action(target.dataset.go).catch(error=>toast(errorText(error)));
});

let filterTimer;
document.addEventListener('input',event=>{
  if (event.target.id==='list-filter') {
    const cursor=event.target.selectionStart;
    filter=event.target.value;
    clearTimeout(filterTimer);
    filterTimer=setTimeout(()=>{
      if (!workspace) return;
      render({preserve:true});
      const current=one('#list-filter');
      current?.focus({preventScroll:true});current?.setSelectionRange(cursor,cursor);
    },100);
  }
  if (event.target.closest('#design-form')) {
    themePreview=Object.fromEntries(new FormData(one('#design-form')));
    themeApply(themePreview);
    const shell=one('.shell');
    for (const name of [...shell.classList]) if(name.startsWith('nav-')) shell.classList.remove(name);
    shell.classList.add('nav-'+String(themePreview.nav).toLowerCase().replaceAll(' ','-'));
  }
});
document.addEventListener('change',event=>{
  if (event.target.name==='payrollEmployee'||event.target.name==='payrollKind') {
    if(event.target.name==='payrollEmployee') payrollEmployee=event.target.value;
    else payrollKind=event.target.value;
    return render({preserve:true});
  }
  const target=event.target;
  const roleForm=target.closest('form');
  if(roleForm && ['role','disabled'].includes(target.name)) {
    const preview=one('.role-access-preview',roleForm);
    if(preview) preview.innerHTML=roleAccessPreview(roleForm.elements.role.value,roleForm.elements.disabled?.value==='yes');
  }
  if (target.id==='status-filter') {statusFilter=target.value;render({preserve:true});}
  if (target.id==='sort-filter') {sort=target.value;render({preserve:true});}
  if (target.id==='stage-change') void moveStage(target.dataset.id,target.value).catch(error=>toast(errorText(error)));
  if (target.id==='theme-import') void (async()=>{
    const file=target.files[0];
    if (!file||file.size>4000) throw new Error('Theme file is missing or too large');
    const theme=JSON.parse(await file.text());
    if (!theme||typeof theme!=='object'||Array.isArray(theme)) throw new Error('Invalid theme file');
    await command({type:'theme',theme});themePreview=null;render();
  })().catch(error=>toast(errorText(error)));
});
document.addEventListener('dragstart',event=>{
  const button=event.target.closest('[data-drag]');
  if (button) event.dataTransfer.setData('text/plain',button.dataset.drag);
});
document.addEventListener('dragover',event=>{if(event.target.closest('[data-stage]')) event.preventDefault();});
document.addEventListener('drop',event=>{
  const column=event.target.closest('[data-stage]');
  if (!column) return;
  event.preventDefault();
  void moveStage(event.dataTransfer.getData('text/plain'),column.dataset.stage).catch(error=>toast(errorText(error)));
});
modal.addEventListener('cancel',event=>{if (dialogDirty) {event.preventDefault();closeDialog();}});
window.addEventListener('popstate',()=>{
  if (!key) return;
  if (modal.open&&!closeDialog()) {history.pushState({section:route},'','#'+route);return;}
  const go=history.state?.section ?? 'dashboard';
  route=available(go)?go:'dashboard';
  const view=scrollPositions.get(route);
  filter=view?.filter??'';statusFilter=view?.statusFilter??'';sort=view?.sort??'recent';
  limit=view?.limit??50;pipeline=view?.pipeline??false;
  render();
  window.scrollTo(0,view?.y??0);
});
window.addEventListener('beforeunload',event=>{if(dialogDirty||writing){event.preventDefault();event.returnValue='';}});
window.addEventListener('online',()=>{statusView();void sync(true);});
window.addEventListener('offline',statusView);
async function requestInstall() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
    return toast('The app is already installed on this device.');
  }
  const prompt=installPrompt;
  if (prompt) {
    installPrompt=null;
    await prompt.prompt();
    return;
  }
  showDialog('Install '+appName,
    '<p>On your laptop, use the install icon in Chrome’s address bar or choose <strong>Install page as app</strong> from the menu.</p>'+
    '<p>On Android, open this page directly in Chrome and choose <strong>Add to Home screen</strong> or <strong>Install app</strong> from the ⋮ menu.</p>');
}

window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
for (const name of ['pointerdown','keydown','touchstart']) window.addEventListener(name,()=>{activityAt=Date.now();},{passive:true});
document.addEventListener('keydown',event=>{
  if ((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&workspace) {
    event.preventDefault();searchDialog();
  }
});
let syncTick=0;
setInterval(()=>{
  if (!key||!workspace) return;
  const now=Date.now();
  const clock = one('[data-dashboard-clock]');
  if (clock) {
    const {date,time,prefix,name} = dashboardClock(new Date(now));
    clock.textContent = time;
    one('[data-dashboard-date]').textContent = date;
    one('[data-dashboard-greeting]').textContent = prefix+', ';
    const nameButton = one('[data-dashboard-name]');
    const label = name||'Set your name';
    if (nameButton.textContent !== label) nameButton.textContent = label;
  }
  if (lockQueued||now-Math.max(activityAt,openedAt)>Math.max(1,Math.min(120,Number(currentTheme().lockMinutes)||15))*60000) {
    lockQueued=false;
    scheduleLock();return;
  }
  if (!resumeRequested && (saved.queue.length || (!document.hidden && ++syncTick%(route==='staffChat'||modal.open?12:8)===0))) void sync();
},1000);
if ('serviceWorker' in navigator) {
  const hadController=Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadController) location.reload();});
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(registration=>{
    if (registration.waiting) {updateWorker=registration.waiting;statusView();}
    void registration.update().catch(()=>{});
    registration.addEventListener('updatefound',()=>{
      const worker=registration.installing;
      worker?.addEventListener('statechange',()=>{
        if (worker.state==='installed'&&navigator.serviceWorker.controller) {updateWorker=worker;statusView();}
      });
    });
  }).catch(error=>console.warn('Offline shell registration failed',error));
}
void initialize(true);

function parseCsv(text) {
  const lines=[];
  let current=[],field='',quoted=false;
  for(let index=0;index<text.length;index++){
    const char=text[index];
    if (char==='"') {
      if(quoted&&text[index+1]==='"'){field+='"';index++;}
      else quoted=!quoted;
    } else if (!quoted&&(char===','||char==='\r'||char==='\n')) {
      current.push(field);field='';
      if(char!==','){
        if(char==='\r'&&text[index+1]==='\n') index++;
        lines.push(current);current=[];
      }
    } else field+=char;
  }
  if(quoted) throw new Error('CSV contains an unclosed quote');
  if(field||current.length) lines.push([...current,field]);
  return lines;
}

async function importForm(section) {
  if (!modules[section]?.fields || !permitted(actor,section,'add')) throw new Error('Import permission denied');
  formPanel('Import '+title(section),'Choose a CSV or Excel workbook with column names in the first row. Up to 200 rows per import.',
    input('file','Spreadsheet','','file','accept=".csv,.xlsx" required'),async data=>{
      if (!data.file||data.file.size>2500000) throw new Error('Spreadsheet must be smaller than 2.5 MB');
      let rows;
      if (data.file.name.toLowerCase().endsWith('.xlsx')) {
        const {readWorkbook}=await import('./spreadsheets-vendor.mjs');
        rows=await readWorkbook(data.file);
        if(rows.length>201||rows.some(row=>row.length>80)) throw new Error('Use a sheet with up to 200 rows and 80 columns');
      } else rows=parseCsv(await data.file.text());
      rows=rows.filter(row=>row.some(value=>String(value).trim()));
      if (rows.length<2||rows.length>201||rows[0].length>80) throw new Error('Include a header and 1–200 records');
      const [header,...records]=rows;
      dialogDirty=false;
      setTimeout(()=>importMapping(section,header,records),0);
    },{label:'Map columns'});
}

function importMapping(section,header,rows) {
  const mappings=header.map((name,index)=>[String(index),name||'Column '+(index+1)]);
  const fields=Object.entries(modules[section].fields).filter(([key])=> !['cover','attachment'].includes(key));
  formPanel('Map spreadsheet columns','Choose which column fills each field. Empty mappings are skipped.',
    fields.map(([key,label])=>{
      const match=header.findIndex(name=>[key,label].some(option=>option.toLowerCase()===name.trim().toLowerCase()));
      return select(key,label,mappings,match<0?'':String(match),'Do not import');
    }).join(''),async mapping=>{
      if (mapping.name==='') throw new Error('Map a column to Name');
      if (saved.revoked) throw new Error('Verify your workspace access first');
      if (writing || syncRunning) throw new Error('Wait for the current save or sync to finish');
      if (Date.now()>saved.leaseUntil) throw new Error('Verify your subscription before importing');
      writing=true;
      try {
        let projected=workspace;
        const queue=[];
        for(const [index,row] of rows.entries()){
          const patch=Object.fromEntries(Object.entries(mapping).filter(([,column])=>column!=='')
            .map(([key,column])=>[key,String(row[Number(column)]??'').trim()]));
          if (section==='inventory'&&!patch.status) patch.status='Available';
          if (section==='leads'&&!patch.stage) patch.stage='New';
          const cmd={type:'upsert',id:crypto.randomUUID(),recordId:crypto.randomUUID(),section,baseVersion:0,
            date:today(),at:Date.now(),deviceId:saved.deviceId,companyId:workspace.companyId,patch};
          try {
            for(const key of amountKeys) if(patch[key]) cents(patch[key]);
            projected=applyLocal(projected,cmd);
          } catch(error){throw new Error('Spreadsheet row '+(index+2)+': '+errorText(error));}
          queue.push(cmd);
        }
        await commit({...saved,queue:[...saved.queue,...queue]});
        workspace=projected;
      } finally {writing=false;}
      toast(rows.length+' records imported');
      void sync();
    },{label:'Import '+rows.length+' records'});
}

async function scanDialog() {
  if(!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable in this browser');
  showDialog('Scan a workspace QR','<video id="scan-video" playsinline muted autoplay></video>'+
    '<p class="muted">Hold the item or receipt QR inside the camera view.</p>');
  const {scanQr}=await import('./scan-vendor.mjs');
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
  const video=one('#scan-video',modal);
  if(!modal.open||!video){stream.getTracks().forEach(track=>track.stop());return;}
  camera=stream;
  video.srcObject=stream;
  await video.play();
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('2d',{willReadFrequently:true});
  let previous=0;
  const frame=time=>{
    if(camera!==stream)return;
    if(time-previous>160&&video.videoWidth){
      previous=time;
      canvas.width=Math.min(540,video.videoWidth);
      canvas.height=Math.round(video.videoHeight*canvas.width/video.videoWidth);
      context.drawImage(video,0,0,canvas.width,canvas.height);
      const image=context.getImageData(0,0,canvas.width,canvas.height);
      const code=scanQr(image.data,image.width,image.height)?.data;
      if(code?.startsWith('CRM:')){
        closeDialog(true);
        const [,kind,...parts]=code.split(':');
        const id=parts.join(':');
        if(kind==='inventory') void action('details:inventory:'+id).catch(error=>toast(errorText(error)));
        else if(kind==='receipt'){
          const row=workspace.payments.find(payment=>payment.id===id);
          if(row) showDialog('Verified workspace receipt',list([['Receipt ID',id],['Date',row.date],['Amount',amount(row.amount)]]));
          else toast('Receipt is unavailable in this workspace');
        }
        return;
      }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function activityPage(section) {
  if(section==='approvals') return heading('Approvals','Review booking discounts that exceed the company approval threshold.')+
    sections(workspace.approvals??[],['Requested','Client','Property','Discount','Status',''],
      row=>tr(html(displayDate(row.at)),html(info('clients',row.request.client)),html(info('inventory',row.request.item)),
        html(amount(row.request.discount)),tag(row.status),row.status==='Pending'&&permitted(actor,'approvals','approve')?
          actionLink('Approve','decision:approve:'+row.id)+' '+actionLink('Reject','decision:reject:'+row.id):''));

  if (section==='expenses') return heading('Expenses','Record operating expenses, supplier payables and withholding.',exportsBar(section)+
    (permitted(actor,section,'add')?button('+ Expense','expense',true):''))+
    sections(workspace.expenses??[],['Date','Expense','Category','Gross','Withheld','Account','File'],row=>tr(
      html(row.date),html(row.name),html(row.category),html(amount(row.amount)),html(amount(row.tax)),html(row.account),
      row.attachment?actionLink('Download','expenseFile:'+row.id):''));
  if (section==='stock') {
    const low=active('inventory').filter(item=>item.values.reorder && Number(item.values.quantity||0)<=Number(item.values.reorder));
    return heading('Stock movements','Review quantity changes and low-stock items.',exportsBar(section)+
      (permitted(actor,'inventory','edit')?button('+ Stock movement','stockMove',true):''))+
      (low.length?'<div class="notice">Low stock: '+low.map(item=>html(item.values.name)).join(', ')+'</div>':'')+
      sections(workspace.stock??[],['Date','Item','Change','Balance','Reference'],row=>tr(
        html(row.date),html(info('inventory',row.item)),html(row.quantity),html(row.balance),html(row.memo)));
  }
  if (section==='purchases') return heading('Purchase orders','Order from suppliers, receive stock and settle payables.',exportsBar(section)+
    (permitted(actor,section,'add')?button('+ Purchase order','purchase',true):''))+
    sections(workspace.purchases??[],['Order date','Supplier','Item','Quantity','Total','Paid','Status',''],row=>tr(
      html(row.date),html(info('suppliers',row.supplier)),html(info('inventory',row.item)),html(row.quantity),
      html(amount(row.amount)),html(amount(row.paid)),tag(row.status),permitted(actor,section,'add')?
        row.status==='Ordered'?actionLink('Receive','receivePurchase:'+row.id):row.status==='Received'?actionLink('Pay','payPurchase:'+row.id):'':''));
  if (section==='payroll') return payrollPage();
  const views=workspace.reportViews?.[actor.id]??workspace.reportViews??[];
  return heading('Saved reports','Open your saved financial report views.',button('Save a view','saveReport',true))+
    sections(views,['Name','From','Through',''],row=>tr(html(row.name),html(row.from||'All dates'),html(row.to||'All dates'),
      actionLink('Open report','openReport:'+row.id)));
}

let payrollEmployee='';
let payrollKind='';
function payrollRows() {
  return (workspace.payroll??[]).filter(row=>(!payrollEmployee||row.employee===payrollEmployee)&&(!payrollKind||row.kind===payrollKind));
}
function payrollPage() {
  const all=workspace.payroll??[];
  const report=new Map();
  for(const row of all) {
    if(payrollEmployee&&row.employee!==payrollEmployee) continue;
    if(!report.has(row.employee)) report.set(row.employee,{Advance:0,Recovery:0,Salary:0,Commission:0});
    const totals=report.get(row.employee);
    if(Object.hasOwn(totals,row.kind)) totals[row.kind]+=row.amount;
  }
  return heading('Staff payments','Salary, commission and advance balances by staff member.',exportsBar('payroll')+
    (permitted(actor,'payroll','add')?button('+ Staff payment','payroll',true):''))+
    '<div class="panel form-grid">'+select('payrollEmployee','Staff member',choices('staff'),payrollEmployee,'All staff')+
    select('payrollKind','Transaction type',['Salary','Commission','Advance','Recovery'],payrollKind,'All types')+'</div>'+
    '<section class="panel"><h2>Advance balances</h2>'+sections([...report],['Staff','Advances','Recovered','Outstanding','Salary paid','Commission paid'],
      ([id,row])=>tr(html(info('staff',id)),html(amount(row.Advance)),html(amount(row.Recovery)),html(amount(row.Advance-row.Recovery)),
        html(amount(row.Salary)),html(amount(row.Commission))))+'</section>'+
    '<section class="panel"><h2>Payment history</h2>'+sections(payrollRows().slice().sort((a,b)=>b.date.localeCompare(a.date)),
      ['Date','Staff member','Type','Amount','Account'],row=>tr(html(row.date),html(info('staff',row.employee)),
        tag(row.kind),html(amount(row.amount)),html(row.cash)))+'</section>';
}

function templateDialog(id) {
  if (!canExport('templates')) throw new Error('Export permission denied');
  const row=active('templates').find(item=>item.id===id);
  if(!row) throw new Error('Template unavailable');
  formPanel('Generate '+row.values.name,'Use {client_name}, {plot_no}, {amount} and {company} in the template.',
    select('client','Client',choices('clients'),'','No client')+
    select('item','Property',choices('inventory'),'','No item')+input('amount','Amount','','text','inputmode="decimal"')+
    '<label class="wide">Optional draw-on-screen signature<canvas id="signature" width="540" height="150"></canvas></label>',
    async data=>{
      const canvas=one('#signature',modal);
      const signature=canvas.dataset.signed==='yes'?canvas.toDataURL('image/png'):undefined;
      const values={client_name:info('clients',data.client),plot_no:info('inventory',data.item),
        amount:data.amount?amount(cents(data.amount)):'—',company:workspace.name};
      const body=(row.values.body??'').replace(/\{(client_name|plot_no|amount|company)\}/g,(_,key)=>values[key]);
      await pdf(row.values.name,body.split(/\r?\n/).map(line=>[line]),{signature});
    },{label:'Download PDF'});
  const canvas=one('#signature',modal);
  const context=canvas.getContext('2d');
  context.lineWidth=2;context.lineCap='round';context.strokeStyle='#21183e';
  const point=event=>{
    const bounds=canvas.getBoundingClientRect();
    return [(event.clientX-bounds.left)*canvas.width/bounds.width,(event.clientY-bounds.top)*canvas.height/bounds.height];
  };
  canvas.addEventListener('pointerdown',event=>{
    canvas.setPointerCapture(event.pointerId);
    context.beginPath();
    context.moveTo(...point(event));
  });
  canvas.addEventListener('pointermove',event=>{
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    context.lineTo(...point(event));context.stroke();
    canvas.dataset.signed='yes';dialogDirty=true;
  });
}

function installmentForecast() {
  const months=new Map();
  for(const booking of workspace.bookings) {
    if(booking.cancelledAt) continue;
    for(const row of scheduleBalances(booking)) {
      if(!row.balance) continue;
      const month=row.due.slice(0,7);
      months.set(month,(months.get(month)??0)+row.balance);
    }
  }
  return [...months].sort(([left],[right])=>left.localeCompare(right)).map(([month,total])=>({month,total}));
}

function budgetPerformance() {
  return active('budgets').map(row=>{
    const {due,account,name}=row.values;
    const period=String(due??'').slice(0,7);
    const planned=Math.round(Number(row.values.amount||0)*100);
    const actual=workspace.vouchers.filter(voucher=>voucher.payload.date.startsWith(period)).flatMap(voucher=>voucher.payload.lines)
      .filter(line=>line.accountId===account).reduce((sum,line)=>sum+line.debit-line.credit,0);
    return {name,period,planned,actual};
  });
}
