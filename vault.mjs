const db = new Promise((resolve,reject) => {
  const open = indexedDB.open('property-workspace',1);
  open.onupgradeneeded = () => open.result.createObjectStore('vault');
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});

export async function getVault() {
  const connection = await db;
  return new Promise((resolve,reject) => {
    const request = connection.transaction('vault').objectStore('vault').get('active');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function putVault(value,expected) {
  const connection = await db;
  return new Promise((resolve,reject) => {
    const tx = connection.transaction('vault','readwrite',{durability:'strict'});
    const values = tx.objectStore('vault');
    let conflict = false;
    const current = values.get('active');
    current.onsuccess = () => {
      if (current.result?.generation !== expected) {
        conflict = true;
        tx.abort();
      } else if (value) values.put({...value,...(value.biometric===undefined&&current.result?.biometric?{biometric:current.result.biometric}:{})},'active');
      else values.delete('active');
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(conflict ? new Error('Another tab changed this workspace. Lock and reopen it.') :
      tx.error ?? new Error('Local save rolled back'));
    tx.onerror = () => reject(tx.error);
  });
}

async function derivePinKey(pin,salt,extractable=false) {
  const source = await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},
    source,{name:'AES-GCM',length:256},extractable,['encrypt','decrypt']);
}

export const makeKey = (pin,salt) => derivePinKey(pin,salt);

export async function seal(key,salt,data,expected,biometric) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,
    new TextEncoder().encode(JSON.stringify(data)));
  const generation = crypto.randomUUID();
  await putVault({salt,iv,ciphertext,generation,biometric},expected);
  return generation;
}

export async function unlock(pin,vault) {
  const key = await makeKey(pin,vault.salt);
  try { return await openWithKey(key,vault); }
  catch { throw new Error('PIN is incorrect or saved data is damaged'); }
}

async function openWithKey(key,vault) {
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:vault.iv},key,vault.ciphertext);
  return {key,data:JSON.parse(new TextDecoder().decode(plain))};
}

export function canUseDeviceUnlock() {
  return Boolean(globalThis.isSecureContext&&globalThis.PublicKeyCredential&&navigator.credentials?.get);
}

const randomBytes = size => crypto.getRandomValues(new Uint8Array(size));

async function deviceKey(credentialId,seed) {
  const credential=await navigator.credentials.get({publicKey:{
    challenge:randomBytes(32),timeout:60000,userVerification:'required',
    allowCredentials:[{type:'public-key',id:credentialId}],
    extensions:{prf:{eval:{first:seed}}}
  }});
  const output=credential?.getClientExtensionResults().prf?.results?.first;
  const returned=credential&&new Uint8Array(credential.rawId);
  const expected=new Uint8Array(credentialId);
  if (!returned||returned.length!==expected.length||!expected.every((byte,index)=>byte===returned[index])||output?.byteLength!==32)
    throw new Error('This browser or passkey provider did not return the encryption key needed for device unlock. Your CRM PIN still works.');
  return crypto.subtle.importKey('raw',output,'AES-GCM',false,['wrapKey','unwrapKey']);
}

export async function enableDeviceUnlock(pin,vault,accountLabel) {
  if (!canUseDeviceUnlock()||!await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    throw new Error('This browser or device does not support built-in device unlock.');
  const pinKey=await derivePinKey(pin,vault.salt,true);
  try { await openWithKey(pinKey,vault); }
  catch { throw new Error('PIN is incorrect or saved data is damaged'); }
  const seed=randomBytes(32);
  const credential=await navigator.credentials.create({publicKey:{
    rp:{name:'Property Workspace CRM'},
    user:{id:randomBytes(32),name:accountLabel,displayName:accountLabel},
    challenge:randomBytes(32),timeout:60000,attestation:'none',
    pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
    authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'preferred',userVerification:'required'},
    extensions:{prf:{eval:{first:seed}}}
  }});
  if (!credential?.rawId) throw new Error('Device verification was cancelled. You can still use your CRM PIN.');
  // Confirm the credential can derive the encryption key during unlock,
  // even when the browser omits the PRF result or flag during creation.
  const credentialId=credential.rawId;
  const wrappingKey=await deviceKey(credentialId,seed);
  const iv=randomBytes(12);
  const wrappedKey=await crypto.subtle.wrapKey('raw',pinKey,wrappingKey,{name:'AES-GCM',iv});
  const generation=crypto.randomUUID();
  await putVault({...vault,biometric:{credentialId,seed,iv,wrappedKey},generation},vault.generation);
  return generation;
}

export async function removeDeviceUnlock(vault) {
  const generation=crypto.randomUUID();
  await putVault({...vault,biometric:null,generation},vault.generation);
  return generation;
}

export async function unlockWithDevice(vault) {
  if (!vault?.biometric||!canUseDeviceUnlock()) throw new Error('Use your CRM PIN to open this device.');
  const {credentialId,seed,iv,wrappedKey}=vault.biometric;
  const wrappingKey=await deviceKey(credentialId,seed);
  const key=await crypto.subtle.unwrapKey('raw',wrappedKey,wrappingKey,{name:'AES-GCM',iv},
    'AES-GCM',false,['encrypt','decrypt']);
  return openWithKey(key,vault);
}

export async function clearVault(expected) { await putVault(null,expected); }
