'use strict';
{
const $=i=>document.getElementById(i),IDS=[...'abcdefghijkl'];
/* K: todos com histórico, inclusive quem saiu; A: sócios ativos */
let K=['a','b','c'],A=[...K];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const brl=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const num=c=>(c/100).toLocaleString('pt-BR',{minimumFractionDigits:2});
const cents=s=>{s=String(s??'').replace(/[^\d.,]/g,'');if(!/\d/.test(s))return 0;s=s.includes(',')?s.replace(/\./g,'').replace(',','.'):/\.\d{1,2}$/.test(s)?s.replace(/\.(?=.*\.)/g,''):s.replace(/\./g,'');const n=Math.round(parseFloat(s)*100);return n>0&&n<1e11?n:0};
const p2=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date;return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())};
const isD=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&iso(dn(s))===s;
const dn=s=>{const[y,m,d]=s.split('-');return Date.UTC(y,m-1,d)/864e5};
const iso=n=>new Date(n*864e5).toISOString().slice(0,10);
const br=s=>s.slice(8)+'/'+s.slice(5,7);
const brl4=s=>br(s)+'/'+s.slice(0,4);
const MES=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const CAT=['Condomínio','Energia','Água','Internet','Limpeza','Manutenção','Impostos e taxas','Móveis e utensílios','Mercado','Outros'];
const DEF={house:'Casa da Lagoa',people:['a','b','c'].map((id,i)=>({id,name:'Sócio '+(i+1)})),mode:'equal',pct:{a:33.34,b:33.33,c:33.33}};

const sb=supabase.createClient(CASA.url,CASA.key),TB={res:'reservations',exp:'expenses',pay:'payments',note:'notes'};
let M=null,MS=[],INV=[],URLS=new Map(),S=DEF,R=[],E=[],P=[],N=[],ready={},F=null,photo=null,pics=[],prep=0,busy=false;
let tab='calendario',ym=today().slice(0,7);
const eu=()=>A.includes(M?.partner_id)?M.partner_id:'',socio=()=>M?.role==='admin'||M?.role==='socio';
const name=k=>S.people.find(p=>p.id===k)?.name||'Sócio';
const used=k=>R.some(r=>r.who===k)||P.some(p=>p.from===k||p.to===k)||E.some(e=>e.paid===k||e.split[k])||[...MS,...INV].some(m=>m.partner_id===k);
const roster=()=>{A=S.people.filter(p=>!p.off).map(p=>p.id);K=[...new Set([...S.people.map(p=>p.id),...R.map(r=>r.who),...P.flatMap(p=>[p.from,p.to]),...E.flatMap(e=>[e.paid,...Object.keys(e.split)])])]};
const each=f=>Object.fromEntries(K.map(k=>[k,f(k)]));
const ini=k=>{const w=name(k).trim().split(/\s+/);return((w[0]||'?')[0]+(w[1]?w[1][0]:'')).toUpperCase()};
const av=k=>`<span class="av p${k}">${esc(ini(k))}</span>`;
const NEED=()=>socio()?['s','r','e','p','n','m']:['s','r','n'],ok=()=>!!M&&NEED().every(k=>ready[k]);

/* rateio em centavos: a soma das partes sempre fecha com o total */
const split=(total,w,first)=>{const sum=K.reduce((s,k)=>s+(+w[k]||0),0),o={};if(!(sum>0))return each(()=>0);
 let left=total;const fr=K.map(k=>{const x=total*(+w[k]||0)/sum,f=Math.floor(x+1e-7);o[k]=f;left-=f;return{k,r:x-f}}).filter(x=>+w[x.k]>0);
 fr.sort((x,y)=>Math.abs(y.r-x.r)>1e-6?y.r-x.r:(y.k===first)-(x.k===first));
 for(let i=0;left>0;i++,left--)o[fr[i%fr.length].k]++;return o};
const rule=()=>Object.fromEntries(A.map(k=>[k,S.mode==='pct'?+S.pct[k]||0:1]));
const balance=()=>{const b=each(()=>0);E.forEach(e=>{b[e.paid]+=e.cents;K.forEach(k=>b[k]-=e.split[k]||0)});P.forEach(p=>{b[p.from]+=p.cents;b[p.to]-=p.cents});return b};
const settle=b=>{const d=K.filter(k=>b[k]<0).map(k=>({k,v:-b[k]})).sort((x,y)=>y.v-x.v),c=K.filter(k=>b[k]>0).map(k=>({k,v:b[k]})).sort((x,y)=>y.v-x.v),o=[];
 while(d.length&&c.length){const v=Math.min(d[0].v,c[0].v);o.push({from:d[0].k,to:c[0].k,cents:v});d[0].v-=v;c[0].v-=v;if(!d[0].v)d.shift();if(!c[0].v)c.shift()}return o};
const clash=(f,t,id)=>R.filter(r=>r.id!==id&&r.from<t&&f<r.to);

const hol=y=>{const a=y%19,b=y/100|0,c=y%100,h=(19*a+b-(b>>2)-(((b-((b+8)/25|0)+1)/3)|0)+15)%30,l=(32+2*(b%4)+2*(c>>2)-h-c%4)%7,m=(a+11*h+22*l)/451|0,n=h+l-7*m+114,e=dn(`${y}-${p2(n/31|0)}-${p2(n%31+1)}`);
 return{[y+'-01-01']:'Confraternização Universal',[iso(e-47)]:'Carnaval (ponto facultativo)',[iso(e-2)]:'Sexta-feira Santa',[y+'-04-21']:'Tiradentes',[y+'-05-01']:'Dia do Trabalho',[iso(e+60)]:'Corpus Christi (ponto facultativo)',[y+'-09-07']:'Independência',[y+'-10-12']:'Nossa Senhora Aparecida',[y+'-11-02']:'Finados',[y+'-11-15']:'Proclamação da República',[y+'-11-20']:'Consciência Negra',[y+'-12-25']:'Natal'}};

const NKS=()=>socio()?NK:NK.slice(0,2);
const NK=[['buy','Comprar'],['fix','Arrumar'],['etc','Outras anotações']];
const link=x=>URLS.get(x)?.url||'';
const thumbs=n=>n.photos?.length?`<div class="th">${n.photos.map((x,i)=>`<button data-do="zoom" data-src="${esc(link(x))}" aria-label="Ampliar foto ${i+1}"><img src="${esc(link(x))}" alt="Foto ${i+1}" loading="lazy"></button>`).join('')}</div>`:'';
const noteItem=n=>`<div class="nt${n.done?' done':''}"><button class="ck" role="checkbox" aria-checked="${!!n.done}" aria-label="${esc(n.text)}" data-do="tick" data-id="${esc(n.id)}" ${ok()?'':'disabled'}><i></i></button><button class="tx" data-do="note" data-id="${esc(n.id)}"><b>${esc(n.text)}</b>${n.author?`<span class="muted">${esc(n.author)}</span>`:''}</button>${thumbs(n)}</div>`;
const nights=r=>dn(r.to)-dn(r.from),pl=(n,s)=>n+' '+s+(n===1?'':'s');
const resItem=r=>`<button class="item" data-do="res" data-id="${esc(r.id)}">${av(r.who)}<span><b>${esc(name(r.who))}</b><span class="muted">${br(r.from)} a ${brl4(r.to)}${r.note?' · '+esc(r.note):''}</span>${clash(r.from,r.to,r.id).length?'<span class="warn">Datas em conflito</span>':''}</span><span class="v">${pl(nights(r),'noite')}</span></button>`;
const ROLE={admin:'Sócio e administrador',socio:'Sócio',zelador:'Zelador'},roleOf=m=>m.role==='admin'&&!m.partner_id?'Administrador':ROLE[m.role];
const V={
calendario(){
 const[y,m]=ym.split('-').map(Number),first=dn(ym+'-01'),start=first-new Date(first*864e5).getUTCDay(),end=dn(shift(1)+'-01'),H={...hol(y-1),...hol(y),...hol(y+1)},t=today();let w='';
 for(let s=start;s<end;s+=7){
  const lanes=[],bars=R.filter(r=>dn(r.from)<s+7&&dn(r.to)>=s).sort((a,b)=>a.from<b.from?-1:a.from>b.from?1:0).map(r=>{
   const f=dn(r.from),e=dn(r.to),L=f<s,Rr=e>s+6,x=L?0:f-s+.5,z=Rr?7:e-s+.5;let i=lanes.findIndex(q=>q<=x);if(i<0)i=lanes.length;lanes[i]=z;
   return`<button class="bar p${r.who}${L?' l':''}${Rr?' r':''}${clash(r.from,r.to,r.id).length?' bad':''}" style="left:calc(${x/7*100}% + 1px);width:calc(${(z-x)/7*100}% - 2px);top:${38+i*28}px" data-do="res" data-id="${esc(r.id)}" aria-label="Reserva de ${esc(name(r.who))}, ${br(r.from)} a ${br(r.to)}">${esc(name(r.who))}</button>`}).join('');
  let d='';for(let i=s;i<s+7;i++){const q=iso(i);d+=`<button class="day${q.slice(0,7)!==ym?' out':''}${H[q]?' hol':''}${q===t?' today':''}" data-do="new" data-d="${q}" aria-label="Reservar a partir de ${br(q)}${H[q]?', '+H[q]:''}"><i>${+q.slice(8)}</i></button>`}
  w+=`<div class="wk" style="height:${Math.max(70,42+lanes.length*28)}px">${d}${bars}</div>`}
 const hs=Object.keys(H).filter(q=>q.startsWith(ym)).map(q=>+q.slice(8)+' '+H[q]).join(', ');
 const nx=R.filter(r=>r.to>=t).sort((a,b)=>a.from<b.from?-1:1),yr=String(y),n=Object.fromEntries(K.map(k=>[k,R.filter(r=>r.who===k).reduce((s,r)=>s+Math.max(0,Math.min(dn(r.to),dn(y+1+'-01-01'))-Math.max(dn(r.from),dn(yr+'-01-01'))),0)])),mx=Math.max(1,...Object.values(n));
 return`<section><div class="row"><h2>${MES[m-1]} de ${y}</h2><div class="row"><button class="ic" data-do="mon" data-n="-1" aria-label="Mês anterior">‹</button><button class="btn" data-do="hoje">Hoje</button><button class="ic" data-do="mon" data-n="1" aria-label="Próximo mês">›</button></div></div>
 <div><div class="wd">${['dom','seg','ter','qua','qui','sex','sáb'].map(d=>`<span>${d}</span>`).join('')}</div>${w}</div>
 ${hs?`<p class="muted">Feriados: ${hs}</p>`:''}${socio()?`<button class="btn main" data-do="new" ${ok()?'':'disabled'}>Nova reserva</button>`:''}</section>
 <section><h2>Próximas reservas</h2>${nx.length?'<div>'+nx.map(resItem).join('')+'</div>':'<p class="muted">Nenhuma reserva futura.'+(socio()?' Toque no dia de chegada para fazer a primeira.':'')+'</p>'}</section>
 ${socio()?`<section><h2>Noites reservadas em ${y}</h2><div class="bars">${K.filter(k=>A.includes(k)||n[k]).map(k=>`<div><span>${esc(name(k))}</span><u class="p${k}" style="width:${n[k]/mx*100}%"></u><span>${n[k]}</span></div>`).join('')}</div></section>`:''}`},
despesas(){
 const l=E.filter(e=>e.date.startsWith(ym)).sort((a,b)=>a.date<b.date?1:-1),[y,m]=ym.split('-').map(Number),T=l.reduce((s,e)=>s+e.cents,0),c={};l.forEach(e=>c[e.cat]=(c[e.cat]||0)+e.cents);const cs=Object.entries(c).sort((a,b)=>b[1]-a[1]);
 return`<section><div class="row"><h2>${MES[m-1]} de ${y}</h2><div class="row"><button class="ic" data-do="mon" data-n="-1" aria-label="Mês anterior">‹</button><button class="ic" data-do="mon" data-n="1" aria-label="Próximo mês">›</button></div></div>
 <p class="big">${brl(T)}</p><button class="btn main" data-do="exp" ${ok()?'':'disabled'}>Lançar despesa</button></section>
 ${cs.length?`<section><div class="bars">${cs.map(([k,v])=>`<div><span>${esc(k)}</span><u style="width:${Math.max(2,v/cs[0][1]*100)}%"></u><span>${brl(v)}</span></div>`).join('')}</div></section>`:''}
 <section><h2>Lançamentos</h2>${l.length?'<div>'+l.map(e=>`<button class="item" data-do="exp" data-id="${esc(e.id)}">${av(e.paid)}<span><b>${esc(e.desc)}</b><span class="muted">${br(e.date)} · ${esc(name(e.paid))} pagou${e.receipt?' · com recibo':''}</span></span><span class="v">${brl(e.cents)}</span></button>`).join('')+'</div>':'<p class="muted">Nenhuma despesa neste mês.</p>'}</section>`},
acerto(){
 const b=balance(),s=settle(b),ps=[...P].sort((x,y)=>x.date<y.date?1:-1);
 return`<section><h2>Quem paga quem</h2>${s.length?s.map(x=>`<div class="debt"><p>${esc(name(x.from))} paga para ${esc(name(x.to))}</p><p class="big">${brl(x.cents)}</p><button class="btn main" data-do="pay" data-f="${x.from}" data-t="${x.to}" data-c="${x.cents}" ${ok()?'':'disabled'}>Registrar pagamento</button></div>`).join(''):'<div class="empty"><h3>Tudo acertado</h3><p>Ninguém deve nada no momento.</p></div>'}</section>
 <section><h2>Situação de cada um</h2><div>${K.filter(k=>A.includes(k)||used(k)).map(k=>`<div class="item">${av(k)}<span><b>${esc(name(k))}${A.includes(k)?'':' (saiu)'}</b><span class="muted">Pagou ${brl(E.filter(e=>e.paid===k).reduce((s,e)=>s+e.cents,0))} · Cota ${brl(E.reduce((s,e)=>s+(e.split[k]||0),0))}</span></span><span class="v">${b[k]>0?'recebe<br>':b[k]<0?'deve<br>':''}${brl(Math.abs(b[k]))}</span></div>`).join('')}</div></section>
 <section><div class="row"><h2>Pagamentos entre sócios</h2><button class="btn" data-do="pay" ${ok()?'':'disabled'}>Adicionar</button></div>${ps.length?'<div>'+ps.map(p=>`<button class="item" data-do="pay" data-id="${esc(p.id)}">${av(p.from)}<span><b>${esc(name(p.from))} pagou ${esc(name(p.to))}</b><span class="muted">${brl4(p.date)}</span></span><span class="v">${brl(p.cents)}</span></button>`).join('')+'</div>':'<p class="muted">Nenhum pagamento registrado.</p>'}</section>`},
notas(){const o=[...N].sort((a,b)=>(a.at||0)-(b.at||0)),d=o.filter(n=>n.done);
 return`<section><h2>Bloco de notas</h2><button class="btn main" data-do="note" ${ok()?'':'disabled'}>Nova anotação</button></section>${NKS().map(([k,l])=>{const x=o.filter(n=>n.kind===k&&!n.done);return x.length||k!=='etc'?`<section><h2>${l}${x.length?` (${x.length})`:''}</h2>${x.length?'<div>'+x.map(noteItem).join('')+'</div>':`<p class="muted">${k==='buy'?'Nada para comprar.':'Nada para arrumar.'}</p>`}</section>`:''}).join('')}${d.length?`<section><h2>Já resolvido</h2><div>${d.map(noteItem).join('')}</div></section>`:''}`},
casa(){const conta=`<section><h2>Sua conta</h2><p>${esc(M.name)} (usuário ${esc(M.username)})</p><div class="row" style="justify-content:start"><button class="btn" data-do="pw">Trocar senha</button><button class="btn" data-do="sair">Sair</button></div></section>`,aviso=pushBox();if(!socio())return aviso+conta;
 return`<section><div class="row"><h2>Sócios e rateio</h2><button class="btn" data-do="set" ${ok()?'':'disabled'}>Cadastrar ou editar</button></div><div>${A.map(k=>`<div class="item">${av(k)}<span><b>${esc(name(k))}</b></span><span class="v">${S.mode==='pct'?(+S.pct[k]||0).toLocaleString('pt-BR')+'%':'1/'+A.length}</span></div>`).join('')}</div><p class="muted">${S.mode==='pct'?'Cada um tem um percentual.':'Partes iguais.'} Mudar os sócios ou a regra vale só para novas despesas; as já lançadas ficam como estão.</p></section>
 <section><div class="row"><h2>Acessos</h2>${M.role==='admin'?`<button class="btn" data-do="mem" ${ok()?'':'disabled'}>Convidar</button>`:''}</div><div>${MS.map(m=>{const x=`<span class="av ${m.partner_id?'p'+m.partner_id:'pg'}">${esc((m.name[0]||'?').toUpperCase())}</span><span><b>${esc(m.name)}</b><span class="muted">${esc(m.username)} · ${roleOf(m)}</span></span><span class="v">${m.active?'':'Bloqueado'}</span>`;return M.role==='admin'?`<button class="item" data-do="mem" data-id="${esc(m.user_id)}">${x}</button>`:`<div class="item">${x}</div>`}).join('')}${INV.map(m=>`<button class="item" data-do="conv" data-id="${esc(m.username)}"><span class="av ${m.partner_id?'p'+m.partner_id:'pg'}">${esc((m.name[0]||'?').toUpperCase())}</span><span><b>${esc(m.name)}</b><span class="muted">${esc(m.username)} · ${roleOf(m)}</span></span><span class="v">${Date.parse(m.expires_at)<Date.now()?'Convite vencido':'Convidado'}</span></button>`).join('')}</div><p class="muted">O zelador vê o calendário e as listas de comprar e arrumar. Despesas, acerto e outras anotações ficam só para os sócios.</p></section>
 <section><h2>Como funciona</h2><p>A reserva vai do dia de chegada ao dia de saída. Um sócio pode chegar no mesmo dia em que outro sai. Se as datas baterem, o aplicativo avisa, e vocês decidem.</p></section>
 ${aviso}${conta}`}};
/* avisos no celular */
let PU='';const enc=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''),dec=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const canPush=()=>'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window,isIOS=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
const PT={
 on:['Este aparelho recebe os avisos.','<button class="btn" data-do="poff">Desativar neste aparelho</button>'],
 off:['Ative em cada aparelho em que quiser receber.','<button class="btn main" data-do="pon">Ativar avisos</button>'],
 denied:['Os avisos estão bloqueados. Libere as notificações deste aplicativo nos ajustes do celular ou do navegador e abra de novo.',''],
 ios:['No iPhone, os avisos só funcionam com o aplicativo na Tela de Início (iOS 16.4 ou mais novo). No Safari, toque em Compartilhar e em Adicionar à Tela de Início. Depois abra por lá, entre e ative os avisos aqui.',''],
 no:['Este navegador não recebe avisos.','']};
const pushBox=()=>PU?`<section><h2>Avisos no celular</h2><p>${socio()?'Nova reserva ou cancelamento, nova despesa e novos itens para comprar ou arrumar.':'Nova reserva ou cancelamento e novos itens para comprar ou arrumar.'}</p><p class="muted">${PT[PU][0]}</p>${PT[PU][1]?`<div>${PT[PU][1]}</div>`:''}</section>`:'';
const savePush=async s=>{const j=s.toJSON();chk(await sb.rpc('save_push',{p_endpoint:s.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth}))};
const reg=async()=>{await navigator.serviceWorker.register('sw.js');return navigator.serviceWorker.ready};
/* o aparelho pode trocar de chave ou de dono: ao abrir, confirma a inscrição de quem já ativou */
async function pushInit(){try{
  if(!canPush())PU=isIOS()?'ios':'no';else if(Notification.permission==='denied')PU='denied';
  else{const g=await navigator.serviceWorker.getRegistration();let s=await g?.pushManager.getSubscription();const mine=localStorage.avisos===M.user_id;
   if(mine&&Notification.permission==='granted'){s||=await(await reg()).pushManager.subscribe(pushOpt());await savePush(s);PU='on'}else PU='off'}
 }catch{PU=localStorage.avisos===M?.user_id?'on':'off'}if(M)render()}
const pushOpt=()=>({userVisibleOnly:true,applicationServerKey:dec(CASA.push)});
async function pushOff(){const g=canPush()&&await navigator.serviceWorker.getRegistration(),s=await g?.pushManager?.getSubscription();delete localStorage.avisos;if(!s)return;await s.unsubscribe();await sb.rpc('drop_push',{p_endpoint:s.endpoint})}
const shift=n=>{const[y,m]=ym.split('-').map(Number),d=new Date(Date.UTC(y,m-1+n,1));return d.toISOString().slice(0,7)};
const TABS=()=>socio()?Object.keys(V):['calendario','notas','casa'];
function render(){if(!M)return;const af=document.activeElement?.dataset||{},fd=af.do,fi=af.id;const h=location.hash.slice(1);tab=TABS().includes(h)?h:'calendario';$('house').textContent=S.house;$('view').innerHTML=V[tab]();$('nav').hidden=false;$('casa-l').textContent=socio()?'Casa':'Conta';document.querySelectorAll('nav a').forEach(a=>a.hidden=!TABS().includes(a.hash.slice(1)));document.querySelectorAll('nav a').forEach(a=>a.hash==='#'+tab?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));if(fd&&fi&&!F)[...document.querySelectorAll('#view [data-do]')].find(x=>x.dataset.do===fd&&x.dataset.id===fi)?.focus({preventScroll:true})}

/* formulários */
const radios=(k,opts,v,type='radio')=>`<div class="chips">${opts.map(([x,l])=>`<label><input type="${type}" id="f-${k}-${x}" name="${k}" value="${x}" ${(type==='radio'?v===x:v.includes(x))?'checked':''}><span>${esc(l)}</span></label>`).join('')}</div>`;
const opt=()=>K.filter(k=>A.includes(k)||F.keep.includes(k)),who=()=>opt().map(k=>[k,name(k)]);
const fld=(k,l,a='')=>`<label class="f">${l}<input id="f-${k}" name="${k}" value="${esc(F.v[k])}" autocomplete="off" ${a}></label>`;
const foot=(del)=>`<p id="live" class="note"></p><p id="err" class="warn" role="alert"></p><div class="row">${del?'<button type="button" class="btn" data-do="del">Excluir</button>':'<button type="button" class="btn" data-do="close">Cancelar</button>'}<button class="btn main" id="save">Salvar</button></div>`;
const head=t=>`<div class="row"><h2 id="dt">${t}</h2><button type="button" class="ic" data-do="close" aria-label="Fechar">×</button></div>`;
const D={
res:()=>head(F.id?'Editar reserva':'Nova reserva')+`<fieldset class="f"><legend>Quem vai</legend>${radios('who',who(),F.v.who)}</fieldset><div class="two">${fld('from','Chegada','type="date" required')}${fld('to','Saída','type="date" required')}</div>${fld('note','Observação (opcional)','maxlength="120"')}`+foot(F.id),
exp:()=>head(F.id?'Editar despesa':'Lançar despesa')+`<label class="photo" id="ph"><span id="pht">${F.v.receipt?'Trocar a foto do recibo':'Fotografar ou escolher recibo'}</span><input type="file" id="f-foto" accept="image/*"></label>${F.v.receipt?`<p><button type="button" class="btn" data-do="rec">Ver recibo guardado</button></p>`:''}<p class="note" id="scan" role="status"></p>${fld('val','Valor (R$)','inputmode="decimal" placeholder="0,00" required')}${fld('desc','Descrição','maxlength="80" required')}<div class="two">${fld('date','Data','type="date" required')}<label class="f">Categoria<select id="f-cat" name="cat">${CAT.map(c=>`<option ${c===F.v.cat?'selected':''}>${c}</option>`).join('')}</select></label></div><fieldset class="f"><legend>Quem pagou</legend>${radios('paid',who(),F.v.paid)}</fieldset><fieldset class="f"><legend>Como dividir</legend>${radios('mode',[['rule',S.mode==='pct'?'Regra da casa':'Partes iguais'],['some','Só entre alguns'],['vals','Valores']],F.v.mode)}</fieldset><div id="sb"></div>`+foot(F.id),
pay:()=>head(F.id?'Editar pagamento':'Registrar pagamento')+`<fieldset class="f"><legend>Quem pagou</legend>${radios('from',who(),F.v.from)}</fieldset><fieldset class="f"><legend>Quem recebeu</legend>${radios('to',who(),F.v.to)}</fieldset><div class="two">${fld('val','Valor (R$)','inputmode="decimal" placeholder="0,00" required')}${fld('date','Data','type="date" required')}</div>`+foot(F.id),
note:()=>head(F.id?'Editar anotação':'Nova anotação')+`<fieldset class="f"><legend>Tipo</legend>${radios('kind',NKS(),F.v.kind)}</fieldset><label class="f">O que anotar<textarea id="f-text" name="text" maxlength="2000">${esc(F.v.text)}</textarea></label><div id="sb"></div>`+foot(F.id),
mem:()=>{const s=F.id===M.user_id;return head(F.id?'Editar acesso':'Convidar')+fld('name','Nome','maxlength="40" required')+(F.id?`<p class="note">Usuário: ${esc(F.v.username)}</p>`:fld('username','Usuário','maxlength="30" autocapitalize="none" spellcheck="false" required'))+(s?'':`<fieldset class="f"><legend>Perfil</legend>${radios('role',[['socio','Sócio'],['zelador','Zelador'],["admin","Administrador"]],F.v.role)}</fieldset>`)+'<div id="sb"></div>'+(s?'':F.id?fld('password','Nova senha (só se quiser trocar)','maxlength="72" autocapitalize="none" spellcheck="false"'):'<p class="note">Vou gerar um link de uso único para você enviar. A própria pessoa escolhe a senha.</p>')+(F.id&&!s?`<fieldset class="f"><legend>Situação</legend>${radios('active',[['1','Liberado'],['0','Bloqueado']],F.v.active)}</fieldset>`:'')+foot()},
link:()=>head('Convite pronto')+`<p>Envie este link só para ${esc(F.v.name)}, em conversa particular. Ele serve uma vez, vale 30 dias e não aparece de novo.</p><p class="debt" style="overflow-wrap:anywhere;user-select:all">${esc(F.v.link)}</p><p id="live" class="note"></p><p id="err" class="warn" role="alert"></p><div class="row"><button type="button" class="btn" data-do="copy">Copiar link</button><button type="button" class="btn main" data-do="share">Enviar</button></div>`,
conv:()=>head('Convite de '+esc(F.v.name))+`<p>${esc(F.v.name)} ainda não fez o primeiro acesso. Usuário: ${esc(F.v.username)}. Perfil: ${roleOf(F.v)}. Vale até ${brl4(F.v.expires_at.slice(0,10))}.</p><p class="note">Um novo link cancela o anterior e também a senha inicial, se houver.</p><p id="live" class="note"></p><p id="err" class="warn" role="alert"></p><div class="row"><button type="button" class="btn" data-do="uninv">Cancelar convite</button><button type="button" class="btn main" data-do="reinv">Gerar novo link</button></div>`,
pw:()=>head('Trocar senha')+['p1','p2'].map((k,i)=>`<label class="f">${i?'Repita a nova senha':'Nova senha (mínimo de 8 caracteres)'}<input id="f-${k}" name="${k}" type="password" autocomplete="new-password" maxlength="72"></label>`).join('')+foot(),
set:()=>head('Sócios e rateio')+fld('house','Nome da casa','maxlength="40" required')+'<div id="pp" class="f"></div>'+`<fieldset class="f"><legend>Regra de rateio</legend>${radios('mode',[['equal','Partes iguais'],['pct','Percentual']],F.v.mode)}</fieldset>`+foot()};
const drawP=()=>{const v=F.v,t=v.mode==='pct';$('pp').innerHTML=v.ppl.map((k,i)=>`<div class="ps${t?' pct':''}">${fld('n'+k,'Sócio '+(i+1),'maxlength="24" placeholder="Nome"')}${t?fld('p'+k,'%','inputmode="decimal"'):''}<button type="button" class="ic" data-do="rmp" data-k="${k}" aria-label="Remover sócio ${i+1}" ${v.ppl.length<3?'disabled':''}>×</button></div>`).join('')+(IDS.some(k=>!K.includes(k)&&!v.ppl.includes(k))?'<div><button type="button" class="btn" data-do="addp">Adicionar sócio</button></div>':'')+K.filter(k=>!v.ppl.includes(k)&&used(k)).map(k=>`<div class="row"><span class="note">${esc(name(k))} fica fora das novas divisões. O histórico e o saldo continuam.</span><button type="button" class="btn" data-do="back" data-k="${k}">Reativar</button></div>`).join('')};
function sub(){if(F.kind==='set')return drawP();const b=$('sb');if(!b)return;const v=F.v;if(F.kind==='note')return notePics();if(F.kind==='mem'){b.innerHTML=v.role==='zelador'?'':`<label class="f">Sócio correspondente<select id="f-partner_id" name="partner_id"><option value="">Nenhum</option>${A.map(k=>`<option value="${k}" ${k===v.partner_id?'selected':''}>${esc(name(k))}</option>`).join('')}</select></label>`;return}
 b.innerHTML=F.kind==='exp'?(v.mode==='some'?`<fieldset class="f"><legend>Dividir igualmente entre</legend>${radios('some',who(),v.some,'checkbox')}</fieldset>`:v.mode==='vals'?opt().map(k=>fld('v'+k,'Parte de '+esc(name(k)),'inputmode="decimal" placeholder="0,00"')).join(''):F.id&&K.some(k=>(+F.w[k]||0)!==(rule()[k]||0))?'<p class="note">Esta despesa usa a divisão da época em que foi lançada.</p><button type="button" class="btn" data-do="rerule">Usar a divisão atual</button>':''):''}
const MAXP=6;
function notePics(){const v=F.v,b=$('sb'),n=v.photos.length+pics.length;if(v.kind!=='fix'&&!n){b.innerHTML='';return}
 const one=(src,k,i)=>`<span><button type="button" data-do="zoom" data-src="${esc(src)}" aria-label="Ampliar foto" style="all:unset;display:block;width:100%;height:100%;cursor:pointer"><img src="${esc(src)}" alt="Foto anexada"></button><button type="button" class="rm" data-do="rmpic" data-k="${k}" data-n="${i}" aria-label="Remover foto"><i>×</i></button></span>`;
 b.innerHTML=`<div class="f">${n?`<div class="th" style="gap:14px;padding:6px 0">${v.photos.map((x,i)=>one(link(x),'old',i)).join('')}${pics.map((x,i)=>one(x.url,'new',i)).join('')}</div>`:''}${n<MAXP?`<label class="photo"><span>${prep?'Preparando a foto…':n?'Adicionar outra foto':'Fotografar ou escolher fotos'}</span><input type="file" id="f-fotos" accept="image/*" multiple></label>`:''}</div>`}
const pc=s=>Math.round(parseFloat(String(s).replace(',','.'))*100)||0;
function parts(){const v=F.v,c=cents(v.val);if(v.mode==='vals')return Object.fromEntries(K.map(k=>[k,cents(v['v'+k])]));return split(c,v.mode==='some'?Object.fromEntries(K.map(k=>[k,v.some.includes(k)?1:0])):F.w,v.paid)}
function live(){const L=$('live'),v=F.v;let t='';$('err').textContent='';
 if(F.kind==='res'){if(isD(v.from)&&isD(v.to)&&v.to>v.from){const c=clash(v.from,v.to,F.id);t=pl(dn(v.to)-dn(v.from),'noite');if(c.length)$('err').textContent='Bate com a reserva de '+c.map(r=>`${name(r.who)} (${br(r.from)} a ${br(r.to)})`).join(' e ')+'.';$('save').textContent=c.length?'Salvar mesmo assim':'Salvar'}}
 if(F.kind==='exp'){const c=cents(v.val);if(c){const p=parts();t=K.map(k=>name(k)+': '+brl(p[k])).join(' · ');const d=c-K.reduce((s,k)=>s+p[k],0);if(v.mode==='vals'&&d)t+=d>0?` · falta distribuir ${brl(d)}`:` · passou ${brl(-d)}`;const q=E.find(e=>e.id!==F.id&&e.cents===c&&e.date===v.date);if(q)$('err').textContent=`Atenção: já existe uma despesa deste valor nesta data (${q.desc}).`}}
 if(F.kind==='note'&&!F.id&&v.kind!=='etc'&&!pics.length)t='Para anotar vários itens, escreva um por linha.';
 if(F.kind==='set'&&v.mode==='pct')t='Soma: '+(v.ppl.reduce((s,k)=>s+pc(v['p'+k]),0)/100).toLocaleString('pt-BR')+'%';
 L.textContent=t}
function open(kind,id,v,w){F={kind,id:id||'',v,w:w||rule(),keep:[v.who,v.paid,v.from,v.to,...(id&&v.some||[])].filter(k=>K.includes(k))};photo=null;pics=[];show()}
function show(){$('dlg').innerHTML='<form id="fm" novalidate>'+D[F.kind]()+'</form>';sub();live();if(!$('dlg').open)$('dlg').showModal()}
function close(){F=null;photo=null;pics=[];if($('dlg').open)$('dlg').close()}
$('dlg').addEventListener('close',()=>{F=null;photo=null;pics=[]});
$('dlg').addEventListener('input',e=>{const t=e.target,k=t.name;if(!F||!k)return;
 if(t.type==='checkbox')F.v[k]=[...document.querySelectorAll(`[name=${k}]:checked`)].map(x=>x.value);else F.v[k]=t.value;
 if(F.kind==='res'&&k==='from'&&isD(t.value)&&!(F.v.to>t.value)){F.v.to=iso(dn(t.value)+2);$('f-to').value=F.v.to}
 if(k==='mode'||k==='kind'||k==='role')sub();live()});

const ERR={'42501':'Seu acesso não permite essa alteração.','23503':'Esse sócio está em uso. Atualize a página e tente de novo.','23514':'Algum valor não foi aceito. Confira os campos.'};
const errT=e=>e?.show||ERR[e?.code]||'Não consegui salvar. Confira a internet e tente de novo.';
const chk=({data,error})=>{if(error)throw error;return data};
async function fn(body){const{data,error}=await sb.functions.invoke('acessos',{body});if(error){let m;try{m=(await error.context.json()).error}catch{}throw{show:m||'Não consegui falar com o servidor. Tente de novo.'}}return data}
const linkOf=(m,code)=>open('link','',{name:m.name,link:location.origin+location.pathname+'#convite='+code});
async function put(t,row){chk(await sb.from(t).upsert(row));await load(t).catch(()=>{})}
async function up(bucket,blob){const id=crypto.randomUUID()+'.jpg';chk(await sb.storage.from(bucket).upload(id,blob,{contentType:'image/jpeg'}));return id}
$('dlg').addEventListener('submit',async e=>{e.preventDefault();if(!F||busy||F.kind==='link'||F.kind==='conv')return;const v=F.v,bad=t=>{$('err').textContent=t};
 if(!ok())return bad('Os dados ainda não carregaram. Tente em alguns segundos.');
 let d;
 if(F.kind==='res'){if(!K.includes(v.who))return bad('Escolha quem vai.');if(!isD(v.from)||!isD(v.to))return bad('Informe chegada e saída.');if(v.to<=v.from)return bad('A saída precisa ser depois da chegada.');d={who:v.who,from:v.from,to:v.to,note:v.note.trim()}}
 if(F.kind==='exp'){const c=cents(v.val),desc=v.desc.trim();if(!c)return bad('Informe o valor.');if(!desc)return bad('Informe a descrição.');if(!isD(v.date))return bad('Informe a data.');if(!K.includes(v.paid))return bad('Escolha quem pagou.');if(v.mode==='some'&&!v.some.length)return bad('Escolha quem entra na divisão.');const p=parts();if(K.reduce((s,k)=>s+p[k],0)!==c)return bad('A soma das partes precisa ser igual ao valor.');d={cents:c,desc,date:v.date,cat:v.cat,paid:v.paid,mode:v.mode,split:p,w:F.w,receipt:v.receipt||''}}
 if(F.kind==='pay'){const c=cents(v.val);if(!K.includes(v.from)||!K.includes(v.to))return bad('Escolha quem pagou e quem recebeu.');if(v.from===v.to)return bad('Quem pagou e quem recebeu precisam ser pessoas diferentes.');if(!c)return bad('Informe o valor.');if(!isD(v.date))return bad('Informe a data.');d={from:v.from,to:v.to,cents:c,date:v.date}}
 if(F.kind==='set'){if(!v.house.trim()||v.ppl.some(k=>!v['n'+k].trim()))return bad('Preencha todos os nomes.');const low=v.ppl.map(k=>v['n'+k].trim().toLowerCase());if(new Set(low).size<low.length)return bad('Há dois sócios com o mesmo nome.');const pct=v.mode==='pct'?Object.fromEntries(v.ppl.map(k=>[k,pc(v['p'+k])/100])):(o=>{v.ppl.forEach(k=>o[k]/=100);return o})(Object.fromEntries(v.ppl.map((k,i)=>[k,Math.floor(1e4/v.ppl.length)+(i<1e4%v.ppl.length?1:0)])));if(v.mode==='pct'&&(v.ppl.reduce((s,k)=>s+pc(v['p'+k]),0)!==1e4||v.ppl.some(k=>pct[k]<0)))return bad('Os percentuais precisam somar 100%.');d={house:v.house.trim(),people:[...v.ppl.map(id=>({id,name:v['n'+id].trim()})),...K.filter(k=>!v.ppl.includes(k)&&used(k)).map(id=>({id,name:name(id),off:true}))],mode:v.mode,pct}}
 if(F.kind==='note'){const x=v.text.trim();if(!x)return bad('Escreva a anotação.');if(prep)return bad('A foto ainda está sendo preparada. Espere um instante.');d={photos:v.photos,kind:v.kind,text:x,done:!!v.done,at:v.at||Date.now()}}
 if(F.kind==='mem'){if(!v.name.trim())return bad('Informe o nome.');if(!F.id&&!/^[a-z0-9._-]{3,30}$/.test(user(v.username)))return bad('O usuário precisa ter de 3 a 30 letras, números, ponto, hífen ou sublinhado.');if(v.password&&v.password.length<8)return bad('A senha precisa ter pelo menos 8 caracteres.');d={name:v.name.trim(),role:v.role,partner_id:v.partner_id,...(F.id?{action:'update',user_id:F.id,password:v.password,active:v.active==='1'}:{action:'invite_new',username:user(v.username)})}}
 if(F.kind==='pw'){if((v.p1||'').length<8)return bad('A senha precisa ter pelo menos 8 caracteres.');if(v.p1!==v.p2)return bad('As duas senhas estão diferentes.');d={password:v.p1}}
 busy=true;$('save').disabled=true;$('save').textContent='Salvando…';const f=F;
 try{
  if(f.kind==='exp'&&photo){d.receipt=f.v.receipt=await up('recibos',photo);photo=null}
  if(f.kind==='note'){while(pics.length){const id=await up('notas',pics[0].b);URLS.set(id,{url:pics[0].url,t:Date.now()});f.v.photos=[...f.v.photos,id];pics=pics.slice(1)}d.photos=f.v.photos}
  /* um item por linha, todos na mesma gravação: ou entram todos, ou nenhum */
  const many=f.kind==='note'&&!f.id&&d.kind!=='etc'&&!d.photos.length?d.text.split('\n').map(x=>x.trim()).filter(Boolean):[];
  if(f.kind==='set'){chk(await sb.rpc('save_house',{p_house:d.house,p_mode:d.mode,p_pct:d.pct,p_people:d.people}));await load('house').catch(()=>{})}
  else if(f.kind==='mem'){const r=await fn(d);await load('members').catch(()=>{});if(r.code){render();if(F===f)linkOf(d,r.code);return}}
  else if(f.kind==='pw'){const{error}=await sb.auth.updateUser(d);if(error)throw{show:error.code==='same_password'?'A nova senha é igual à atual.':error.code==='weak_password'?'Senha fraca. Escolha outra.':'Não consegui trocar a senha. Saia, entre de novo e tente outra vez.'}}
  else if(many.length>1)await put('notes',many.map((text,i)=>({id:crypto.randomUUID(),...d,text,at:d.at+i})));
  else{f.id||=crypto.randomUUID();await put(TB[f.kind],{id:f.id,...d})}
  if(F===f)close();if(d.date&&f.kind==='exp')ym=d.date.slice(0,7);if(f.kind==='res')ym=d.from.slice(0,7);render();toast('Salvo.')
 }catch(x){if(F===f){if(f.kind==='note')sub();bad(pics.length?'Não consegui guardar a foto. Tente de novo ou remova a foto para salvar sem ela.':photo?'Não consegui guardar a foto. Tente de novo ou remova a foto para salvar sem ela.':errT(x));if(photo)$('scan').innerHTML='<button type="button" class="btn" data-do="nofoto">Remover foto</button>'}}
 finally{busy=false;if($('save')){$('save').disabled=false;$('save').textContent='Salvar'}}});

/* foto do recibo */
async function shrink(file){const u=URL.createObjectURL(file);try{const i=new Image;i.src=u;await i.decode();const s=Math.min(1,1800/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=Math.round(i.naturalWidth*s);c.height=Math.round(i.naturalHeight*s);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(i,0,0,c.width,c.height);return await new Promise((r,j)=>c.toBlob(b=>b?r(b):j(),'image/jpeg',.85))}finally{URL.revokeObjectURL(u)}}
$('dlg').addEventListener('change',async e=>{if(e.target.id!=='f-foto')return;const file=e.target.files[0],f=F;if(!file)return;const say=t=>{if(F===f&&$('scan'))$('scan').textContent=t};
 let b;try{b=await shrink(file)}catch{return say('Não consegui abrir essa imagem. Tente uma foto JPG ou PNG.')}
 if(F!==f)return;photo=b;const im=new Image;im.alt='Recibo escolhido';im.src=URL.createObjectURL(b);$('ph').querySelector('img')?.remove();$('ph').prepend(im);$('pht').textContent='Trocar a foto';
 say('Foto anexada. Preencha os campos abaixo.')});
$('dlg').addEventListener('change',async e=>{if(e.target.id!=='f-fotos')return;const f=F,fs=[...e.target.files].slice(0,MAXP-F.v.photos.length-pics.length),over=e.target.files.length>fs.length;let fail=0;prep++;sub();
 for(const x of fs){try{const b=await shrink(x);if(F!==f)break;pics=[...pics,{b,url:URL.createObjectURL(b)}]}catch{fail++}}
 prep--;if(F!==f)return;sub();live();if(fail)$('err').textContent='Não consegui abrir uma das imagens. Tente uma foto JPG ou PNG.';else if(over)$('err').textContent=`Cada anotação aceita até ${MAXP} fotos.`});
$('big').addEventListener('click',e=>{if(e.target===$('big'))$('big').close()});

let tt;function toast(t,undo){const o=$('toast');o.textContent=t;if(undo){const b=document.createElement('button');b.textContent='Desfazer';b.onclick=()=>{o.hidden=true;undo()};o.append(b)}o.hidden=false;clearTimeout(tt);tt=setTimeout(()=>o.hidden=true,undo?8000:2500)}
const each2=f=>Object.fromEntries(K.map(k=>['v'+k,f(k)]));
const ACT={
 mon:b=>{ym=shift(+b.dataset.n);render()},hoje:()=>{ym=today().slice(0,7);render()},close,
 zoom(b){$('big').querySelector('img').src=b.dataset.src;$('big').showModal()},unzoom(){$('big').close()},
 rmpic(b){const i=+b.dataset.n;if(b.dataset.k==='old')F.v.photos=F.v.photos.filter((_,j)=>j!==i);else pics=pics.filter((_,j)=>j!==i);sub();live()},
 nofoto(){photo=null;$('ph').querySelector('img')?.remove();$('scan').textContent='Foto removida.'},
 new(b){if(!ok()||!socio())return;const f=b.dataset.d||(ym>today().slice(0,7)?ym+'-01':today());open('res','',{who:eu(),from:f,to:iso(dn(f)+2),note:''})},
 res(b){const r=R.find(x=>x.id===b.dataset.id);r&&socio()&&open('res',r.id,{who:r.who,from:r.from,to:r.to,note:r.note||''})},
 exp(b){const e=E.find(x=>x.id===b.dataset.id);if(e)open('exp',e.id,{val:num(e.cents),desc:e.desc,date:e.date,cat:e.cat,paid:e.paid,mode:e.mode,some:K.filter(k=>e.split[k]),...each2(k=>num(e.split[k]||0)),receipt:e.receipt||''},e.w);
  else if(ok())open('exp','',{val:'',desc:'',date:today(),cat:'Outros',paid:eu(),mode:'rule',some:[...A],...each2(()=>''),receipt:''})},
 pay(b){const p=P.find(x=>x.id===b.dataset.id),q=b.dataset;if(p)open('pay',p.id,{from:p.from,to:p.to,val:num(p.cents),date:p.date});else open('pay','',{from:q.f||eu(),to:q.t||'',val:q.c?num(+q.c):'',date:today()})},
 note(b){const n=N.find(x=>x.id===b.dataset.id);if(n)open('note',n.id,{kind:n.kind,text:n.text,done:n.done,at:n.at,photos:Array.isArray(n.photos)?n.photos.map(String):[]});else if(ok()&&!b.dataset.id)open('note','',{kind:'buy',text:'',done:false,at:0,photos:[]})},
 async tick(b){const n=N.find(x=>x.id===b.dataset.id);if(!n||!ok()||busy)return;busy=true;try{chk(await sb.from('notes').update({done:!n.done}).eq('id',n.id));await load('notes')}catch(e){toast(errT(e))}finally{busy=false}},
 set(){const v={house:S.house,mode:S.mode,ppl:[...A]};K.forEach(k=>{v['n'+k]=name(k);v['p'+k]=String(+S.pct[k]||0).replace('.',',')});open('set','',v)},
 addp(){const v=F.v,k=IDS.find(k=>!K.includes(k)&&!v.ppl.includes(k));if(!k)return;v.ppl=[...v.ppl,k];v['n'+k]='';v['p'+k]='0';sub();live();$('f-n'+k).focus()},
 rmp(b){F.v.ppl=F.v.ppl.filter(k=>k!==b.dataset.k);sub();live()},
 back(b){F.v.ppl=[...F.v.ppl,b.dataset.k];sub();live()},
 rerule(){F.w=rule();sub();live()},
 async del(){if(busy||!F?.id||!ok())return;const f=F,t=TB[f.kind],old=raw[f.id];busy=true;try{const g=chk(await sb.from(t).delete().eq('id',f.id).select('id'));if(!g.length)throw{show:'Você só pode excluir o que você mesmo anotou. Marque como resolvido.'};close();load(t).catch(()=>{});toast('Excluído.',old&&(async()=>{try{await put(t,old)}catch(e){toast(errT(e))}}))}catch(e){$('err').textContent=errT(e)}finally{busy=false}},
 async rec(){const{data}=await sb.storage.from('recibos').createSignedUrl(F.v.receipt,3600);if(data)ACT.zoom({dataset:{src:data.signedUrl}});else $('err').textContent='Não consegui abrir o recibo.'},
 mem(b){if(M.role!=='admin'||!ok())return;const m=MS.find(x=>x.user_id===b.dataset.id);open('mem',m?.user_id,{name:m?.name||'',username:m?.username||'',role:m?.role||'zelador',partner_id:m?.partner_id||'',password:'',active:m&&!m.active?'0':'1'})},
 conv(b){const m=INV.find(x=>x.username===b.dataset.id);if(m&&ok())open('conv','',{...m})},
 async reinv(){if(busy)return;const f=F;busy=true;try{const r=await fn({action:'invite_new',...f.v});await load('members').catch(()=>{});if(F===f)linkOf(f.v,r.code)}catch(e){if(F===f)$('err').textContent=errT(e)}finally{busy=false}},
 async uninv(){if(busy)return;const f=F;busy=true;try{await fn({action:'invite_cancel',username:f.v.username});await load('members').catch(()=>{});if(F===f)close();toast('Convite cancelado.')}catch(e){if(F===f)$('err').textContent=errT(e)}finally{busy=false}},
 async copy(){try{await navigator.clipboard.writeText(F.v.link);$('live').textContent='Link copiado.'}catch{$('live').textContent='Toque no link e segure para copiar.'}},
 async share(){if(!navigator.share)return ACT.copy();try{await navigator.share({text:`${F.v.name}, este é o seu convite para o aplicativo ${S.house}: ${F.v.link}`})}catch(e){if(e.name!=='AbortError')ACT.copy()}},
 async pon(b){b.disabled=true;let s;try{if(await Notification.requestPermission()!=='granted'){PU=Notification.permission==='denied'?'denied':'off';return render()}
   const g=await reg();s=await g.pushManager.getSubscription();if(s&&enc(s.options.applicationServerKey)!==CASA.push){await s.unsubscribe();s=null}s||=await g.pushManager.subscribe(pushOpt());await savePush(s);localStorage.avisos=M.user_id;PU='on';render()
  }catch{render();return toast('Não consegui ativar os avisos. Tente de novo.')}
  const t=await sb.functions.invoke('avisos',{body:{action:'test',endpoint:s.endpoint}}).catch(()=>({}));toast(t.data?.sent?'Avisos ativados. Enviei um teste agora.':'Avisos ativados, mas o teste não saiu.')},
 async poff(b){b.disabled=true;try{await pushOff();toast('Avisos desativados neste aparelho.')}catch{toast('Não consegui falar com o servidor, mas este aparelho não mostra mais avisos.')}PU='off';render()},
 pw(){open('pw','',{p1:'',p2:''})},
 async sair(){await pushOff().catch(()=>{});await sb.auth.signOut({scope:'local'});location.hash='';location.reload()}};
document.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b&&!b.disabled)ACT[b.dataset.do](b)});
addEventListener('hashchange',()=>{if(M)render();else gate();scrollTo(0,0)});

const raw={};
/* só entra no cálculo o que tem formato válido */
const int=n=>Number.isInteger(n)&&n>0;
const pid=k=>IDS.includes(k);
const good={reservations:r=>pid(r.who)&&isD(r.from||'')&&isD(r.to||'')&&r.to>r.from,expenses:e=>pid(e.paid)&&int(e.cents)&&isD(e.date||'')&&e.split&&Object.keys(e.split).every(pid)&&Object.values(e.split).reduce((s,x)=>s+x,0)===e.cents,payments:p=>pid(p.from)&&pid(p.to)&&p.from!==p.to&&int(p.cents)&&isD(p.date||''),notes:n=>typeof n.text==='string'&&NK.some(x=>x[0]===n.kind)&&(!n.photos||Array.isArray(n.photos))};
const say=t=>$('status').textContent=t;
/* busca em páginas: o servidor devolve no máximo 1000 linhas por vez */
async function all(t){const o=[];for(let i=0;;i+=1000){const d=chk(await sb.from(t).select('*').order(t==='partners'?'pos':t==='members'?'created_at':'id').range(i,i+999));o.push(...d);if(d.length<1000)return o}}
/* se outra busca da mesma tabela começar no meio, espera a mais nova */
const seq={},cur={};
const load=t=>{if(['partners','house','rule'].includes(t))t='house';return cur[t]=fetchT(t)};
async function fetchT(t){
 const n=seq[t]=(seq[t]||0)+1;let set,k;
 if(t==='house'){const[p,h,r]=await Promise.all([all('partners'),sb.from('house').select('name').maybeSingle().then(chk),socio()?sb.from('rule').select('mode,pct').maybeSingle().then(chk):null]);k='s';set=()=>S={house:h?.name||DEF.house,people:p.length?p:DEF.people,mode:r?.mode==='pct'?'pct':'equal',pct:r?.pct||{}}}
 else if(t==='members'){const[m,i]=await Promise.all([all(t),M.role==='admin'?fn({action:'invite_list'}).then(x=>x.invites).catch(()=>INV):[]]);k='m';set=()=>{MS=m;INV=i||[]}}
 else{const l=(await all(t)).filter(good[t]);if(t==='notes')await sign(l.flatMap(x=>x.photos));k={reservations:'r',expenses:'e',payments:'p',notes:'n'}[t];
  set=()=>{l.forEach(x=>{const{created_by,created_at,author,...d}=x;raw[x.id]=d});if(k==='r')R=l;if(k==='e')E=l;if(k==='p')P=l;if(k==='n')N=l}}
 if(n!==seq[t])return cur[t];set();ready[k]=true;roster();render()}
async function sign(ids){const old=Date.now()-3e6,x=[...new Set(ids)].filter(i=>!(URLS.get(i)?.t>old));if(!x.length)return;const{data}=await sb.storage.from('notas').createSignedUrls(x,3600);data?.forEach(d=>d.signedUrl&&URLS.set(d.path,{url:d.signedUrl,t:Date.now()}))}
const TABLES=()=>socio()?['house','reservations','expenses','payments','notes','members']:['house','reservations','notes'];
async function sync(){if(!M)return;const slow=setTimeout(()=>say('A conexão está demorando. O que aparece pode estar desatualizado.'),10000);
 try{const{data,error}=await sb.from('members').select('*').eq('user_id',M.user_id).maybeSingle();if(error)throw error;if(!data?.active){M=null;await sb.auth.signOut({scope:'local'});return gate('Seu acesso está bloqueado. Fale com quem administra o aplicativo.')}
  if(data.role!==M.role)return location.reload();M=data;await Promise.all(TABLES().map(load));say('')}catch{say('Sem conexão com os dados. Vou tentar de novo quando você voltar ao aplicativo.')}finally{clearTimeout(slow)}}
const user=u=>u.normalize('NFD').replace(/[\u0300-\u036f\s]/g,'').toLowerCase(),mail=u=>user(u)+'@casa.example';
async function invite(code){say('Abrindo o convite…');$('nav').hidden=true;close();$('view').innerHTML='';let c;
 try{c=await fn({action:'invite',code})}catch(x){history.replaceState(null,'',location.pathname);return gate(x?.show)}
 say('');first(c,{code})}
// Primeiro acesso, por convite (code) ou por senha inicial (username e initial): a conta só nasce com a senha nova.
function first(c,key){$('view').innerHTML=`<form class="login" id="lg" novalidate><h2>Olá, ${esc(c.name)}</h2><p>Escolha uma senha só sua. Nas próximas vezes, entre com ela e com o seu usuário.</p><label class="f">Seu usuário<input id="l-user" autocomplete="username" readonly value="${esc(c.username)}"></label>${['Senha (mínimo de 8 caracteres)','Repita a senha'].map((l,i)=>`<label class="f">${l}<input id="l-p${i}" type="password" autocomplete="new-password" maxlength="72"></label>`).join('')}<p class="warn" id="l-err" role="alert"></p><button class="btn main" id="l-go">Criar senha e entrar</button></form>`;
 $('lg').addEventListener('submit',async e=>{e.preventDefault();const er=t=>$('l-err').textContent=t,p=$('l-p0').value,b=$('l-go');if(p.length<8)return er('A senha precisa ter pelo menos 8 caracteres.');if(p!==$('l-p1').value)return er('As senhas não são iguais.');b.disabled=true;er('');
  try{await fn({action:'invite',...key,password:p});history.replaceState(null,'',location.pathname);const{data,error}=await sb.auth.signInWithPassword({email:mail(c.username),password:p});if(error)return gate('Sua senha foi criada. Entre com ela e com o usuário '+c.username+'.');await enter(data.user.id)
  }catch(x){er(x?.show||'Não consegui criar a senha. Tente de novo.')}finally{b.disabled=false}})}
function gate(msg){const c=location.hash.match(/^#convite=([0-9a-f-]{20,60})$/);if(c&&!msg)return invite(c[1]);say('');$('nav').hidden=true;close();const s=location.hash==='#configurar';
 $('view').innerHTML=`<form class="login" id="lg" novalidate><h2>${s?'Primeiro acesso':'Entrar'}</h2>${s?'<label class="f">Código de configuração<input id="l-code" autocomplete="off" autocapitalize="none" spellcheck="false"></label><label class="f">Seu nome<input id="l-name" autocomplete="name" maxlength="40"></label>':''}<label class="f">Usuário<input id="l-user" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="30"></label><label class="f">Senha${s?' (mínimo de 8 caracteres)':''}<input id="l-pass" type="password" autocomplete="${s?'new':'current'}-password" maxlength="72"></label><p class="warn" id="l-err" role="alert"></p><button class="btn main" id="l-go">${s?'Criar meu acesso':'Entrar'}</button>${s?'':'<p class="note">Esqueceu a senha? Peça uma nova a quem administra o aplicativo.</p>'}</form>`;
 $('l-err').textContent=msg||'';
 $('lg').addEventListener('submit',async e=>{e.preventDefault();const er=t=>$('l-err').textContent=t,u=$('l-user').value,p=$('l-pass').value,b=$('l-go');if(!u.trim()||!p)return er('Informe usuário e senha.');b.disabled=true;er('');
  try{if(!s&&p.length<8){const key={username:user(u),initial:p};let c;try{c=await fn({action:'invite',...key})}catch(x){throw/servidor/.test(x?.show)?x:{show:'Usuário ou senha incorretos.'}}return first(c,key)}
   if(s){await fn({action:'setup',code:$('l-code').value.trim(),name:$('l-name').value,username:u,password:p});history.replaceState(null,'',location.pathname)}
   const{data,error}=await sb.auth.signInWithPassword({email:mail(u),password:p});if(error)throw{show:error.status===429?'Muitas tentativas. Espere alguns minutos.':error.code==='invalid_credentials'||error.status===400?'Usuário ou senha incorretos.':'Não consegui entrar. Confira a internet e tente de novo.'};await enter(data.user.id)
  }catch(x){er(x?.show||'Não consegui entrar. Tente de novo.')}finally{b.disabled=false}})}
async function enter(id){const{data,error}=await sb.from('members').select('*').eq('user_id',id).maybeSingle();if(error)throw error;
 if(!data?.active){await sb.auth.signOut({scope:'local'});return gate('Seu acesso está bloqueado. Fale com quem administra o aplicativo.')}
 M=data;say('Carregando os dados da casa…');render();const tm={};
 const ch=sb.channel('casa');['partners','house','rule','reservations','expenses','payments','notes'].filter(t=>socio()||['partners','house','reservations','notes'].includes(t)).forEach(t=>ch.on('postgres_changes',{event:'*',schema:'public',table:t},()=>{clearTimeout(tm[t]);tm[t]=setTimeout(()=>load(t).catch(()=>{}),250)}));ch.subscribe();
 await sync();pushInit()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});addEventListener('online',sync);
(async()=>{const{data}=await sb.auth.getSession();if(!data.session)return gate();try{await enter(data.session.user.id)}catch{say('Sem conexão. Abra de novo quando a internet voltar.');addEventListener('online',()=>location.reload())}})();
}
