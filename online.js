/* Ordene Live: simultaneous rounds, authoritative Firestore deadline. */
(()=>{
'use strict';
const localRender=render, localSaveStatus=updateSave;
const SESSION='ordene.live.v2', NAME='ordene.online.name', SOUND='ordene.live.sound';
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
let mode='home', api,db,uid,connection,code='',room=null,unsub=null,live=false,busy=false;
let draft=[],draftRound=-1,dirty=false,inFlight=false,finalWanted=false,sendTimer=0;
let revealBusy=false,lastRevealAttempt=0,advanceBusy=false,lastAdvanceAttempt=0,dragging=null,clock=0,lastTick=-1,activeKey='',offset=0;
let audio, muted=localStorageSafe(SOUND)===false, message='',messageError=false, rememberedName=localStorageSafe(NAME)||'';
const soundButton=document.getElementById('live-sound');
function localStorageSafe(k){try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}}
function store(k,v){try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v))}catch{}}
const norm=v=>String(v||'').trim().toUpperCase();
const validCode=c=>/^[A-HJ-NP-Z2-9]{8}$/.test(c);
const randomCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>ALPHABET[n%ALPHABET.length]).join('');
const ref=(c=code)=>api.doc(db,'ordeneLiveRooms',c);
const host=()=>room?.host===uid;
const own=()=>room?.answers?.[uid];
const complete=()=>room?.ids?.every(id=>room.answers[id]?.done===true);
const allReady=(r=room)=>!!r&&r.ids.every(id=>r.ready?.[id]===true);
const countReady=()=>room?.ids?.filter(id=>room.ready?.[id]===true).length||0;
const countDone=()=>room?.ids?.filter(id=>room.answers[id]?.done).length||0;
const now=()=>Date.now()+offset;
const remaining=()=>room?.startedAt?.toMillis?Math.max(0,Math.ceil((room.startedAt.toMillis()+60000-now())/1000)):60;
const locked=()=>!live||!navigator.onLine||!!own()?.done||finalWanted||remaining()<=0;
const score=a=>{const hits=a.filter((x,i)=>x===i).length;return hits*POINTS+(hits===5?BONUS:0)};
const resultOrder=(r,id)=>r.answers[id]?.order||r.order;
const roundPoints=(r,id)=>score(resultOrder(r,id));
const totals=(id)=>room.history.reduce((t,r)=>t+roundPoints(r,id),0)+(room.phase==='reveal'?roundPoints(room,id):0);
const sorted=(ids)=>[...ids].sort((a,b)=>totals(b)-totals(a)||room.ids.indexOf(a)-room.ids.indexOf(b));
const draftKey=()=>['ordene.live.draft',uid,code,room?.round,room?.startedAt?.toMillis?.()].join(':');
const validOrder=a=>Array.isArray(a)&&a.length===5&&a.every(x=>Number.isInteger(x)&&x>=0&&x<5)&&new Set(a).size===5;
function setMessage(msg='',error=false){message=msg;messageError=error;const el=$('#live-message');if(el){el.textContent=msg;el.hidden=!msg;el.classList.toggle('error',error)}}
function fail(e){console.error(e);setMessage(({'permission-denied':'Acesso negado. Confira a conexão ou o tempo da rodada.','auth/operation-not-allowed':'Ative a autenticação anônima.','unavailable':'Sem conexão. Tente novamente.'})[e.code]||e.message||String(e),true)}
function soundUI(){soundButton.textContent=muted?'♪ ×':'♫';soundButton.setAttribute('aria-label',muted?'Ativar som':'Desativar som');soundButton.setAttribute('aria-pressed',String(!muted))}
function unlockAudio(){if(muted)return;try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;audio=audio||new C();if(audio.state==='suspended')audio.resume().catch(()=>{})}catch{}}
function tone(freq=660,duration=.055,vol=.028,delay=0){if(muted||!audio||audio.state!=='running')return;try{const t=audio.currentTime+delay,o=audio.createOscillator(),g=audio.createGain();o.type='sine';o.frequency.value=freq;g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(vol,t+.008);g.gain.exponentialRampToValueAtTime(.001,t+duration);o.connect(g);g.connect(audio.destination);o.start(t);o.stop(t+duration+.015)}catch{}}
function alarm(){tone(660,.13,.07);tone(880,.13,.07,.16);tone(1100,.25,.07,.32)}
soundButton.addEventListener('click',()=>{muted=!muted;store(SOUND,muted);soundUI();unlockAudio();if(!muted)tone()});
document.addEventListener('pointerdown',()=>{if(mode!=='local')unlockAudio()},{passive:true});
soundUI();
async function connect(){
 if(!connection)connection=(async()=>{
  const {firebaseConfig}=await import('./firebase-config.js');
  const base='https://www.gstatic.com/firebasejs/13.4.0/';
  const [a,b,c]=await Promise.all([import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-firestore.js')]);
  const app=a.initializeApp(firebaseConfig),auth=b.getAuth(app);await auth.authStateReady();if(!auth.currentUser)await b.signInAnonymously(auth);
  uid=auth.currentUser.uid;api=c;db=c.getFirestore(app);
 })().catch(e=>{connection=null;throw e});
 return connection;
}
async function act(fn){if(busy)return;busy=true;sync();try{await fn()}catch(e){fail(e)}finally{busy=false;sync()}}
function getName(){const n=($('#live-name')?.value||rememberedName).trim();if(!n||n.length>32)throw Error('Informe seu nome.');rememberedName=n;store(NAME,n);return n}
function baseRoom(name){return {host:uid,ids:[uid],players:{[uid]:name},phase:'lobby',deck:[],round:0,order:[],startedAt:null,answers:{},history:[],ready:{}}}
async function create(){
 const name=getName();await connect();
 for(let i=0;i<5;i++){
  const c=randomCode(),made=await api.runTransaction(db,async tx=>{const s=await tx.get(ref(c));if(s.exists())return false;tx.set(ref(c),baseRoom(name));return true});
  if(made){attach(c);return}
 }
 throw Error('Não foi possível criar a sala.');
}
async function join(){
 const c=norm($('#live-code')?.value);if(!validCode(c))throw Error('Código inválido.');await connect();
 const name=getName();
 await api.runTransaction(db,async tx=>{
  const s=await tx.get(ref(c));if(!s.exists())throw Error('Sala não encontrada.');
  const r=s.data();if(r.ids.includes(uid))return;
  if(r.phase!=='lobby')throw Error('A partida já começou.');
  if(r.ids.length>=6)throw Error('Sala cheia.');
  if(Object.values(r.players).some(n=>n.toLocaleLowerCase('pt-BR')===name.toLocaleLowerCase('pt-BR')))throw Error('Nome já utilizado.');
  tx.update(ref(c),{ids:[...r.ids,uid],players:{...r.players,[uid]:name}});
 });attach(c);
}
function cleanDraft(){clearTimeout(sendTimer);sendTimer=0;dirty=false;finalWanted=false;draftRound=-1;draft=[];cancelDrag()}
function detach(msg=''){
 unsub?.();unsub=null;code='';room=null;live=false;activeKey='';cleanDraft();store(SESSION,null);mode='home';setMessage(msg);draw();
}
function attach(c){
 unsub?.();cleanDraft();mode='online';code=c;room=null;activeKey='';live=false;lastTick=-1;offset=Number(localStorageSafe('ordene.live.clock-offset'))||0;
 store(SESSION,{code:c,uid});setMessage('Conectando…');draw();
 unsub=api.onSnapshot(ref(c),{includeMetadataChanges:true},snap=>{
  if(code!==c)return;
  live=!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites;
  if(!snap.exists()){if(live)detach('Sala encerrada.');else sync();return}
  const r=snap.data({serverTimestamps:'estimate'});
  if(!r.ids.includes(uid)){if(live)detach('Você saiu da sala.');return}
  const oldPhase=room?.phase,oldRound=room?.round;
  room=r;
  // A start snapshot can arrive before the official server timestamp.
  if(r.phase==='playing'&&r.startedAt&&oldPhase&&oldPhase!=='playing'&&live){const delta=r.startedAt.toMillis()-Date.now();if(Math.abs(delta-offset)>2000){offset=delta;store('ordene.live.clock-offset',offset)}}
  if(r.phase==='playing'&&r.startedAt&&draftRound!==r.round){
   cleanDraft();draftRound=r.round;draft=[...(own()?.order||r.order)];
   const cached=localStorageSafe(draftKey());if(!own()?.done&&validOrder(cached)&&JSON.stringify(cached)!==JSON.stringify(draft)){draft=cached;dirty=true}
   lastTick=-1;
  }
  if(r.phase==='playing'&&own()?.done){dirty=false;finalWanted=false;const changed=JSON.stringify(draft)!==JSON.stringify(own().order);draft=[...own().order];if(changed){cancelDrag();drawItems()}}
  if(oldPhase==='playing'&&r.phase!=='playing'){alarm();cleanDraft()}
  const key=[r.phase,r.round,r.phase==='lobby'?r.ids.join(','):''].join(':');
  if(key!==activeKey){activeKey=key;draw()}else{sync()}
  if(live&&message==='Conectando…')setMessage('');
  if(live&&dirty&&r.phase==='playing'&&!own()?.done)scheduleSend();
  tick();
 },e=>{live=false;fail(e);sync()});
}
async function start(){
 if(!host()||!live)return;
 const n=Number($('#live-rounds')?.value||8);
 if(![5,8,10,15,20,120].includes(n))throw Error('Número de rodadas inválido.');
 const deck=shuffle(QUESTIONS.map(q=>q.id)).slice(0,n),order=newOrder(),c=code;
 await api.runTransaction(db,async tx=>{const s=await tx.get(ref(c));const r=s.data();if(!r||r.phase!=='lobby'||r.host!==uid||r.ids.length<2)throw Error('São necessários dois jogadores.');tx.update(ref(c),{phase:'playing',deck,round:0,order,startedAt:api.serverTimestamp(),answers:{},history:[]})});setMessage('');
}
function scheduleSend(){clearTimeout(sendTimer);sendTimer=setTimeout(flush,100)}
function setDraft(a){if(locked()||!validOrder(a))return;draft=a;store(draftKey(),draft);dirty=true;drawItems();scheduleSend()}
async function flush(){
 clearTimeout(sendTimer);sendTimer=0;
 if(inFlight||!dirty||!room||room.phase!=='playing'||!live||!navigator.onLine||own()?.done||remaining()<=0)return;
 inFlight=true;dirty=false;
 const c=code,rn=room.round,order=[...draft],done=finalWanted;
 try{
  await api.runTransaction(db,async tx=>{
   const s=await tx.get(ref(c)),r=s.data();
   if(!r||r.phase!=='playing'||r.round!==rn||r.answers[uid]?.done)return;
   tx.update(ref(c),new api.FieldPath('answers',uid),{order,done});
  });
 }catch(e){
  if(code===c&&room?.round===rn&&room.phase==='playing'){
   if(remaining()>0){dirty=true;if(done){finalWanted=false;fail(e)}else if(e.code!=='permission-denied')setMessage('Reconectando…',true)}
   else finalWanted=false;
  }
 }finally{
  inFlight=false;if(room?.phase==='playing'&&dirty&&remaining()>0)setTimeout(flush,150);if(code===c&&room?.round===rn){sync();tick()}
 }
}
function finalize(){
 if(locked()||dragging)return;unlockAudio();finalWanted=true;dirty=true;store(draftKey(),draft);sync();flush();
}
async function reveal(){
 if(revealBusy||!live||!navigator.onLine||room?.phase!=='playing'||(!complete()&&remaining()>0))return;
 if(Date.now()-lastRevealAttempt<900)return;lastRevealAttempt=Date.now();revealBusy=true;
 const c=code,rn=room.round;
 try{await api.runTransaction(db,async tx=>{
  const s=await tx.get(ref(c)),r=s.data();
  if(!r||r.phase!=='playing'||r.round!==rn)return;
  if(!r.ids.every(id=>r.answers[id]?.done)&&r.startedAt.toMillis()+60000>now())return;
  tx.update(ref(c),{phase:'reveal'});
 })}catch(e){if(e.code!=='permission-denied'&&e.code!=='unavailable')console.warn(e)}
 finally{revealBusy=false}
}
async function markReady(){
 if(!live||room?.phase!=='reveal'||room.ready?.[uid])return;
 const c=code,rn=room.round;
 await api.runTransaction(db,async tx=>{
  const s=await tx.get(ref(c)),r=s.data();
  if(!r||r.phase!=='reveal'||r.round!==rn||!r.ids.includes(uid)||r.ready?.[uid])return;
  tx.update(ref(c),{ready:{...(r.ready||{}),[uid]:true}});
 });
 setMessage('');
}
async function nextRound(){
 if(advanceBusy||!live||!navigator.onLine||room?.phase!=='reveal'||!allReady())return;
 if(Date.now()-lastAdvanceAttempt<1000)return;
 lastAdvanceAttempt=Date.now();advanceBusy=true;
 const c=code,rn=room.round,order=newOrder();
 try{
  await api.runTransaction(db,async tx=>{
   const s=await tx.get(ref(c)),r=s.data();
   if(!r||r.phase!=='reveal'||r.round!==rn||!r.ids.includes(uid)||!allReady(r))return;
   const history=[...r.history,{order:r.order,answers:r.answers}];
   if(r.round+1===r.deck.length)tx.update(ref(c),{phase:'final',history,ready:{}});
   else tx.update(ref(c),{phase:'playing',round:r.round+1,order,startedAt:api.serverTimestamp(),answers:{},history,ready:{}});
  });
 }catch(e){console.warn(e)}
 finally{advanceBusy=false}
}
async function leave(){
 const c=code;
 if(room?.phase==='lobby'&&!host()&&live){await api.runTransaction(db,async tx=>{const s=await tx.get(ref(c)),r=s.data();if(!r||r.phase!=='lobby'||!r.ids.includes(uid))return;const p={...r.players};delete p[uid];tx.update(ref(c),{ids:r.ids.filter(i=>i!==uid),players:p})})}
 detach('');
}
async function close(){if(!host()||!live||!confirm('Encerrar a sala para todos?'))return;await api.deleteDoc(ref());if(code)detach('Sala encerrada.')}
async function invite(){const u=new URL(location.href);u.search='';u.hash='';u.searchParams.set('sala',code);try{await navigator.clipboard.writeText(u.href);setMessage('Convite copiado.')}catch{prompt('Copie o link:',u.href)}}
function avatarLive(id){return '<span class="live-avatar" style="--avatar:'+COLORS[room.ids.indexOf(id)%COLORS.length]+'">'+esc(initials(room.players[id]))+'</span>'}
function shell(top,body){return '<div class="live-stage">'+top+body+'<p id="live-message" class="live-message'+(messageError?' error':'')+'" '+(message?'':'hidden')+' role="status">'+esc(message)+'</p></div>'}
function home(){
 const inputCode=validCode(norm(new URLSearchParams(location.search).get('sala')))?norm(new URLSearchParams(location.search).get('sala')):'';
 return shell('<div class="live-home-title"><span class="live-kicker">MULTIPLAYER · 2–6</span><h1>ordene<span>.</span></h1></div>',
 '<section class="live-panel live-entry"><label for="live-name">Seu nome</label><input id="live-name" maxlength="32" autocomplete="nickname" value="'+esc(rememberedName)+'" placeholder="Nome"><button class="live-btn primary" data-live="create">Criar sala <span>↗</span></button><div class="live-separator"><span>ou</span></div><label for="live-code">Código da sala</label><div class="live-join"><input id="live-code" maxlength="8" autocomplete="off" autocapitalize="characters" placeholder="XXXXXXXX" value="'+esc(inputCode)+'"><button class="live-btn secondary" data-live="join">Entrar</button></div></section><button class="live-text" data-live="local">Jogar neste dispositivo</button>');
}
function roomHeader(){return '<div class="live-roomhead"><span class="live-roomcode"><span class="live-dot"></span>'+esc(code)+'</span><div class="live-roomactions"><button class="live-text" data-live="invite">Copiar convite</button><button class="live-text" data-live="leave">Sair</button></div></div>'}
function lobbyView(){
 const people=room.ids.map(id=>'<li>'+avatarLive(id)+'<strong>'+esc(room.players[id])+'</strong><span class="live-player-meta">'+(id===room.host?'Anfitrião':id===uid?'Você':'')+'</span></li>').join('');
 const settings=host()?'<div class="live-settings"><label for="live-rounds">Rodadas</label><select id="live-rounds"><option>5</option><option selected>8</option><option>10</option><option>15</option><option>20</option><option>120</option></select></div><button class="live-btn primary" data-live="start">Iniciar partida <span>↗</span></button>':'<div class="live-wait-note">Aguardando início</div>';
 return shell(roomHeader(),'<section class="live-panel"><div class="live-sectionhead"><h1>Sala</h1><span class="live-count">'+room.ids.length+'/6</span></div><ul class="live-players">'+people+'</ul>'+settings+'</section>'+(host()?'<button class="live-text danger-text" data-live="close">Encerrar sala</button>':''));
}
function questionLive(){return room?.deck?BANK.get(room.deck[room.round]):undefined}
function itemMarkup(){
 const q=questionLive();if(!q)return '';
 return draft.map((id,i)=>'<li class="live-item" data-item="'+id+'"><span class="live-index">'+String(i+1).padStart(2,'0')+'</span><span class="live-itemname">'+esc(q.items[id][0])+'</span><button class="live-grip" data-grip="'+id+'" aria-label="Arrastar '+esc(q.items[id][0])+'">'+icon('grip')+'</button><div class="live-arrows"><button data-live="move" data-itemid="'+id+'" data-dir="-1" aria-label="Subir" '+(i===0?'disabled':'')+'>'+icon('up')+'</button><button data-live="move" data-itemid="'+id+'" data-dir="1" aria-label="Descer" '+(i===4?'disabled':'')+'>'+icon('down')+'</button></div></li>').join('');
}
function playView(){
 const q=questionLive();if(!q)return shell(roomHeader(),'<div class="live-panel">Desafio indisponível.</div>');
 return shell(roomHeader(),'<div class="live-roundbar"><div><span class="live-kicker">RODADA</span><strong>'+String(room.round+1).padStart(2,'0')+'<small> / '+room.deck.length+'</small></strong></div><div class="live-clock" id="live-clock" role="timer"><span id="live-time">1:00</span><div class="live-clock-track"><i id="live-progress"></i></div></div><div class="live-done"><span class="live-kicker">FINALIZADOS</span><strong id="live-done">'+countDone()+'<small> / '+room.ids.length+'</small></strong></div></div><section class="live-panel live-question"><span class="live-kicker">'+esc(q.category)+'</span><h1>'+esc(q.title)+'</h1><p class="live-prompt">'+esc(q.prompt)+'</p><div class="live-direction">'+esc(q.first)+' <span>↓</span></div><ol class="live-items" id="live-items">'+itemMarkup()+'</ol><div class="live-direction bottom">'+esc(q.last)+'</div><button class="live-btn primary" id="live-finalize" data-live="finish">Finalizar <span>✓</span></button><div id="live-status" class="live-status" aria-live="polite"></div></section><div id="live-presence" class="live-presence"></div>');
}
function revealView(){
 const q=questionLive();const ids=sorted(room.ids);
 const rows=ids.map(id=>'<li>'+avatarLive(id)+'<strong>'+esc(room.players[id])+(id===uid?' <small>Você</small>':'')+'</strong><span class="live-earned">+'+roundPoints(room,id)+'</span><span class="live-total">'+totals(id)+'</span></li>').join('');
 const answers=q?q.items.map(([name,value],i)=>'<li><span class="live-index">'+String(i+1).padStart(2,'0')+'</span><strong>'+esc(name)+'</strong><span>'+esc(value)+'</span></li>').join(''):'';
 return shell(roomHeader(),'<div class="live-reveal-head"><span class="live-kicker">RODADA '+String(room.round+1).padStart(2,'0')+' / '+room.deck.length+'</span><h1>Revelação<span>.</span></h1></div><div class="live-reveal-grid"><section class="live-panel"><div class="live-sectionhead"><h2>Ordem correta</h2><span class="live-count">05</span></div><h3 class="live-answer-title">'+esc(q?.title||'')+'</h3><ol class="live-correct">'+answers+'</ol>'+(q?.url?'<a class="live-source" target="_blank" rel="noopener noreferrer" href="'+esc(q.url)+'">Fonte ↗</a>':'')+'</section><section class="live-panel"><div class="live-sectionhead"><h2>Placar</h2></div><div class="live-score-labels"><span></span><span>Rodada</span><span>Total</span></div><ol class="live-scores">'+rows+'</ol>'+'<div class="live-ready-box"><div class="live-ready-head"><span>Prontos</span><strong id="live-ready-count">0 / 0</strong></div><div class="live-presence" id="live-ready-players"></div><button class="live-btn primary" data-live="ready" id="live-ready-btn">Pronto <span>✓</span></button><div class="live-status" id="live-ready-status" aria-live="polite"></div></div>'+'</section></div>');
}
function finalView(){
 const ids=sorted(room.ids),best=totals(ids[0]),winners=ids.filter(id=>totals(id)===best);
 const rows=ids.map((id,i)=>'<li><span class="live-rank">'+(i===0||totals(id)!==totals(ids[i-1])?i+1:ids.findIndex(x=>totals(x)===totals(id))+1)+'</span>'+avatarLive(id)+'<strong>'+esc(room.players[id])+'</strong><span class="live-total">'+totals(id)+'</span></li>').join('');
 return shell(roomHeader(),'<div class="live-reveal-head"><span class="live-kicker">'+room.deck.length+' RODADAS</span><h1>Fim de jogo<span>.</span></h1></div><section class="live-panel"><div class="live-champion"><span class="live-kicker">'+(winners.length>1?'EMPATE':'VENCEDOR')+'</span><h2>'+esc(winners.map(id=>room.players[id]).join(' · '))+'</h2><strong>'+best+' <small>pts</small></strong></div><ol class="live-scores final">'+rows+'</ol><button class="live-btn primary" data-live="leave">Voltar ao início <span>↗</span></button>'+(host()?'<button class="live-text danger-text" data-live="close">Encerrar sala</button>':'')+'</section>');
}
function drawItems(){const list=$('#live-items');if(list&&!dragging){list.innerHTML=itemMarkup();sync()}}
function draw(){
 document.body.classList.toggle('live-mode',mode!=='local');soundButton.hidden=mode==='local';
 if(mode==='local'){localRender();return}
 layout.classList.add('lobby-layout');sidebar.hidden=true;$('#menu-button').hidden=true;
 if(mode==='home')main.innerHTML=home();
 else if(!room)main.innerHTML=shell('','<section class="live-panel live-loading">Conectando…</section>');
 else main.innerHTML=({lobby:lobbyView,playing:playView,reveal:revealView,final:finalView}[room.phase]||lobbyView)();
 sync();
}
function sync(){
 if(mode==='local')return;
 const connected=mode==='online'&&live&&navigator.onLine;
 $('#save-state').classList.toggle('warning',mode==='online'&&!connected);
 $('#save-text').textContent=mode==='home'?'Online':connected?'Conectado':'Reconectando';
 for(const b of main.querySelectorAll('[data-live="create"],[data-live="join"]'))b.disabled=busy;
 for(const b of main.querySelectorAll('[data-live="start"],[data-live="next"],[data-live="close"]'))b.disabled=busy||!connected||(b.dataset.live==='start'&&room?.ids.length<2);
 if(room?.phase==='reveal'){
  const b=$('#live-ready-btn'),count=$('#live-ready-count'),people=$('#live-ready-players'),status=$('#live-ready-status'),mine=room.ready?.[uid]===true;
  if(b){b.disabled=busy||!connected||mine;b.innerHTML=mine?'Pronto <span>✓</span>':'Estou pronto <span>✓</span>';b.classList.toggle('is-ready',mine)}
  if(count)count.textContent=countReady()+' / '+room.ids.length;
  if(people)people.innerHTML=room.ids.map(id=>'<span class="live-presence-person '+(room.ready?.[id]?'done':'')+'">'+avatarLive(id)+'<span>'+esc(room.players[id])+'</span>'+(room.ready?.[id]?'<b>✓</b>':'')+'</span>').join('');
  if(status)status.textContent=!connected?'Reconectando…':allReady()?(room.round+1===room.deck.length?'Resultado final…':'Próxima rodada…'):mine?'Aguardando jogadores':'';
  return;
 }
 if(room?.phase!=='playing')return;
 const f=$('#live-finalize');if(!f)return;
 const stop=locked();f.disabled=stop;
 f.innerHTML=own()?.done?'Finalizado <span>✓</span>':finalWanted?'Enviando…':remaining()<=0?'Tempo encerrado':'Finalizar <span>✓</span>';
 for(const el of main.querySelectorAll('[data-grip], [data-live="move"]')){
  const id=Number(el.dataset.itemid),dir=Number(el.dataset.dir),at=draft.indexOf(id);
  el.disabled=stop||(el.dataset.live==='move'&&(at+dir<0||at+dir>4));
 }
 const status=$('#live-status');if(status)status.textContent=!connected?'Reconectando…':own()?.done?'Aguardando os demais jogadores':remaining()<=0?'Revelando…':'';
 const done=$('#live-done');if(done)done.innerHTML=countDone()+'<small> / '+room.ids.length+'</small>';
 const p=$('#live-presence');if(p)p.innerHTML=room.ids.map(id=>'<span class="live-presence-person '+(room.answers[id]?.done?'done':'')+'">'+avatarLive(id)+'<span>'+esc(room.players[id])+'</span>'+(room.answers[id]?.done?'<b>✓</b>':'')+'</span>').join('');
}
function tick(){
 if(mode!=='online'||!room)return;
 if(room.phase==='reveal'){if(allReady())nextRound();return}
 if(room.phase!=='playing')return;
 const sec=remaining(),time=$('#live-time'),progress=$('#live-progress'),clockEl=$('#live-clock');
 if(time)time.textContent=Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
 if(progress)progress.style.width=sec/60*100+'%';
 if(clockEl)clockEl.classList.toggle('urgent',sec<=10);
 if(sec!==lastTick){if(lastTick>=0&&sec>0&&document.visibilityState==='visible')tone(sec<=10?880:480,.045,sec<=10?.055:.018);lastTick=sec}
 if(sec===0||complete()){if(dragging)cancelDrag();sync();reveal()}
}
function cancelDrag(){
 if(!dragging)return;const d=dragging;dragging=null;d.row.classList.remove('dragging');d.row.style.transform='';try{if(main.hasPointerCapture(d.id))main.releasePointerCapture(d.id)}catch{};if(d.list.isConnected&&room?.phase==='playing')d.list.innerHTML=itemMarkup();
}
main.addEventListener('pointerdown',e=>{
 const h=e.target.closest('[data-grip]');if(!h||mode!=='online'||locked()||dragging||e.button!==0)return;
 e.preventDefault();const row=h.closest('li'),list=row.parentElement;
 dragging={id:e.pointerId,handle:h,row,list,y:e.clientY,initial:[...draft]};row.classList.add('dragging');try{main.setPointerCapture(e.pointerId)}catch{}
});
main.addEventListener('pointermove',e=>{
 const d=dragging;if(!d||e.pointerId!==d.id)return;e.preventDefault();
 const others=[...d.list.children].filter(el=>el!==d.row);
 const target=others.find(el=>e.clientY<el.getBoundingClientRect().top+el.getBoundingClientRect().height/2);
 if(target)d.list.insertBefore(d.row,target);else d.list.append(d.row);
 [...d.list.children].forEach((el,i)=>el.querySelector('.live-index').textContent=String(i+1).padStart(2,'0'));
});
function endDrag(e,cancel=false){
 const d=dragging;if(!d||e.pointerId!==d.id)return;
 const order=[...d.list.children].map(x=>Number(x.dataset.item));dragging=null;d.row.classList.remove('dragging');try{if(main.hasPointerCapture(d.id))main.releasePointerCapture(d.id)}catch{}
 if(!cancel&&!locked())setDraft(order);else drawItems();
}
main.addEventListener('pointerup',e=>endDrag(e));main.addEventListener('pointercancel',e=>endDrag(e,true));main.addEventListener('lostpointercapture',e=>endDrag(e,true));
main.addEventListener('click',e=>{
 const b=e.target.closest('[data-live]');if(!b||b.disabled)return;
 const a=b.dataset.live;unlockAudio();
 if(a==='move'){if(locked())return;const id=Number(b.dataset.itemid),i=draft.indexOf(id),j=i+Number(b.dataset.dir);if(i<0||j<0||j>=5)return;const d=[...draft];[d[i],d[j]]=[d[j],d[i]];setDraft(d);main.querySelector('[data-itemid="'+id+'"][data-dir="'+b.dataset.dir+'"]:not(:disabled)')?.focus();return}
 if(a==='finish'){finalize();return}
 if(a==='invite'){invite();return}
 if(a==='local'){mode='local';draw();return}
 const fn={create,join,start,ready:markReady,leave,close}[a];if(fn)act(fn);
});
main.addEventListener('input',e=>{if(e.target.id==='live-name')rememberedName=e.target.value;if(e.target.id==='live-code')e.target.value=norm(e.target.value)});
main.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='live-code')act(join)});
const back=document.createElement('button');back.className='live-back';back.textContent='Online';back.type='button';back.hidden=true;back.addEventListener('click',()=>{mode='home';draw()});soundButton.before(back);
const oldDraw=draw;draw=function(){back.hidden=mode!=='local';oldDraw()};
render=function(focus=false){if(mode==='local')localRender(focus);else if(mode==='home')draw()};
updateSave=function(){if(mode==='local')localSaveStatus();else sync()};
window.addEventListener('online',()=>{sync();if(dirty)scheduleSend();tick()});window.addEventListener('offline',sync);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){tick();if(dirty)scheduleSend()}});
clock=setInterval(tick,200);
draw();
const saved=localStorageSafe(SESSION),inv=norm(new URLSearchParams(location.search).get('sala'));
if(saved&&validCode(saved.code)&&(!validCode(inv)||inv===saved.code))act(async()=>{await connect();if(uid===saved.uid)attach(saved.code);else store(SESSION,null)});
})();
