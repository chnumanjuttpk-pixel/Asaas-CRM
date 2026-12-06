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
      } else if (value) values.put(value,'active');
      else values.delete('active');
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(conflict ? new Error('Another tab changed this workspace. Lock and reopen it.') :
      tx.error ?? new Error('Local save rolled back'));
    tx.onerror = () => reject(tx.error);
  });
}

export async function makeKey(pin,salt) {
  const source = await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},
    source,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}

export async function seal(key,salt,data,expected) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,
    new TextEncoder().encode(JSON.stringify(data)));
  const generation = crypto.randomUUID();
  await putVault({salt,iv,ciphertext,generation},expected);
  return generation;
}

export async function unlock(pin,vault) {
  const key = await makeKey(pin,vault.salt);
  let plain;
  try { plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:vault.iv},key,vault.ciphertext); }
  catch { throw new Error('PIN is incorrect or saved data is damaged'); }
  return {key,data:JSON.parse(new TextDecoder().decode(plain))};
}

export async function clearVault(expected) { await putVault(null,expected); }
