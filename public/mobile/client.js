const $ = id => document.getElementById(id);
let generation = 0;
let busy = false;

let appearanceBusy = false;
let pickerOpen = false;
let appearanceLoad = 0;
function paintAppearance(kind, data) {
  const el = $(kind === 'banner' ? 'profileBanner' : 'profileAvatar');
  const valid = typeof data === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(data);
  el.style.backgroundImage = valid ? 'url("' + data + '")' : '';
  el.style.backgroundSize = 'cover';
  el.style.backgroundPosition = 'center';
  el.textContent = valid ? '' : kind === 'banner' ? 'PROFILE BANNER' : 'AVATAR';
}
async function appearanceRequest(body) {
  const response = await fetch('/api/mobile/profile', {method: body ? 'POST' : 'GET', credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(20000), headers:body ? {'Content-Type':'application/json'} : {}, body:body ? JSON.stringify(body) : undefined});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Profile storage unavailable.');
  return data;
}
async function loadAppearance(current) {
  const load = ++appearanceLoad;
  try {
    const data = await appearanceRequest();
    if (current !== generation || load !== appearanceLoad || appearanceBusy) return;
    paintAppearance('banner',data.banner); paintAppearance('avatar',data.avatar);
  } catch (error) { if (current === generation) $('appearanceStatus').textContent = error.message; }
}
async function compressAppearance(file, kind) {
  if (!file || !file.type.startsWith('image/') || file.size > 20000000) throw new Error('Choose an image under 20 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const w = kind === 'banner' ? 1200 : 512, h = kind === 'banner' ? 400 : 512;
    const canvas = document.createElement('canvas'); canvas.width=w; canvas.height=h;
    const ctx=canvas.getContext('2d'); if (!ctx) throw new Error('Image processing unavailable.');
    ctx.fillStyle='#1c150b'; ctx.fillRect(0,0,w,h);
    const scale=Math.max(w/img.naturalWidth,h/img.naturalHeight);
    ctx.drawImage(img,(w-img.naturalWidth*scale)/2,(h-img.naturalHeight*scale)/2,img.naturalWidth*scale,img.naturalHeight*scale);
    for (const quality of [0.85,0.7,0.5,0.3]) {
      const data=canvas.toDataURL('image/jpeg',quality);
      if (data.length <= 1000000) return data;
    }
    throw new Error('Image could not be compressed.');
  } finally { URL.revokeObjectURL(url); }
}
async function saveAppearance(kind,file) {
  if (appearanceBusy || $('account').hidden) return;
  const current=generation; appearanceBusy=true; ++appearanceLoad;
  $('appearanceStatus').textContent='Saving image…';
  try {
    const data=file ? await compressAppearance(file,kind) : null;
    if (current !== generation || $('account').hidden) return;
    await appearanceRequest({kind,data});
    if (current !== generation) return;
    paintAppearance(kind,data); $('appearanceStatus').textContent=file ? 'Image saved.' : 'Image removed.';
  } catch(error) { if (current === generation) $('appearanceStatus').textContent=error.message; }
  finally { appearanceBusy=false; }
}
for (const kind of ['banner','avatar']) {
  const cap=kind[0].toUpperCase()+kind.slice(1);
  $('change'+cap).addEventListener('click',()=>{if(!appearanceBusy && !busy) { pickerOpen=true; $(kind+'File').click(); }});
  $('remove'+cap).addEventListener('click',()=>saveAppearance(kind,null));
  $(kind+'File').addEventListener('cancel',()=>{pickerOpen=false; if(!busy) refreshSession();});
  $(kind+'File').addEventListener('change',event=>{pickerOpen=false; const file=event.target.files[0];event.target.value='';if(file) saveAppearance(kind,file);});
}

function clearAccount() {
  $('account').hidden = true;
  const executive = $('executiveCommand');
  if (executive) { executive.hidden = true; executive.style.display = 'none'; }
  paintAppearance('banner',null); paintAppearance('avatar',null); $('appearanceStatus').textContent=''; $('bannerFile').value=''; $('avatarFile').value='';
  for (const id of ['username', 'email', 'memberId', 'wallet', 'welcome']) $(id).textContent = '';
}
function status(message) { $('status').textContent = message; }
async function request(method = 'GET', body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch('/api/mobile/session', {method, credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      headers: body ? {'Content-Type':'application/json'} : {}, body: body ? JSON.stringify(body) : undefined});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Account service unavailable (' + response.status + ').');
    return data;
  } finally { clearTimeout(timer); }
}
async function refreshSession() {
  const current = ++generation;
  clearAccount(); $('signin').hidden = true; status('Checking your website session…');
  try {
    const {user} = await request();
    if (current !== generation) return;
    if (!user || typeof user.username !== 'string' || !user.username || (user.role !== 'administrator' && (!Number.isSafeInteger(user.id) || user.id < 1 || typeof user.email !== 'string'))) throw new Error('Account service returned an invalid profile.');
    $('welcome').textContent = 'WELCOME, ' + user.username;
    $('username').textContent = 'Username: ' + user.username;
    $('email').textContent = user.role === 'administrator' ? 'Website administrator account' : 'Email: ' + user.email;
    $('memberId').textContent = user.role === 'administrator' ? 'Account type: Administrator' : 'Account ID: ' + user.id;
    $('wallet').textContent = user.role === 'administrator' ? 'Administrator account (member wallet separate).' : user.walletAddress ? 'Saved wallet: ' + user.walletAddress : 'No wallet address saved.';
    const executive = $('executiveCommand');
    if (executive && user.role === 'administrator') { executive.hidden = false; executive.style.removeProperty('display'); }
    $('account').hidden = false; status('Website session confirmed.');
    await loadAppearance(current);
  } catch (error) {
    if (current !== generation) return;
    clearAccount(); $('signin').hidden = false;
    status(error.name === 'AbortError' ? 'The server took too long. Please retry.' : error.message);
  }
}
$('loginForm').addEventListener('submit', async event => {
  event.preventDefault(); if (busy) return;
  busy = true; ++generation; clearAccount(); $('loginButton').disabled = true;
  const password = $('password').value; $('password').value = '';
  status('Signing in…');
  try { await request('POST', {identifier: $('identifier').value.trim(), password, accountType: $('accountType').value}); await refreshSession(); }
  catch (error) { status(error.name === 'AbortError' ? 'Sign-in timed out. Please retry.' : error.message); }
  finally { busy = false; $('loginButton').disabled = false; }
});
$('logout').addEventListener('click', async () => {
  if (busy || appearanceBusy) return; pickerOpen=false; busy = true; ++generation; clearAccount();
  try { await request('DELETE'); $('signin').hidden = false; status('Signed out of the website member session in this browser.'); }
  catch { $('signin').hidden = true; status('Sign-out could not be confirmed. Reconnect and retry.'); }
  finally { busy = false; }
});
$('retry').addEventListener('click', () => { if (!busy && !appearanceBusy) {pickerOpen=false; refreshSession();} });
window.addEventListener('pagehide', () => { ++generation; clearAccount(); $('password').value = ''; });
window.addEventListener('pageshow', () => { if (!busy) refreshSession(); });
document.addEventListener('visibilitychange', () => {
  if (pickerOpen || appearanceBusy) return;
  if (document.hidden) { ++generation; clearAccount(); }
  else if (!busy) refreshSession();
});
let installPrompt;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; $('install').hidden = false; });
$('install').addEventListener('click', async () => {
  if (!installPrompt) return; await installPrompt.prompt(); await installPrompt.userChoice;
  installPrompt = null; $('install').hidden = true;
});
window.addEventListener('appinstalled', () => { $('install').hidden = true; $('installHelp').textContent = 'App installed. Account features require an internet connection.'; });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/smart-trust-mobile-sw.js', {scope:'/mobile', updateViaCache:'none'}).then(reg => {
    const offer = () => { if (reg.waiting) $('update').hidden = false; };
    offer(); reg.addEventListener('updatefound', () => { reg.installing?.addEventListener('statechange', offer); });
    $('update').addEventListener('click', () => { if (reg.waiting) reg.waiting.postMessage({type:'ACTIVATE_UPDATE'}); else location.reload(); });
    reg.update().catch(() => {});
  }).catch(() => { $('installHelp').textContent += ' Browser install support is unavailable; the website link still works.'; });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading && !$('update').hidden) { reloading = true; location.reload(); } });
}
refreshSession();
