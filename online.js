/* Multiplayer online: usa o mesmo projeto Firebase do CinemaBattle.
   O jogo local e o banco de perguntas continuam no script.js original. */
(()=>{
'use strict';
const by=id=>document.getElementById('online-'+id);
const ui=Object.fromEntries(['title','caption','toggle','setup','name','code','create','join','room','copy','leave','close','message'].map(k=>[k,by(k)]));
const SESSION='ordene.online.session.v1', DRAFT='ordene.online.draft.v1', ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const localRender=render, localSave=save, localUpdateSave=updateSave, localRules=rules;
let api,db,uid,connecting,code='',room=null,unsubscribe=null,busy=false,live=false,localState=null,signature='';
const readStore=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}};
const writeStore=(k,v)=>{try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v))}catch{}};
const say=(msg='',error=false)=>{ui.message.textContent=msg;ui.message.classList.toggle('error',error)};
const err=e=>{console.error(e);say(({'permission-denied':'Acesso negado. Confira se as regras do Firestore incluem ordeneRooms.','auth/operation-not-allowed':'Ative a autenticação anônima no Firebase.','auth/unauthorized-domain':'Autorize o domínio do GitHub Pages no Firebase Authentication.','unavailable':'Sem conexão. Tente novamente.'})[e.code]||e.message||String(e),true)};
const clone=v=>JSON.parse(JSON.stringify(v));
const normalize=v=>v.trim().toUpperCase();
const validCode=v=>/^[A-HJ-NP-Z2-9]{8}$/.test(v);
const randomCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>ALPHABET[n%ALPHABET.length]).join('');
const validOrder=a=>Array.isArray(a)&&a.length===5&&a.every(x=>Number.isInteger(x)&&x>=0&&x<=4)&&new Set(a).size===5;
const ref=(c=code)=>api.doc(db,'ordeneRooms',c);
const turnIndex=g=>(g.round+g.turn)%g.players.length;
const isMyTurn=(r=room)=>Boolean(r?.game&&r.ids[turnIndex(r.game)]===uid);
const isHost=()=>room?.host===uid;
const draftKey=g=>[uid,code,g.round,g.turn,g.deck[g.round*g.players.length+g.turn]].join(':');
function setSetup(open){ui.setup.hidden=!open;ui.toggle.setAttribute('aria-expanded',String(open));ui.toggle.textContent=open?'Fechar':'Jogar online'}
async function connect(){
 if(!connecting) connecting=(async()=>{
  const {firebaseConfig}=await import('./firebase-config.js');
  const base='https://www.gstatic.com/firebasejs/13.4.0/';
  const [app,auth,firestore]=await Promise.all([import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-firestore.js')]);
  const instance=app.initializeApp(firebaseConfig);
  const a=auth.getAuth(instance);await a.authStateReady();
  if(!a.currentUser)await auth.signInAnonymously(a);
  uid=a.currentUser.uid;api=firestore;db=firestore.getFirestore(instance);
 })().catch(e=>{connecting=null;throw e});
 return connecting;
}
function sync(){
 const connected=live&&navigator.onLine;
 ui.toggle.hidden=!!code;ui.create.disabled=ui.join.disabled=busy;
 ui.room.hidden=!code;ui.copy.disabled=!code;
 ui.leave.disabled=busy;ui.close.hidden=!isHost();ui.close.disabled=busy||!connected;
 ui.title.textContent=code?'Sala '+code:'Multiplayer online';
 ui.caption.textContent=code?(connected?'Conectado · '+(room?.ids?.length||0)+'/6 jogadores':'Reconectando…'):'Jogue com amigos em outros dispositivos.';
 if(code){
  const start=document.getElementById('online-start');if(start)start.disabled=busy||!connected||!isHost()||room.ids.length<2;
  for(const el of main.querySelectorAll('[data-action="ready"],[data-action="confirm"],[data-action="next"]'))el.disabled=busy||!connected;
  updateSave();
 }
}
async function action(fn){if(busy)return;busy=true;sync();try{await fn()}catch(e){err(e)}finally{busy=false;sync()}}
function detach(msg='Modo local disponível.'){
 if(unsubscribe)unsubscribe();unsubscribe=null;code='';room=null;live=false;signature='';
 writeStore(SESSION,null);if(localState){state=localState;localState=null}
 ui.room.hidden=true;setSetup(false);say(msg);render();sync();
}
function attach(c){
 if(unsubscribe)unsubscribe();if(!localState)localState=state;
 code=c;room=null;live=false;signature='';ui.code.value=c;setSetup(false);
 writeStore(SESSION,{code:c,uid});if(scoreDialog.open)scoreDialog.close();if(resetDialog.open)resetDialog.close();
 say('Conectando à sala…');render();sync();
 unsubscribe=api.onSnapshot(ref(c),{includeMetadataChanges:true},snap=>{
  if(code!==c)return;
  live=!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites;
  if(!snap.exists()){if(live)detach('Sala encerrada ou inexistente.');else sync();return}
  const incoming=snap.data();
  if(!incoming.players?.[uid]){if(live)detach('Você não pertence mais à sala.');else sync();return}
  const sig=JSON.stringify(incoming);
  room=incoming;
  if(sig!==signature){
   signature=sig;
   if(drag)finishDrag({pointerId:drag.id},true);
   state=room.game?clone(room.game):initial();
   if(state.phase==='play'&&isMyTurn()){
    const saved=readStore(DRAFT);
    if(saved?.key===draftKey(state)&&validOrder(saved.order))state.order=saved.order;
   }
   render();
  }
  if(live&&ui.message.textContent==='Conectando à sala…')say('');
  sync();
 },e=>{live=false;err(e);sync()});
}
function nameInput(){const n=ui.name.value.trim();if(!n||n.length>32)throw Error('Informe um nome de até 32 caracteres.');return n}
async function createRoom(){
 const name=nameInput();await connect();
 for(let i=0;i<5;i++){
  const c=randomCode();
  const made=await api.runTransaction(db,async tx=>{
   const doc=ref(c),s=await tx.get(doc);if(s.exists())return false;
   tx.set(doc,{host:uid,ids:[uid],players:{[uid]:name},game:null});return true;
  });
  if(made){writeStore('ordene.online.name',name);attach(c);return}
 }
 throw Error('Não foi possível gerar um código. Tente novamente.');
}
async function joinRoom(){
 const c=normalize(ui.code.value);if(!validCode(c))throw Error('Digite o código de 8 caracteres.');
 await connect();
 await api.runTransaction(db,async tx=>{
  const doc=ref(c),s=await tx.get(doc);if(!s.exists())throw Error('Sala não encontrada.');
  const r=s.data();if(r.ids.includes(uid))return;
  const name=nameInput();
  if(r.game)throw Error('A partida já começou. Entre em uma nova sala.');
  if(r.ids.length>=MAX_PLAYERS)throw Error('A sala está cheia.');
  if(Object.values(r.players).some(n=>n.toLocaleLowerCase('pt-BR')===name.toLocaleLowerCase('pt-BR')))throw Error('Este nome já está em uso.');
  tx.update(doc,{ids:[...r.ids,uid],players:{...r.players,[uid]:name}});
 });
 if(ui.name.value.trim())writeStore('ordene.online.name',ui.name.value.trim());attach(c);
}
async function startRoom(){
 if(!isHost()||!live)return;
 const c=code;
 await api.runTransaction(db,async tx=>{
  const doc=ref(c),s=await tx.get(doc);if(!s.exists())throw Error('Sala encerrada.');
  const r=s.data();if(r.host!==uid||r.game||r.ids.length<2||r.ids.length>MAX_PLAYERS)throw Error('A sala ainda não pode iniciar.');
  const names=r.ids.map(id=>r.players[id]),deck=shuffle(QUESTIONS.map(q=>q.id)).slice(0,Math.floor(QUESTIONS.length/names.length)*names.length);
  tx.update(doc,{game:{...initial(),players:names,drafts:names,deck,phase:'handoff'}});
 });say('');
}
async function advance(kind){
 if(!room?.game||!live||!navigator.onLine)return;
 const c=code,expected=room.game,order=[...state.order];
 if(kind==='confirm'&&(!validOrder(order)||drag))return;
 await api.runTransaction(db,async tx=>{
  const doc=ref(c),s=await tx.get(doc);if(!s.exists())throw Error('Sala encerrada.');
  const r=s.data(),g=clone(r.game);
  if(!g||g.round!==expected.round||g.turn!==expected.turn||g.phase!==expected.phase)throw Error('O turno mudou. Confira a partida.');
  const current=r.ids[turnIndex(g)]===uid;
  if(!current&&!(kind==='next'&&r.host===uid))throw Error('Ainda não é sua vez.');
  if(kind==='ready'&&g.phase==='handoff'){g.order=newOrder();g.phase='play'}
  else if(kind==='confirm'&&g.phase==='play'){
   const hits=order.filter((x,i)=>x===i).length;
   g.order=order;g.history.push({round:g.round,question:g.deck[g.round*g.players.length+g.turn],player:turnIndex(g),order,hits,points:hits*POINTS+(hits===5?BONUS:0)});g.phase='feedback';
  }else if(kind==='next'&&g.phase==='feedback'){
   if(g.turn<g.players.length-1){g.turn++;g.phase='handoff'}
   else if(g.round<roundCount(g)-1){g.round++;g.turn=0;g.phase='handoff'}
   else g.phase='final';
   g.order=[];
  }else throw Error('Ação indisponível neste turno.');
  tx.update(doc,{game:g});
 });say('');
}
async function leave(){
 const c=code;
 if(room&&!room.game&&!isHost()&&live){
  await api.runTransaction(db,async tx=>{
   const doc=ref(c),s=await tx.get(doc);if(!s.exists())return;
   const r=s.data();if(r.game||!r.ids.includes(uid))return;
   const players={...r.players};delete players[uid];tx.update(doc,{players,ids:r.ids.filter(id=>id!==uid)});
  });
 }
 detach('Você saiu da sala. Seu jogo local foi preservado.');
}
async function closeRoom(){
 if(!isHost()||!live||!window.confirm('Encerrar esta sala para todos os jogadores?'))return;
 await api.deleteDoc(ref());if(code)detach('Sala encerrada.');
}
function waiting(){
 layout.classList.toggle('lobby-layout',!room?.game);sidebar.hidden=!room?.game;$('#menu-button').hidden=!room?.game;
 if(!room){main.innerHTML='<section class="panel online-wait"><h1>Conectando à sala…</h1><p class="lead">A partida será carregada automaticamente.</p></section>';return}
 if(!room.game){
  const members=room.ids.map(id=>'<li class="online-member"><span class="pill">'+esc(initials(room.players[id]))+'</span><strong>'+esc(room.players[id])+'</strong><small>'+(id===room.host?'Anfitrião':id===uid?'Você':'Conectado à sala')+'</small></li>').join('');
  main.innerHTML='<section class="panel"><span class="eyebrow green">Sala online · '+esc(code)+'</span><h1 class="hero-title">Lobby <em>online.</em></h1><p class="lead">Compartilhe o convite. Até seis pessoas podem jogar, cada uma no próprio dispositivo.</p><div class="form-head" style="margin-top:24px"><h2>Jogadores</h2><span class="counter">'+room.ids.length+'/6</span></div><ul class="online-members">'+members+'</ul>'+(isHost()?'<button class="button primary full" id="online-start" type="button">Iniciar partida</button><p class="form-note">Mínimo de dois jogadores. Apenas o anfitrião inicia.</p>':'<p class="subtle">Aguardando o anfitrião iniciar a partida.</p>')+'</section>';
  document.getElementById('online-start')?.addEventListener('click',()=>action(startRoom));return;
 }
 main.innerHTML=roundHeader()+'<section class="panel online-wait"><span class="eyebrow green">Aguardando o turno</span>'+avatar(currentIndex())+'<h1>'+esc(currentPlayer())+' está jogando.</h1><p class="lead">O seu desafio aparecerá automaticamente quando chegar a sua vez. Acompanhe o placar em tempo real.</p></section>';
 renderScore();
}
rules=function(){const markup=localRules();return code?markup.replace(/<button[^>]*data-action="reset"[^>]*>[^<]*<\/button>/g,''):markup};
updateSave=function(){if(!code){localUpdateSave();return}const ok=live&&navigator.onLine;$('#save-state').classList.toggle('warning',!ok);$('#save-text').textContent=ok?'Sala sincronizada':'Reconectando…'};
save=function(){if(!code){localSave();return}if(state.phase==='play'&&isMyTurn())writeStore(DRAFT,{key:draftKey(state),order:state.order});updateSave()};
render=function(focus=false){
 if(!code){localRender(focus);return}
 if(!room?.game||(['handoff','play'].includes(state.phase)&&!isMyTurn()))waiting();
 else{
  localRender(focus);
  if(state.phase==='handoff'){const p=main.querySelector('.handoff .lead');if(p)p.textContent='Seu desafio exclusivo está pronto. Organize as cinco opções e confirme.'}
  if(state.phase==='feedback'&&!isMyTurn()&&!isHost()){const b=main.querySelector('[data-action="next"]');if(b){b.disabled=true;b.removeAttribute('data-action');b.textContent='Aguardando próximo turno'}}
  if(state.phase==='final'){main.querySelector('.final-actions')?.remove();const p=main.querySelector('.final-screen .subtle');if(p)p.textContent='Resultado salvo na sala. Use o convite para retornar enquanto ela existir.'}
 }
 sync();
};
document.addEventListener('click',e=>{
 if(!code)return;const b=e.target.closest('[data-action]');if(!b)return;
 const a=b.dataset.action;
 if(['ready','confirm','next','reset','add','remove'].includes(a)){
  e.preventDefault();e.stopImmediatePropagation();
  if(!b.disabled&&['ready','confirm','next'].includes(a))action(()=>advance(a));
 }
},true);
window.addEventListener('storage',e=>{if(code&&e.key===KEY)e.stopImmediatePropagation()},true);
ui.toggle.addEventListener('click',()=>setSetup(ui.setup.hidden));
ui.create.addEventListener('click',()=>action(createRoom));
ui.join.addEventListener('click',()=>action(joinRoom));
ui.code.addEventListener('input',()=>{ui.code.value=normalize(ui.code.value)});
ui.code.addEventListener('keydown',e=>{if(e.key==='Enter')action(joinRoom)});
ui.leave.addEventListener('click',()=>action(leave));ui.close.addEventListener('click',()=>action(closeRoom));
ui.copy.addEventListener('click',async()=>{const u=new URL(location.href);u.search='';u.hash='';u.searchParams.set('sala',code);try{await navigator.clipboard.writeText(u.href);say('Link de convite copiado.')}catch{window.prompt('Copie o convite:',u.href)}});
window.addEventListener('online',sync);window.addEventListener('offline',()=>{sync()});
ui.name.value=readStore('ordene.online.name')||'';
const invite=normalize(new URLSearchParams(location.search).get('sala')||'');
const session=readStore(SESSION);
if(validCode(invite)&&invite!==session?.code){ui.code.value=invite;setSetup(true)}
else if(session&&validCode(session.code))action(async()=>{await connect();if(uid===session.uid)attach(session.code);else{writeStore(SESSION,null);ui.code.value=session.code;setSetup(true);say('Entre novamente com seu nome.')}});
sync();
})();
