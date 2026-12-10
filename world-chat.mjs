export function mountAsaasChat(request) {
  const host = document.createElement('div');
  const root = host.attachShadow({mode:'open'});
  root.innerHTML = `<style>
*{box-sizing:border-box}:host{margin:0;background:#f0f3fa;color:#1a2034;font:16px system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:1rem}header,section{background:#fff;padding:1.1rem;border-radius:1rem;margin-bottom:1rem}
h1,h2,p{margin:.4rem 0 .8rem}h1{font-size:1.45rem}h2{font-size:1.12rem}
button,input{font:inherit;border:1px solid #d7dcec;border-radius:.6rem;padding:.65rem}
button{background:#2f4597;color:white;cursor:pointer}button:disabled{opacity:.55}input{background:white;min-width:0}
form,.row{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center}.row input{flex:1}.friend{display:flex;align-items:center;gap:.7rem;padding:.6rem 0;border-bottom:1px solid #eef0f6}.friend strong{flex:1}
.avatar{position:relative;flex:0 0 42px;height:42px;border-radius:50%;background:#dce4ff;display:grid;place-items:center;font-weight:700}.avatar img{width:100%;height:100%;border-radius:50%;object-fit:cover}.online::after{content:"";width:11px;height:11px;background:#16864b;border:2px solid white;border-radius:50%;position:absolute;right:-1px;bottom:0}
#messages{max-height:50vh;overflow:auto;display:grid;gap:.4rem}.msg{padding:.6rem .8rem;border-radius:.75rem;background:#eef0f6;width:fit-content;max-width:85%;overflow-wrap:anywhere;white-space:pre-wrap}.mine{justify-self:end;background:#dce4ff}
#error{color:#a22329;margin:.35rem 0}#error:empty{display:none}
.auth-card{background:#fff;border:1px solid #e1ddf9;border-radius:1.4rem;padding:1.25rem;box-shadow:0 10px 26px #30236818}
.auth-card h2{text-align:center;font-size:1.25rem}.auth-card form{display:grid;gap:.65rem}.auth-card form input{width:100%}
.auth-card button{background:#5141ad}.auth-card button:not(form button){background:white;color:#40308f;margin-top:.6rem;border-color:#b5aada}
.auth-welcome{border-radius:1.4rem;padding:1.5rem;background:radial-gradient(circle at 12% 12%,#7a67ca 0 9%,transparent 9.3%),radial-gradient(circle at 96% 92%,#392b89 0 16%,transparent 16.3%),#5141a5}
.welcome-panel{margin:0 auto;max-width:315px;text-align:center;padding:1.3rem;border-radius:1.35rem;background:#fff}
.welcome-panel button{display:block;width:100%;margin-top:.6rem;border-radius:2rem;background:#5141ad}
.welcome-panel .outline{background:white;color:#40308f;border-color:#b5aada}
.chat-illustration{display:grid;align-content:center;gap:.42rem;width:70px;height:100px;border:3px solid #40308f;border-radius:15px;margin:.1rem auto 1rem;padding:.48rem;background:#f0ecff;rotate:-8deg}
.chat-illustration span{height:12px;border-radius:7px;background:#a89be3}.chat-illustration span:nth-child(2){width:65%;margin-left:auto;background:#6653ba}.chat-illustration span:nth-child(3){width:75%}
@media(max-width:430px){main{padding:.55rem}.auth-welcome{padding:.8rem}.auth-card{padding:.85rem}}
</style><main><header><h1>Asaas Chat</h1><div id="identity"></div></header><p id="error" role="status"></p><div id="view"></div></main>
`;

const view=root.querySelector('#view'), status=root.querySelector('#error'), identity=root.querySelector('#identity');
let token='', selected='', timer, generation=0, disposed=false;
try {token=sessionStorage.getItem('asaas-world-chat-token') || '';} catch {}
function el(tag,text){const x=document.createElement(tag);if(text)x.textContent=text;return x;}
function button(text,run){const x=el('button',text);x.type='button';x.onclick=()=>act(x,run);return x;}
function input(label,type='text'){const x=el('input');x.type=type;x.placeholder=label;x.setAttribute('aria-label',label);x.required=true;return x;}
function box(title,...children){const x=el('section');x.append(el('h2',title),...children);view.replaceChildren(x);return x;}
function authBox(title,...children){const card=box(title,...children);card.className='auth-card';return card;}
function welcome(){
  clearInterval(timer);generation++;selected='';onboarding=undefined;identity.replaceChildren();
  status.textContent='';
  const background=el('section'),card=el('div'),art=el('span');
  background.className='auth-welcome';card.className='welcome-panel';
  art.className='chat-illustration';art.setAttribute('aria-hidden','true');
  art.append(el('span'),el('span'),el('span'));
  const signup=button('Sign up',showRegister);signup.className='outline';
  card.append(art,el('h2','Welcome to Asaas Chat'),button('Log in',login),signup);
  background.append(card);view.replaceChildren(background);
}
function rpc(action,data={}){return request(action,{...data,token});}
async function act(control,run){control.disabled=true;status.textContent='';try{await run();}catch(error){status.textContent=error.message;}finally{control.disabled=false;}}
function form(fields,label,run){const x=el('form'),submit=el('button',label);x.append(...fields,submit);x.onsubmit=event=>{event.preventDefault();void act(submit,run);};return x;}
function setToken(value){token=value;try{if(value)sessionStorage.setItem('asaas-world-chat-token',value);else sessionStorage.removeItem('asaas-world-chat-token');}catch{}}
let onboarding;
function passwordField(autocomplete){
  const field=input('Password','password');
  field.autocomplete=autocomplete;
  field.minLength=12;
  return field;
}
function codeForm(address,details){
  const pin=input('6-digit email code');
  pin.inputMode='numeric';
  pin.autocomplete='one-time-code';
  pin.maxLength=6;
  pin.pattern='[0-9]{6}';
  authBox('Verify your Gmail',el('p','Enter the code sent to '+address+'.'),form([pin],'Verify code',async()=>{
    const result=await rpc('verifyCode',{email:address,code:pin.value});
    if(disposed)return;
    setToken(result.token);
    onboarding=details;
    if(result.existing) return passwordSetup();
    await home();
  }),button('Back to login',login));
}
function passwordSetup(){
  const field=passwordField('new-password');
  authBox('Set your chat password',el('p','Use at least 12 characters.'),form([field],'Save password and log in',async()=>{
    await rpc('setChatPassword',{password:field.value});
    await home();
  }));
}
function login(){
  clearInterval(timer);generation++;selected='';onboarding=undefined;identity.replaceChildren();
  const email=input('Gmail address','email');email.autocomplete='username';
  const password=passwordField('current-password');
  authBox('Log in to Asaas Chat',form([email,password],'Log in',async()=>{
    const result=await rpc('signInPassword',{email:email.value,password:password.value});
    if(disposed)return;
    setToken(result.token);await home();
  }),button('Create account',showRegister),button('Forgot or need a password?',showRecovery),button('Back',welcome));
}
function showRegister(){
  const name=input('Full name');
  name.autocomplete='name';name.maxLength=50;
  const age=input('Age','number');age.min='1';age.max='120';age.step='1';
  const gmail=input('Gmail address','email');gmail.autocomplete='email';
  authBox('Create your Asaas Chat account',form([name,age,gmail],'Send verification code',async()=>{
    const address=gmail.value.trim();
    const details={name:name.value.trim(),age:Number(age.value)};
    await rpc('requestCode',{email:address});
    if(!disposed)codeForm(address,details);
  }),button('Back to login',login));
}
function showRecovery(){
  const email=input('Gmail address','email');email.autocomplete='email';
  authBox('Verify your Gmail to set a password',form([email],'Email me a code',async()=>{
    const address=email.value.trim();
    await rpc('requestCode',{email:address});
    if(!disposed)codeForm(address);
  }),button('Back to login',login));
}
function avatar(person){
  const badge=el('span',person.photo?'':(person.name[0] || '?').toUpperCase());
  badge.className='avatar'+(person.online?' online':'');
  badge.setAttribute('aria-label',person.online?'Online':'Offline');
  if(person.photo){const image=el('img');image.src=person.photo;image.alt='';badge.append(image);}
  return badge;
}
function personRow(person,...actions){
  const row=el('div');row.className='friend';
  row.append(avatar(person),el('strong',person.name+' · @'+person.username),...actions);return row;
}
async function home(){
  if(disposed)return;
  clearInterval(timer);selected='';const version=++generation;
  const state=await rpc('home');if(version!==generation)return;
  identity.replaceChildren(button('Sign out',async()=>{await rpc('logout');setToken('');welcome();}));
  if(state.needsSetup){
    const name=input('Full name'),age=input('Age','number'),username=input('Unique username'),password=passwordField('new-password');
    name.maxLength=50;age.min='1';age.max='120';age.step='1';username.maxLength=25;
    name.value=onboarding?.name || '';age.value=onboarding?.age || '';
    const fields=onboarding ? [username,password] : [name,age,username,password];
    authBox('Complete your account',el('p','Choose a unique username and a password with at least 12 characters.'),
      form(fields,'Complete account',async()=>{
        await rpc('setup',{name:name.value,age:Number(age.value),username:username.value,password:password.value});
        onboarding=undefined;
        await home();
      }));return;
  }
  const query=input('Search exact @username');const result=el('div');const friends=el('div');
  const controls=form([query],'Search',async()=>{
    const person=await rpc('search',{username:query.value});
    result.replaceChildren(personRow(person,button('Send friend request',async()=>{await rpc('requestFriend',{username:person.username});result.textContent='Request sent.';await updateFriends();})));
  });
  const photo=input('Profile photo','file');photo.required=false;photo.accept='image/png,image/jpeg,image/webp';
  photo.onchange=()=>act(photo,async()=>{
    const file=photo.files[0];if(!file)return;
    if(file.size>24000)throw Error('Choose a profile photo up to 24 KB.');
    const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read the photo.'));reader.readAsDataURL(file);});
    await rpc('profile',{photo:data});await home();
  });
  const profile=el('div');profile.className='row';profile.append(avatar(state.profile),el('strong','@'+state.profile.username),photo);
  const access=el('div');
  if(state.permission==='invited' && /^https:\/\//i.test(state.crm)){
    const link=el('a','Open Asaas CRM');link.href=state.crm;link.target='_blank';link.rel='noopener';access.append(link);
  }else if(state.permission==='requested')access.textContent='CRM access request pending.';
  else access.append(button('Request CRM / ERP access',async()=>{await rpc('askForCrm');await home();}));
  if(state.owner)for(const email of state.accessRequests){
    const row=el('p','CRM request · '+email+' ');
    row.append(button('Mark invited',async()=>{await rpc('markCrmGranted',{email});await home();}));access.append(row);
  }
  box('Friends',profile,controls,result,friends,access);
  function renderFriends(list){
    const items=list.filter(x=>x.state!=='declined');
    friends.replaceChildren(...items.map(person=>{
      if(person.state==='accepted')return personRow(person,button('Chat',()=>openThread(person)));
      if(person.state==='incoming')return personRow(person,
        button('Accept',async()=>{await rpc('acceptFriend',{username:person.username});await updateFriends();}),
        button('Decline',async()=>{await rpc('declineFriend',{username:person.username});await updateFriends();}));
      return personRow(person,el('span','Request pending'));
    }));
    if(!items.length)friends.textContent='Search for a username to add a friend.';
  }
  async function updateFriends(){const next=await rpc('home');if(version===generation)renderFriends(next.friends);}
  renderFriends(state.friends);
  timer=setInterval(()=>{if(!document.hidden)void updateFriends().catch(()=>{});},12000);
}
async function openThread(person){
  if(disposed)return;
  clearInterval(timer);const version=++generation;selected=person.username;
  const messages=el('div');messages.id='messages';messages.setAttribute('role','log');
  const body=input('Write a message');body.maxLength=2000;
  let pendingId='',pendingText='',reading=false,last='';
  async function refresh(){
    if(reading)return;
    reading=true;
    try{
      const items=await rpc('messages',{username:person.username});
      if(version!==generation)return;
      const signature=JSON.stringify(items);
      if(last===signature)return;
      last=signature;const near=messages.scrollHeight-messages.clientHeight-messages.scrollTop<60;
      messages.replaceChildren(...items.map(item=>{const row=el('div',item.text);row.className='msg'+(item.mine?' mine':'');return row;}));
      if(near)messages.scrollTop=messages.scrollHeight;
    }finally{reading=false;}
  }
  box(person.name,button('Back to friends',home),messages,form([body],'Send',async()=>{
    if(pendingText!==body.value||!pendingId){pendingText=body.value;pendingId=crypto.randomUUID();}
    await rpc('send',{username:selected,text:pendingText,id:pendingId});body.value='';pendingId='';await refresh();
  }));
  await refresh();
  if(version!==generation)return;
  timer=setInterval(()=>{if(!document.hidden){void refresh().catch(()=>{});}},4000);
}

  function dispose() {
    disposed = true;
    clearInterval(timer);
    generation++;
    host.remove();
  }
  if (token) void home().catch(error => {
    if (!disposed) {login();status.textContent = error.message;}
  });
  else welcome();
  return {element:host,dispose};
}

export function openWorldChat(request) {
  if (document.querySelector('[data-world-chat][open]')) return;
  const dialog = document.createElement('dialog');
  dialog.dataset.worldChat = '';
  dialog.setAttribute('aria-label','Asaas Chat');
  dialog.style.cssText = 'width:min(760px,96vw);max-height:94dvh;border:0;border-radius:1rem;padding:0;background:#f0f3fa';
  const chat = mountAsaasChat(request);
  const back = document.createElement('button');
  back.type = 'button';
  back.textContent = 'Back to CRM sign-in';
  back.style.margin = '1rem';
  back.onclick = () => dialog.close();
  dialog.append(back,chat.element);
  dialog.addEventListener('close',() => {chat.dispose();dialog.remove();},{once:true});
  document.body.append(dialog);
  dialog.showModal();
}
