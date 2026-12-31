'use strict';
if(top!==self)document.documentElement.remove();else{
const $=i=>document.getElementById(i),IDS=[...'abcdefghijkl'];
/* K: todos com histórico, inclusive quem saiu; A: sócios ativos */
let K=['a','b','c'],A=[...K];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const brl=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const num=c=>(c/100).toLocaleString('pt-BR',{minimumFractionDigits:2});
/* aceita 1.234,56, 1,234.56, 1234.5 e R$ 50; formato duvidoso vira 0 e a tela pede para conferir */
const cents=s=>{s=String(s??'').replace(/r\$|\s/gi,'');const m=/^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{0,2}))?$/.exec(s)||/^(\d+|\d{1,3}(?:,\d{3})+)\.(\d{1,2})$/.exec(s);if(!m)return 0;const n=+m[1].replace(/[.,]/g,'')*100+ +(m[2]||'').padEnd(2,'0');return n>0&&n<1e11?n:0};
const badV=t=>t.trim()?'Confira o valor. Exemplo: 1.234,56':'Informe o valor.';
const p2=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date;return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())};
const isD=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&iso(dn(s))===s;
const dn=s=>{const[y,m,d]=s.split('-');return Date.UTC(y,m-1,d)/864e5};
const iso=n=>new Date(n*864e5).toISOString().slice(0,10);
const br=s=>s.slice(8)+'/'+s.slice(5,7);
const loc=t=>{const d=new Date(t);return p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()};
const brl4=s=>br(s)+'/'+s.slice(0,4);
const MES=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const CAT=['Condomínio','Energia','Água','Internet','Limpeza','Manutenção','Impostos e taxas','Móveis e utensílios','Mercado','Outros'];
const WD=['domingo','segunda','terça','quarta','quinta','sexta','sábado'],wd=s=>WD[new Date(dn(s)*864e5).getUTCDay()];
const DEF={house:'Casa da Lagoa',people:['a','b','c'].map((id,i)=>({id,name:'Sócio '+(i+1)})),mode:'equal',juntos:[],pix:'',pct:{a:33.34,b:33.33,c:33.33}};

const sb=supabase.createClient(CASA.url,CASA.key),TB={res:'reservations',exp:'expenses',pay:'payments',note:'notes'};
let M=null,MS=[],INV=[],INVOK=true,CT={},UNTIL='',URLS=new Map(),S=DEF,R=[],E=[],P=[],N=[],ready={},F=null,photo=null,pics=[],prep=0,busy=false;
let FOTO={},tab='calendario',ym=today().slice(0,7);
const eu=()=>A.includes(M?.partner_id)?M.partner_id:'',socio=()=>M?.role==='admin'||M?.role==='socio';
const name=k=>S.people.find(p=>p.id===k)?.name||'Sócio';
const used=k=>R.some(r=>r.who===k)||P.some(p=>p.from===k||p.to===k)||E.some(e=>e.paid===k||e.split[k])||[...MS,...INV].some(m=>m.partner_id===k);
const roster=()=>{A=S.people.filter(p=>!p.off).map(p=>p.id);K=[...new Set([...S.people.map(p=>p.id),...R.map(r=>r.who),...P.flatMap(p=>[p.from,p.to]),...E.flatMap(e=>[e.paid,...Object.keys(e.split)])])]};
const each=f=>Object.fromEntries(K.map(k=>[k,f(k)]));
const ini=k=>{const w=name(k).trim().split(/\s+/);return((w[0]||'?')[0]+(w[1]?w[1][0]:'')).toUpperCase()};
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
/* sócios entre si (S.juntos) não devem nada um ao outro: a conta é feita par a par, só com quem está fora do grupo */
const J=()=>K.filter(k=>S.juntos.includes(k)),junto=(x,y)=>x!==y&&S.juntos.includes(x)&&S.juntos.includes(y),lista=l=>l.length>1?l.slice(0,-1).join(', ')+' e '+l.at(-1):l[0]||'';
const dividas=()=>{if(J().length<2)return settle(balance());const m={},ad=(x,y,c)=>{if(x!==y&&!junto(x,y))x<y?m[x+y]=(m[x+y]||0)+c:m[y+x]=(m[y+x]||0)-c};
 E.forEach(e=>K.forEach(k=>e.split[k]&&ad(k,e.paid,e.split[k])));P.forEach(p=>ad(p.from,p.to,-p.cents));
 return Object.entries(m).filter(([,c])=>c).map(([q,c])=>c>0?{from:q[0],to:q[1],cents:c}:{from:q[1],to:q[0],cents:-c}).sort((x,y)=>y.cents-x.cents)};
/* quem passa a dever a quem pagou, em palavras */
const efeito=(o,paid)=>{const l=K.filter(k=>k!==paid&&o[k]&&!junto(k,paid));return l.length?lista(l.map(k=>`${name(k)} deve ${brl(o[k])}`))+` a ${name(paid)}`:'ninguém deve nada por este gasto'};
const clash=(f,t,id)=>R.filter(r=>r.id!==id&&r.from<t&&f<r.to);

const hol=y=>{const a=y%19,b=y/100|0,c=y%100,h=(19*a+b-(b>>2)-(((b-((b+8)/25|0)+1)/3)|0)+15)%30,l=(32+2*(b%4)+2*(c>>2)-h-c%4)%7,m=(a+11*h+22*l)/451|0,n=h+l-7*m+114,e=dn(`${y}-${p2(n/31|0)}-${p2(n%31+1)}`);
 return{[y+'-01-01']:'Confraternização Universal',[iso(e-47)]:'Carnaval (ponto facultativo)',[iso(e-2)]:'Sexta-feira Santa',[y+'-04-21']:'Tiradentes',[y+'-05-01']:'Dia do Trabalho',[iso(e+60)]:'Corpus Christi (ponto facultativo)',[y+'-09-07']:'Independência',[y+'-10-12']:'Nossa Senhora Aparecida',[y+'-11-02']:'Finados',[y+'-11-15']:'Proclamação da República',[y+'-11-20']:'Consciência Negra',[y+'-12-25']:'Natal'}};

const NKS=()=>socio()?NK:NK.filter(x=>x[0]!=='etc');
const NK=[['buy','Comprar'],['fix','Arrumar'],['rmb','Reembolso'],['etc','Outras anotações']];
const link=x=>URLS.get(x)?.url||'';
const isPdf=x=>x.endsWith('.pdf');
/* três caminhos para anexar; "Tirar foto" só aparece em celular e tablet (estilo.css) */
const anexar=(id,m='')=>`<div class="anx">${[['-cam','Tirar foto','accept="image/*" capture="environment"','cam'],['','Escolher foto','accept="image/*" '+m,''],['-pdf','Anexar PDF','accept="application/pdf,.pdf" '+m,'']].map(([k,t,a,c])=>`<label class="photo ${c}"><span>${t}</span><input type="file" id="${id}${k}" ${a}></label>`).join('')}</div>`;
const thumbs=n=>n.photos?.length?`<div class="th">${n.photos.map((x,i)=>isPdf(x)?`<a href="${esc(link(x))}" target="_blank" rel="noopener" aria-label="Abrir PDF ${i+1}">PDF</a>`:`<button data-do="zoom" data-src="${esc(link(x))}" aria-label="Ampliar foto ${i+1}"><img src="${esc(link(x))}" alt="Foto ${i+1}" loading="lazy"></button>`).join('')}</div>`:'';
/* reembolso: gasto pago pelo zelador; SEL guarda as notas marcadas para reembolsar */
const SEL=new Set,pend=()=>N.filter(n=>n.kind==='rmb'&&!n.expense),soma=l=>l.reduce((s,n)=>s+n.cents,0),mexe=n=>!n.expense&&(socio()||n.created_by===M.user_id);
const pago=n=>`Reembolsado por ${name(n.paid_by)} em ${loc(n.paid_at)}`;
const rmbItem=n=>{const on=SEL.has(n.id),s=socio()&&!n.expense;return`<div class="nt rmb${s?'':' so'}">${s?`<button class="ck" role="checkbox" aria-checked="${on}" aria-label="Marcar para reembolsar: ${esc(n.text)}" data-do="sel" data-id="${esc(n.id)}" ${ok()?'':'disabled'}><i></i></button>`:''}<button class="tx" data-do="note" data-id="${esc(n.id)}"><b>${esc(n.text)}</b><span class="muted">${n.expense?esc(pago(n)):`${brl4(n.date)}${n.author?' · '+esc(n.author):''}${s?'':' · aguardando'}`}</span></button><span class="v">${brl(n.cents)}</span>${thumbs(n)}</div>`};
/* chave Pix: reconhece o tipo e guarda no formato que o banco aceita; [chave, como mostrar] ou null */
const cpfOk=d=>!/^(\d)\1+$/.test(d)&&[9,10].every(n=>{let t=0;for(let i=0;i<n;i++)t+=d[i]*(n+1-i);return t*10%11%10===+d[n]});
const pixDe=x=>{x=x.trim();const d=x.replace(/\D/g,''),so=/^\+?[\d.\-/() ]+$/.test(x);
 if(isMail(x))return[x.toLowerCase(),'E-mail '+x.toLowerCase()];if(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x))return[x.toLowerCase(),x.toLowerCase()];if(!so)return null;
 if(x[0]!=='+'&&d.length===11&&cpfOk(d))return[d,'CPF '+d.replace(/(...)(...)(...)(..)/,'$1.$2.$3-$4')];if(x[0]!=='+'&&d.length===14)return[d,'CNPJ '+d.replace(/(..)(...)(...)(....)(..)/,'$1.$2.$3/$4-$5')];
 const f=x[0]==='+'?d:d.length===11&&d[2]==='9'&&!x.includes('.')?'55'+d:'';return/^55\d{2}9\d{8}$/.test(f)?['+'+f,'Celular '+f.replace(/55(..)(.....)(....)/,'($1) $2-$3')]:null};
const pixBox=ed=>{const p=S.pix&&(pixDe(S.pix)?.[1]||S.pix),a=ed&&M.role==='admin'?`<button type="button" class="btn" data-do="pix" ${ok()?'':'disabled'}>${p?'Trocar':'Cadastrar'}</button>`:'';return p?`<div class="pix"><p><span class="muted">Pix do zelador</span><b class="any">${esc(p)}</b></p><div><button type="button" class="btn" data-do="cpix">Copiar</button>${a}</div></div>`:a&&ready.s?`<div class="pix"><p class="muted">Chave Pix do zelador ainda não cadastrada.</p><div>${a}</div></div>`:''};
const rmbSec=()=>{const l=pend().sort((a,b)=>a.date<b.date?-1:1),m=l.filter(n=>SEL.has(n.id)),so=socio(),pg=N.filter(n=>n.expense).sort((a,b)=>a.paid_at<b.paid_at?1:-1);return`<section><h2>${so?'Reembolsar ao zelador':'Reembolsos'}${l.length?` <small>${l.length}</small>`:''}</h2>${so?pixBox(1):''}${l.length?`<div class="list">${l.map(rmbItem).join('')}</div>`+(so?`<div class="row"><p class="muted">${m.length?`${pl(m.length,'nota')}, ${brl(soma(m))}`:`Total pendente: ${brl(soma(l))}. Marque as que vai pagar.`}</p><button class="btn${m.length?' main':''}" data-do="${m.length?'ree':'todas'}" ${ok()?'':'disabled'}>${m.length?'Reembolsar':'Marcar todas'}</button></div>`:`<p class="muted">Total a receber: ${brl(soma(l))}.</p>`):vaz('n',so?'Nenhum reembolso pendente.':'Pagou algo do seu bolso? Toque em Anotar e escolha Reembolso.')}${pg.length?`<p class="muted">Último reembolso: ${brl(pg[0].cents)}, ${esc(name(pg[0].paid_by))} em ${loc(pg[0].paid_at)}. Veja em Já resolvido.</p>`:''}</section>`};
const noteItem=n=>n.kind==='rmb'?rmbItem(n):`<div class="nt${n.done?' done':''}"><button class="ck" role="checkbox" aria-checked="${!!n.done}" aria-label="${esc(n.text)}" data-do="tick" data-id="${esc(n.id)}" ${ok()?'':'disabled'}><i></i></button><button class="tx" data-do="note" data-id="${esc(n.id)}"><b>${esc(n.text)}</b>${n.author?`<span class="muted">${esc(n.author)}</span>`:''}</button>${thumbs(n)}</div>`;
const nights=r=>dn(r.to)-dn(r.from),pl=(n,s)=>n+' '+s+(n===1?'':'s');
const resItem=r=>{const t=socio()?'button':'div';return`<${t} class="item res"${socio()?` data-do="res" data-id="${esc(r.id)}"`:''}><span class="fx p${r.who}"></span><span><b>${esc(name(r.who))}</b><span class="muted">${br(r.from)} a ${brl4(r.to)}${r.note?' · '+esc(r.note):''}</span>${clash(r.from,r.to,r.id).length?'<span class="warn">Datas em conflito</span>':''}</span><span class="v">${pl(nights(r),'noite')}</span></${t}>`};
/* antes de carregar, nunca dizer que está vazio */
const vaz=(k,t)=>`<p class="none">${[...k].every(x=>ready[x])?t:'Carregando…'}</p>`;
const mes=()=>{const[y,m]=ym.split('-').map(Number);return MES[m-1]+' de '+y};
const troca=()=>`<div class="mes"><h2>${mes()}</h2><div>${ym!==today().slice(0,7)?'<button class="btn" data-do="hoje">Voltar para hoje</button>':''}<button class="ic" data-do="mon" data-n="-1" aria-label="Mês anterior"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><button class="ic" data-do="mon" data-n="1" aria-label="Próximo mês"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div></div>`;
/* total de cada mês, seis por vez, com o mês escolhido em destaque; pagamentos entre sócios não entram */
const graf=()=>{if(!ready.e||!E.length)return'';const at=(m,n)=>{const[y,k]=m.split('-').map(Number);return new Date(Date.UTC(y,k-1+n,1)).toISOString().slice(0,7)},hj=today().slice(0,7),fim=ym>hj?ym:ym<at(hj,-5)?at(ym,5):hj;
 const l=[-5,-4,-3,-2,-1,0].map(n=>{const m=at(fim,n);return{m,v:E.reduce((s,e)=>s+(e.date.startsWith(m)?e.cents:0),0)}}),mx=Math.max(1,...l.map(x=>x.v));
 return`<section><h2>Total por mês</h2><div class="graf">${l.map(({m,v})=>{const[y,k]=m.split('-'),n=MES[k-1];return`<button data-do="ir" data-d="${m}" ${m===ym?'aria-current="true"':''} aria-label="${n} de ${y}, ${brl(v)}"><b>${Math.round(v/100).toLocaleString('pt-BR')}</b><u style="height:${v?Math.max(2,Math.round(v/mx*72)):0}px"></u><span>${n.slice(0,3).toLowerCase()}<small>${y}</small></span></button>`}).join('')}</div><p class="muted">Em reais, sem os centavos. Toque em um mês para abrir.</p></section>`};
/* a ação principal de cada tela fica na barra do topo */
const ACAO={calendario:['new','Reservar'],despesas:['exp','Lançar'],notas:['note','Anotar']},act=()=>{const x=ACAO[tab];return x&&(tab!=='calendario'||socio())?`<div class="act"><button class="btn main" data-do="${x[0]}" ${ok()?'':'disabled'}>${x[1]}</button></div>`:''};
const emDias=n=>n===1?'amanhã':`em ${n} dias`;
/* foto opcional; sem ela, a tela começa pelo calendário */
const fotoCasa=()=>S.foto&&FOTO.id===S.foto?`<img class="foto" src="${esc(FOTO.url)}" alt="Foto da casa">`:'';
/* quem está na casa e quem vem depois, em uma linha */
const agora=()=>{if(!ready.r||!ready.s)return'Carregando…';const t=today(),on=R.filter(r=>r.from<=t&&t<r.to),nx=R.filter(r=>r.from>t).sort((a,b)=>a.from<b.from?-1:1)[0],who=[...new Set(on.map(r=>name(r.who)))],ate=on.map(r=>r.to).sort().at(-1);
 return`Hoje: ${on.length?`${who.join(' e ')}, até ${wd(ate)}, ${br(ate)}`:'casa livre'}.${nx?` Próxima chegada: ${name(nx.who)}, ${wd(nx.from)}, ${br(nx.from)} (${emDias(dn(nx.from)-dn(t))}).`:''}`};
const TIT={calendario:'Calendário',despesas:'Despesas',acerto:'Acerto',notas:'Notas'},titulo=()=>TIT[tab]||(socio()?S.house:'Conta');
const ROLE={admin:'Sócio e administrador',socio:'Sócio',zelador:'Zelador'},roleOf=m=>m.role==='admin'&&!m.partner_id?'Administrador':ROLE[m.role];
const V={
calendario(){
 const[y]=ym.split('-').map(Number),first=dn(ym+'-01'),start=first-new Date(first*864e5).getUTCDay(),end=dn(shift(1)+'-01'),H={...hol(y-1),...hol(y),...hol(y+1)},t=today(),so=socio();let w='';
 for(let s=start;s<end;s+=7){
  const lanes=[],bars=R.filter(r=>dn(r.from)<s+7&&dn(r.to)>=s).sort((a,b)=>a.from<b.from?-1:a.from>b.from?1:0).map(r=>{
   const f=dn(r.from),e=dn(r.to),L=f<s,Rr=e>s+6,x=L?0:f-s+.5,z=Rr?7:e-s+.5;let i=lanes.findIndex(q=>q<=x);if(i<0)i=lanes.length;lanes[i]=z;const rot=z-x<1.2?z-x<.4?'':ini(r.who):name(r.who);
   const at=`class="bar p${r.who}${L?' l':''}${Rr?' r':''}${clash(r.from,r.to,r.id).length?' bad':''}${z-x<1.2?' curta':''}" style="left:calc(${x/7*100}% + 1px);width:calc(${(z-x)/7*100}% - 2px);top:${27+i*32}px" aria-label="Reserva de ${esc(name(r.who))}, ${br(r.from)} a ${br(r.to)}"`;
   return so?`<button ${at} data-do="res" data-id="${esc(r.id)}"><span>${esc(rot)}</span></button>`:`<div role="img" ${at}><span>${esc(rot)}</span></div>`}).join('');
  let d='';for(let i=s;i<s+7;i++){const q=iso(i),c=`day${q.slice(0,7)!==ym?' out':''}${H[q]?' hol':''}${q===t?' today':''}`;d+=so?`<button class="${c}" data-do="new" data-d="${q}" aria-label="Reservar a partir de ${br(q)}${H[q]?', '+H[q]:''}"><i>${+q.slice(8)}</i></button>`:`<div class="${c}"><i>${+q.slice(8)}</i></div>`}
  w+=`<div class="wk" style="height:${Math.max(62,31+lanes.length*32)}px">${d}${bars}</div>`}
 const hs=Object.keys(H).filter(q=>q.startsWith(ym)).map(q=>+q.slice(8)+' '+H[q]).join(', ');
 const nx=R.filter(r=>r.to>=t).sort((a,b)=>a.from<b.from?-1:1),yr=String(y),n=Object.fromEntries(K.map(k=>[k,R.filter(r=>r.who===k).reduce((s,r)=>s+Math.max(0,Math.min(dn(r.to),dn(y+1+'-01-01'))-Math.max(dn(r.from),dn(yr+'-01-01'))),0)]));
 return`${fotoCasa()}${pushNow()}<section class="cal"><p id="hoje">${esc(agora())}</p>${troca()}<div class="grade"><div class="wd">${['dom','seg','ter','qua','qui','sex','sáb'].map(d=>`<span>${d}</span>`).join('')}</div>${w}</div>
 ${hs?`<p class="muted">Feriados: ${hs}.</p>`:''}</section>
 <div class="cols"><section><h2>Próximas reservas</h2>${nx.length?'<div class="list">'+nx.map(resItem).join('')+'</div>':vaz('r','Nenhuma reserva futura.'+(so?' Toque no dia de chegada para fazer a primeira.':''))}</section>
 ${so?`<section><h2>Noites reservadas em ${y}</h2><table class="tab"><tbody>${K.filter(k=>A.includes(k)||n[k]).map(k=>`<tr><th scope="row"><span class="p p${k}"></span>${esc(name(k))}</th><td>${n[k]}</td></tr>`).join('')}</tbody></table></section>`:''}</div>`},
despesas(){
 const l=E.filter(e=>e.date.startsWith(ym)).sort((a,b)=>a.date<b.date?1:-1),c={};l.forEach(e=>c[e.cat]=(c[e.cat]||0)+e.cents);const cs=Object.entries(c).sort((a,b)=>b[1]-a[1]);
 const tt=l.reduce((s,e)=>s+e.cents,0);
 return`<section>${troca()}${ready.e?`<p class="tot"><b class="big">${brl(tt)}</b><span class="muted">em ${pl(l.length,'lançamento')}</span></p>`:''}</section>${graf()}<div class="cols"><section><h2>Lançamentos</h2>${l.length?'<div class="list">'+l.map(e=>`<button class="item tem" data-do="exp" data-id="${esc(e.id)}"><span class="dt">${br(e.date)}</span><span><b>${esc(e.desc)}</b><span class="muted">${esc(name(e.paid))} ${N.some(n=>n.expense===e.id)?'reembolsou o zelador':'pagou'}${e.receipt?' · com recibo':''}</span></span><span class="v">${brl(e.cents)}</span></button>`).join('')+'</div>':vaz('e','Nenhuma despesa neste mês.')}</section>
 ${cs.length?`<section><h2>Por categoria</h2><table class="tab"><tbody>${cs.map(([k,v])=>`<tr><th scope="row">${esc(k)}</th><td class="muted">${Math.round(v/tt*100)}%</td><td>${brl(v)}</td></tr>`).join('')}</tbody></table></section>`:''}</div>`},
acerto(){
 const s=dividas(),jj=J(),som=(l,f)=>l.reduce((t,x)=>f(x)?t+x.cents:t,0),ps=[...P].sort((x,y)=>x.date<y.date?1:-1),up=ready.e&&ready.p;
 return`${s.length&&up?`<section><h2>Quem paga quem</h2><div class="list">${s.map(x=>`<div class="debt"><p>${esc(name(x.from))} paga para ${esc(name(x.to))}</p><b>${brl(x.cents)}</b><button class="btn" data-do="pay" data-f="${x.from}" data-t="${x.to}" data-c="${x.cents}" ${ok()?'':'disabled'}>Registrar</button></div>`).join('')}</div></section>`:up?'<p>Contas acertadas. Ninguém deve nada.</p>':''}
 <div class="cols"><section><h2>Situação de cada um</h2>${up?`<table class="tab"><thead><tr><th scope="col">Em reais</th><th scope="col">Pagou</th><th scope="col">Recebe</th><th scope="col">Deve</th></tr></thead><tbody>${K.filter(k=>A.includes(k)||used(k)).map(k=>{const q=[som(s,x=>x.to===k),som(s,x=>x.from===k)];return`<tr><th scope="row">${esc(name(k))}${A.includes(k)?'':' (saiu)'}</th><td>${num(som(E,e=>e.paid===k))}</td>${q.map(v=>`<td>${v?`<b>${num(v)}</b>`:num(0)}</td>`).join('')}</tr>`}).join('')}</tbody></table>${jj.length>1?`<p class="muted">${esc(lista(jj.map(name)))} são sócios entre si: um não deve ao outro. Os demais pagam a parte deles direto a quem pagou a despesa.</p>`:''}`:vaz('ep','')}</section>
 <section><div class="row"><h2>Pagamentos feitos</h2><button class="btn" data-do="pay" ${ok()?'':'disabled'}>Adicionar</button></div>${ps.length?'<div class="list">'+ps.map(p=>`<button class="item tem" data-do="pay" data-id="${esc(p.id)}"><span class="dt">${br(p.date)}</span><span><b>${esc(name(p.from))} pagou ${esc(name(p.to))}</b><span class="muted">${p.date.slice(0,4)}${junto(p.from,p.to)?' · fora do acerto':''}</span></span><span class="v">${brl(p.cents)}</span></button>`).join('')+'</div>':vaz('p','Nenhum pagamento registrado.')}</section></div>`},
notas(){const o=[...N].sort((a,b)=>(a.at||0)-(b.at||0)),d=o.filter(n=>n.done);
 return`<div class="cols">${NKS().map(([k,l])=>{if(k==='rmb')return rmbSec();const x=o.filter(n=>n.kind===k&&!n.done);return x.length||k!=='etc'?`<section><h2>${l}${x.length?` <small>${x.length}</small>`:''}</h2>${x.length?'<div class="list">'+x.map(noteItem).join('')+'</div>':vaz('n',k==='buy'?'Nada para comprar.':'Nada para arrumar.')}</section>`:''}).join('')}</div>${d.length?`<details ${localStorage.feitas?'open':''}><summary>Já resolvido (${d.length})</summary><div class="list">${d.map(noteItem).join('')}</div></details>`:''}`},
casa(){const conta=`<section><h2>Sua conta</h2><div class="cartao">${CT[M.user_id]?`<p class="any">${esc(CT[M.user_id])}</p>`:''}${UNTIL?`<p class="muted">Este aparelho fica conectado até ${loc(UNTIL)}.</p>`:''}<div><button class="btn" data-do="sair">Sair deste aparelho</button></div></div></section>`,aviso=pushBox();if(!socio())return aviso+conta;
 /* o acesso nasce na primeira entrada da pessoa; quem só tem convite ainda não entrou */
 const adm=M.role==='admin',ent=m=>(m.active?adm?'Já entrou':'':'Bloqueado')+(adm?`<small>em ${loc(m.created_at)}</small>`:''),falta=m=>'Não entrou<small>'+(Date.parse(m.expires_at)<Date.now()?'convite vencido':'convite até '+loc(m.expires_at).slice(0,5))+'</small>';
 const resumo=!adm||!ok()?'':!INVOK?'Não consegui carregar os convites. Atualize a página para ver quem falta entrar.':INV.length?`${pl(MS.length,'pessoa')} já ${MS.length===1?'entrou':'entraram'}. ${INV.length===1?'Falta':'Faltam'} ${INV.map(m=>esc(m.name)).join(', ').replace(/, ([^,]*)$/,' e $1')}.`:'Todos já fizeram o primeiro acesso.';
 const quem=(m,v)=>`<span><b>${esc(m.name)}</b><span class="muted">${roleOf(m)}</span></span><span class="v">${v}</span>`;
 return`<div class="cols"><section><div class="row"><h2>Sócios e rateio</h2><button class="btn" data-do="set" ${ok()?'':'disabled'}>Editar</button></div><div class="list">${A.map(k=>`<div class="item"><span><b>${esc(name(k))}</b></span><span class="v">${S.mode==='pct'?(+S.pct[k]||0).toLocaleString('pt-BR')+'%':'1/'+A.length}</span></div>`).join('')}</div><p class="muted">${S.mode==='pct'?'Cada um tem um percentual.':'Partes iguais.'} Mudar os sócios ou a regra vale só para novas despesas.${J().length>1?` ${esc(lista(J().map(name)))} não devem um ao outro no acerto.`:''}</p></section>
 <section><div class="row"><h2>Acessos</h2>${M.role==='admin'?`<button class="btn" data-do="mem" ${ok()?'':'disabled'}>Convidar</button>`:''}</div>${resumo?`<p class="muted">${resumo}</p>`:''}<div class="list">${MS.map(m=>M.role==='admin'?`<button class="item" data-do="mem" data-id="${esc(m.user_id)}">${quem(m,ent(m))}</button>`:`<div class="item">${quem(m,ent(m))}</div>`).join('')}${INV.map(m=>`<button class="item" data-do="conv" data-id="${esc(m.username)}">${quem(m,falta(m))}</button>`).join('')}</div><p class="muted">O zelador vê o calendário, as listas de comprar e arrumar e os reembolsos. Despesas, acerto e outras anotações ficam só para os sócios.</p></section>
 ${adm?`<section><h2>Foto da casa</h2>${fotoCasa()}<p class="muted">${S.foto?'Aparece no topo do calendário, só para quem entrou.':'Opcional. Aparece no topo do calendário, só para quem entrou.'}</p><div class="row ini"><button class="btn" data-do="foto" ${ok()?'':'disabled'}>${S.foto?'Trocar foto':'Escolher foto'}</button>${S.foto?`<button class="btn" data-do="semfoto" ${ok()?'':'disabled'}>Remover</button>`:''}</div></section>`:''}
 ${aviso}${conta}
 <section><h2>Como reservar</h2><p>A reserva vai do dia de chegada ao dia de saída. Um sócio pode chegar no mesmo dia em que outro sai. Se as datas baterem, o aplicativo avisa, e vocês decidem.</p></section></div>`}};
/* avisos no celular */
let PU='';const enc=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''),dec=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const canPush=()=>'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window,app=()=>navigator.standalone===true||matchMedia('(display-mode: standalone)').matches,isAnd=()=>/Android/.test(navigator.userAgent),isIOS=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
const PT={
 on:['Este aparelho recebe os avisos.','<button class="btn" data-do="poff">Desativar neste aparelho</button>'],
 off:['Ative em cada aparelho em que quiser receber.','<button class="btn main" data-do="pon">Ativar avisos</button>'],
 denied:['Os avisos estão bloqueados. Libere as notificações deste aplicativo nos ajustes do celular ou do navegador e abra de novo.',''],
 ios:['No iPhone, os avisos só funcionam com o aplicativo na Tela de Início e com o iOS 16.4 ou mais novo.','<a class="btn" href="#instalar">Ver como instalar</a>'],
 no:['Este navegador não recebe avisos.','']};
const pushBox=()=>PU?`<section><h2>Avisos no celular</h2><div class="cartao"><p>${socio()?'Reserva nova, alterada ou cancelada, nova despesa, novos itens para comprar ou arrumar e pedidos de reembolso. As reservas também chegam por e-mail.':'Reserva nova, alterada ou cancelada e novos itens para comprar ou arrumar. As reservas também chegam por e-mail.'}</p><p class="muted">${PT[PU][0]}</p>${PT[PU][1]?`<div>${PT[PU][1]}</div>`:''}</div></section>`:'';
/* quem abre pelo ícone vê o convite para ativar os avisos logo na primeira tela */
const pushNow=()=>PU==='off'&&app()&&!localStorage.avisoNao?`<section class="cartao"><h2>Receba as notificações</h2><p>${socio()?'Reservas, despesas e itens para comprar ou arrumar.':'Reservas e itens para comprar ou arrumar.'} Toque em Ativar avisos e depois em Permitir.</p><div class="row ini"><button class="btn main" data-do="pon">Ativar avisos</button><button class="btn" data-do="naoAviso">Agora não</button></div></section>`:'';
const savePush=async s=>{const j=s.toJSON();chk(await sb.rpc('save_push',{p_endpoint:s.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth}))};
const reg=async()=>{await navigator.serviceWorker.register('sw.js');return navigator.serviceWorker.ready};
/* o aparelho pode trocar de chave ou de dono: ao abrir, confirma a inscrição de quem já ativou */
async function pushInit(){try{
  if(!canPush())PU=isIOS()?'ios':'no';else if(Notification.permission==='denied')PU='denied';
  else{const g=await navigator.serviceWorker.getRegistration();let s=await g?.pushManager.getSubscription();const mine=localStorage.avisos===M.user_id;
   if(mine&&Notification.permission==='granted'){s||=await(await reg()).pushManager.subscribe(pushOpt());await savePush(s);PU='on'}else PU='off'}
 }catch{PU=localStorage.avisos===M?.user_id?'on':'off'}if(M)render()}
const pushOpt=()=>({userVisibleOnly:true,applicationServerKey:dec(CASA.push)});
async function pushOff(){const g=canPush()&&await navigator.serviceWorker.getRegistration(),s=await g?.pushManager?.getSubscription();delete localStorage.avisos;if(!s)return;try{await sb.rpc('drop_push',{p_endpoint:s.endpoint})}finally{await s.unsubscribe()}}
const shift=n=>{const[y,m]=ym.split('-').map(Number),d=new Date(Date.UTC(y,m-1+n,1));return d.toISOString().slice(0,7)};
const TABS=()=>socio()?Object.keys(V):['calendario','notas','casa'];
const key=b=>b?.dataset?.do?[b.dataset.do,b.dataset.id,b.dataset.d,b.dataset.n].join('|'):'';
let volta='';
function top_(){$('titulo').textContent=M?titulo():S.house;$('acao').innerHTML=M?act():'';document.body.className=M?'t-'+tab:'t-entrar'}
function render(){if(!M)return;const k=key(document.activeElement)||(!F&&volta);const h=location.hash.slice(1);tab=TABS().includes(h)?h:'calendario';top_();$('view').innerHTML=V[tab]();$('nav').hidden=false;$('casa-l').textContent=socio()?'Casa':'Conta';
 document.querySelectorAll('nav a').forEach(a=>{const n=a.hash.slice(1);a.hidden=!TABS().includes(n);n===tab?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current')});
 if(k&&!F){volta='';[...document.querySelectorAll('#view [data-do],#acao [data-do]')].find(x=>key(x)===k)?.focus({preventScroll:true})}}

/* formulários */
const radios=(k,opts,v,type='radio')=>`<div class="chips">${opts.map(([x,l])=>`<label><input type="${type}" id="f-${k}-${x}" name="${k}" value="${x}" ${(type==='radio'?v===x:v.includes(x))?'checked':''}><span>${esc(l)}</span></label>`).join('')}</div>`;
const opt=()=>{const b=F.kind==='pay'?balance():{};return K.filter(k=>A.includes(k)||F.keep.includes(k)||b[k])},who=()=>opt().map(k=>[k,name(k)]);
const fld=(k,l,a='')=>`<label class="f">${l}<input id="f-${k}" name="${k}" value="${esc(F.v[k])}" autocomplete="off" ${a}></label>`;
const foot=(del)=>`<p id="live" class="note"></p><p id="err" class="warn" role="alert"></p><div class="row">${del?'<button type="button" class="btn" data-do="del">Excluir</button>':'<button type="button" class="btn" data-do="close">Cancelar</button>'}<button class="btn main" id="save">Salvar</button></div>`;
const head=t=>`<div class="row"><h2 id="dt">${t}</h2><button type="button" class="ic" data-do="close" aria-label="Fechar"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
/* convite pronto para o WhatsApp, com o passo a passo; o endereço é o do próprio aplicativo */
const SITE=()=>location.origin+location.pathname;
const zap=(m,link,novo)=>'https://wa.me/?text='+encodeURIComponent(`Olá, ${m.name}! ${novo?'Este é o seu convite para o':'Este é o passo a passo do'} aplicativo ${S.house}.

1. Abra este link no celular${novo&&!m.email?' e informe o seu e-mail':''}:
${link}

2. Coloque o aplicativo na tela inicial.
iPhone, pelo Safari: toque em Compartilhar (se não aparecer, toque antes em •••) e em Adicionar à Tela de Início.
Android, pelo Chrome: toque no menu ⋮, em Adicionar à tela inicial ou Instalar app e em Instalar.

3. Abra pelo ícone novo e entre com o seu e-mail. Você recebe um código de 6 números, sem senha.

4. Toque em Ativar avisos e em Permitir para receber as notificações. No iPhone, precisa do iOS 16.4 ou mais novo.${novo?'\n\nO convite é só seu e vale 30 dias.':''}`);
const bZap=(m,link,novo,main)=>`<a class="btn${main?' main':''}" target="_blank" rel="noopener" href="${zap(m,link,novo)}">Enviar no WhatsApp</a>`,bMail='<button type="button" class="btn main" data-do="gmail">Enviar por e-mail</button>';
const D={
res:()=>head(F.id?'Editar reserva':'Nova reserva')+`<fieldset class="f"><legend>Quem vai</legend>${radios('who',who(),F.v.who)}</fieldset><div class="two">${fld('from','Chegada','type="date" required')}${fld('to','Saída','type="date" required')}</div>${fld('note','Observação (opcional)','maxlength="120"')}`+foot(F.id),
exp:()=>head(F.id?'Editar despesa':'Lançar despesa')+`<fieldset class="f"><legend>${F.v.receipt?'Trocar o recibo':'Recibo'}</legend><div class="th" id="ph"></div>${anexar('f-foto')}</fieldset>${F.v.receipt?`<p>${isPdf(F.v.receipt)?'<a class="btn" id="recl" target="_blank" rel="noopener">Abrir recibo em PDF</a>':'<button type="button" class="btn" data-do="rec">Ver recibo guardado</button>'}</p>`:''}<p class="note" id="scan" role="status"></p>${fld('val','Valor (R$)','inputmode="decimal" placeholder="0,00" required')}${fld('desc','Descrição','maxlength="80" required')}<div class="two">${fld('date','Data','type="date" required')}<label class="f">Categoria<select id="f-cat" name="cat">${CAT.map(c=>`<option ${c===F.v.cat?'selected':''}>${c}</option>`).join('')}</select></label></div><fieldset class="f"><legend>Quem pagou</legend>${radios('paid',who(),F.v.paid)}</fieldset><fieldset class="f"><legend>Como dividir</legend>${radios('mode',[['rule',S.mode==='pct'?'Regra da casa':'Partes iguais'],['some','Só entre alguns'],['vals','Valores']],F.v.mode)}</fieldset><div id="sb"></div>`+foot(F.id),
pay:()=>head(F.id?'Editar pagamento':'Registrar pagamento')+`<fieldset class="f"><legend>Quem pagou</legend>${radios('from',who(),F.v.from)}</fieldset><fieldset class="f"><legend>Quem recebeu</legend>${radios('to',who(),F.v.to)}</fieldset><div class="two">${fld('val','Valor (R$)','inputmode="decimal" placeholder="0,00" required')}${fld('date','Data','type="date" required')}</div>`+foot(F.id),
note:()=>head(F.id?'Editar anotação':'Nova anotação')+`<fieldset class="f"><legend>Tipo</legend>${radios('kind',NKS(),F.v.kind)}</fieldset><div id="rb"></div><label class="f"><span id="f-tl">O que anotar</span><textarea id="f-text" name="text" maxlength="2000">${esc(F.v.text)}</textarea></label><div id="sb"></div>`+foot(F.id),
mem:()=>{const me=F.id===M.user_id;return head(F.id?'Editar acesso':'Convidar')+fld('name','Nome','maxlength="40" required')+(F.id?`<p class="note">Primeiro acesso em ${loc(MS.find(m=>m.user_id===F.id)?.created_at)}.</p>`:'')+(me?`<p class="note any">E-mail: ${esc(F.v.email)}. Para trocar, peça a outro administrador.</p>`:fld('email',F.id?'E-mail':'E-mail (se deixar vazio, a pessoa informa)','type="email" inputmode="email" autocapitalize="none" spellcheck="false" maxlength="120"'))+(me?'':`<fieldset class="f"><legend>Perfil</legend>${radios('role',[['socio','Sócio'],['zelador','Zelador'],["admin","Administrador"]],F.v.role)}</fieldset>`)+'<div id="sb"></div>'+(F.id?(me?'':`<fieldset class="f"><legend>Situação</legend>${radios('active',[['1','Liberado'],['0','Bloqueado']],F.v.active)}</fieldset><div><button type="button" class="btn" data-do="drop">Desconectar os aparelhos</button><p class="note">Use se a pessoa perder o celular. Para voltar, ela entra com um novo código.</p></div>`)+(F.v.active==='1'?`<div class="f"><p>Passo a passo para instalar e receber notificações</p><div class="row ini"><button type="button" class="btn" data-do="gmail">Enviar por e-mail</button>${bZap({name:F.v.name},SITE()+'#instalar')}</div></div>`:''):'<p class="note">Vou gerar um convite de uso único, com o passo a passo para instalar no iPhone ou no Android. Você envia pelo WhatsApp ou por e-mail.</p>')+foot()},
ree:()=>{const l=pend().filter(n=>F.v.ids.includes(n.id));return head('Reembolsar ao zelador')+`<div class="list">${l.map(n=>`<div class="item liso"><span><b>${esc(n.text)}</b><span class="muted">${brl4(n.date)}</span></span><span class="v">${brl(n.cents)}</span></div>`).join('')}</div><p class="big">${brl(soma(l))}</p>${pixBox()}<fieldset class="f"><legend>Quem pagou ao zelador</legend>${radios('paid',A.map(k=>[k,name(k)]),F.v.paid)}</fieldset>`+foot().replace('>Salvar<','>Confirmar<')},
pix:()=>head('Pix do zelador')+fld('pix','Chave Pix','maxlength="80" autocapitalize="none" spellcheck="false" placeholder="CPF, celular, e-mail ou chave aleatória"')+'<p class="note">Só os sócios veem. Para remover, deixe em branco.</p>'+foot(),
ver:()=>{const n=F.v.n;return head('Reembolso')+`<p class="any">${esc(n.text)}</p><p class="big">${brl(n.cents)}</p><p class="muted">Compra em ${brl4(n.date)}${n.author?', lançada por '+esc(n.author):''}.</p>${thumbs(n)}<p>${n.expense?esc(pago(n))+'.'+(socio()?' O valor está nas despesas e no acerto.':''):'Aguardando o reembolso.'}</p><p id="live" class="note"></p><p id="err" class="warn" role="alert"></p>${n.expense&&socio()?'<div class="row"><button type="button" class="btn" data-do="desfaz">Desfazer reembolso</button></div><p class="note">Desfazer tira a despesa do acerto, e a nota volta a ficar pendente.</p>':''}`},
link:()=>head('Convite pronto')+`<p>Envie só para ${esc(F.v.name)}, em conversa particular. A mensagem já leva o passo a passo para instalar no iPhone e no Android. O link serve para um cadastro, vale 30 dias e não aparece de novo.</p><p class="cartao any" style="user-select:all">${esc(F.v.link)}</p><p id="live" class="note"></p><p id="err" class="warn" role="alert"></p><div class="row"><button type="button" class="btn" data-do="copy">Copiar link</button>${bZap(F.v,F.v.link,1,!F.v.email)}${F.v.email?bMail:''}</div>`,
conv:()=>head('Convite de '+esc(F.v.name))+`<p>${esc(F.v.name)} ainda não entrou. Perfil: ${roleOf(F.v)}. ${F.v.email?`E-mail: ${esc(F.v.email)}.`:'O e-mail será informado pela própria pessoa.'} O convite vale até ${loc(F.v.expires_at)}.</p>${convOk(F.v)?`<p>O convite já leva o passo a passo para instalar no iPhone e no Android.</p><div class="row ini">${bMail}${bZap(F.v,SITE()+'#instalar',1)}</div>`:''}<p id="live" class="note"></p><p id="err" class="warn" role="alert"></p><p class="note">Um novo link cancela o anterior.</p><div class="row"><button type="button" class="btn" data-do="uninv">Cancelar convite</button><button type="button" class="btn${convOk(F.v)?'':' main'}" data-do="reinv">Gerar novo link</button></div>`,
set:()=>head('Sócios e rateio')+fld('house','Nome da casa','maxlength="40" required')+'<div id="pp" class="f"></div>'+`<fieldset class="f"><legend>Regra de rateio</legend>${radios('mode',[['equal','Partes iguais'],['pct','Percentual']],F.v.mode)}</fieldset><fieldset class="f"><legend>Sócios entre si</legend>${radios('juntos',A.map(k=>[k,name(k)]),F.v.juntos,'checkbox')}<p class="note" style="font-weight:400">Marque quem não deve um ao outro. Os demais pagam a parte deles a quem pagou a despesa. Mudar aqui refaz o acerto inteiro.</p></fieldset>`+foot()};
const drawP=()=>{const v=F.v,t=v.mode==='pct';$('pp').innerHTML=v.ppl.map((k,i)=>`<div class="ps${t?' pct':''}">${fld('n'+k,'Sócio '+(i+1),'maxlength="24" placeholder="Nome"')}${t?fld('p'+k,'%','inputmode="decimal"'):''}<button type="button" class="ic" data-do="rmp" data-k="${k}" aria-label="Remover sócio ${i+1}" ${v.ppl.length<3?'disabled':''}>×</button></div>`).join('')+(IDS.some(k=>!K.includes(k)&&!v.ppl.includes(k))?'<div><button type="button" class="btn" data-do="addp">Adicionar sócio</button></div>':'')+K.filter(k=>!v.ppl.includes(k)&&used(k)).map(k=>`<div class="row"><span class="note">${esc(name(k))} fica fora das novas divisões. O histórico e o saldo continuam.</span><button type="button" class="btn" data-do="back" data-k="${k}">Reativar</button></div>`).join('')};
function sub(){if(F.kind==='set')return drawP();const b=$('sb');if(!b)return;const v=F.v;if(F.kind==='note'){const r=v.kind==='rmb';if(r!==!!$('f-val')){$('rb').innerHTML=r?`<div class="two">${fld('val','Valor (R$)','inputmode="decimal" placeholder="0,00" required')}${fld('date','Data da compra','type="date" required')}</div>`:'';$('f-tl').textContent=r?'O que foi comprado ou pago':'O que anotar'}return notePics()}if(F.kind==='mem'){b.innerHTML=v.role==='zelador'?'':`<label class="f">Sócio correspondente<select id="f-partner_id" name="partner_id"><option value="">Nenhum</option>${A.map(k=>`<option value="${k}" ${k===v.partner_id?'selected':''}>${esc(name(k))}</option>`).join('')}</select></label>`;return}
 b.innerHTML=F.kind==='exp'?(v.mode==='some'?`<fieldset class="f"><legend>Dividir igualmente entre</legend>${radios('some',who(),v.some,'checkbox')}</fieldset>`:v.mode==='vals'?opt().map(k=>fld('v'+k,'Parte de '+esc(name(k)),'inputmode="decimal" placeholder="0,00"')).join(''):F.id&&K.some(k=>(+F.w[k]||0)!==(rule()[k]||0))?'<p class="note">Esta despesa usa a divisão da época em que foi lançada.</p><button type="button" class="btn" data-do="rerule">Usar a divisão atual</button>':''):''}
const MAXP=6;
function notePics(){const v=F.v,b=$('sb'),n=v.photos.length+pics.length;if(v.kind==='etc'&&!n){b.innerHTML='';return}
 const one=(src,k,i,pdf)=>`<span>${pdf?(k==='old'?`<a href="${esc(src)}" target="_blank" rel="noopener" aria-label="Abrir PDF">PDF</a>`:'<b class="pdf">PDF</b>'):`<button type="button" data-do="zoom" data-src="${esc(src)}" aria-label="Ampliar foto" style="all:unset;display:block;width:100%;height:100%;cursor:pointer"><img src="${esc(src)}" alt="Foto anexada"></button>`}<button type="button" class="rm" data-do="rmpic" data-k="${k}" data-n="${i}" aria-label="Remover ${pdf?'PDF':'foto'}"><i>×</i></button></span>`;
 b.innerHTML=`<fieldset class="f"><legend>${v.kind==='rmb'?'Recibo':'Fotos e PDF'}</legend>${n?`<div class="th" style="gap:14px;padding:6px 0">${v.photos.map((x,i)=>one(link(x),'old',i,isPdf(x))).join('')}${pics.map((x,i)=>one(x.url,'new',i,x.pdf)).join('')}</div>`:''}${prep?'<p class="note">Preparando o anexo…</p>':n<MAXP?anexar('f-fotos','multiple'):''}</fieldset>`}
const pc=s=>Math.round(parseFloat(String(s).replace(',','.'))*100)||0;
function parts(){const v=F.v,c=cents(v.val);if(v.mode==='vals')return Object.fromEntries(K.map(k=>[k,cents(v['v'+k])]));return split(c,v.mode==='some'?Object.fromEntries(K.map(k=>[k,v.some.includes(k)?1:0])):F.w,v.paid)}
function live(){const L=$('live'),v=F.v;let t='';$('err').textContent='';
 if(F.kind==='res'){if(isD(v.from)&&isD(v.to)&&v.to>v.from){const c=clash(v.from,v.to,F.id);t=pl(dn(v.to)-dn(v.from),'noite');if(c.length)$('err').textContent='Bate com a reserva de '+c.map(r=>`${name(r.who)} (${br(r.from)} a ${br(r.to)})`).join(' e ')+'.';$('save').textContent=c.length?'Salvar mesmo assim':'Salvar'}}
 if(F.kind==='exp'){const c=cents(v.val);if(c){const p=parts();t=K.map(k=>name(k)+': '+brl(p[k])).join(' · ');const d=c-K.reduce((s,k)=>s+p[k],0);if(v.mode==='vals'&&d)t+=d>0?` · falta distribuir ${brl(d)}`:` · passou ${brl(-d)}`;else if(J().length>1&&K.includes(v.paid))t+='. No acerto: '+efeito(p,v.paid)+'.';const q=E.find(e=>e.id!==F.id&&e.cents===c&&e.date===v.date);if(q)$('err').textContent=`Atenção: já existe uma despesa deste valor nesta data (${q.desc}).`}}
 if(F.kind==='note'&&!F.id&&(v.kind==='buy'||v.kind==='fix')&&!pics.length)t='Para anotar vários itens, escreva um por linha.';
 if(F.kind==='note'&&!F.id&&(v.kind==='buy'||v.kind==='fix')&&pics.length)t='Com anexo, tudo fica em uma anotação só.';
 if(F.kind==='ree'&&K.includes(v.paid)){const o=each(()=>0);pend().filter(n=>v.ids.includes(n.id)).forEach(n=>{const p=split(n.cents,rule(),v.paid);K.forEach(k=>o[k]+=p[k])});t='No acerto: '+efeito(o,v.paid)+'.'}
 if(F.kind==='pix'&&v.pix.trim())t=pixDe(v.pix)?.[1]||'';
 if(F.kind==='set'&&v.mode==='pct')t='Soma: '+(v.ppl.reduce((s,k)=>s+pc(v['p'+k]),0)/100).toLocaleString('pt-BR')+'%';
 L.textContent=t}
function open(kind,id,v,w){volta=key(document.activeElement)||volta;F={kind,id:id||'',v,w:w||rule(),old:raw[id],known:S.people.map(p=>p.id),keep:[v.who,v.paid,v.from,v.to,...(id&&v.some||[])].filter(k=>K.includes(k))};photo=null;pics=[];show()}
function show(){$('dlg').innerHTML='<form id="fm" novalidate>'+D[F.kind]()+'</form>';sub();live();if(!$('dlg').open){$('dlg').showModal();if(!history.state?.f)history.pushState({f:1},'')}}
function close(){F=null;photo=null;pics=[];if($('dlg').open)$('dlg').close()}
/* o formulário ocupa um passo do histórico, para o botão voltar do celular fechar só ele */
$('dlg').addEventListener('close',()=>{F=null;photo=null;pics=[];if(history.state?.f)history.back()});
addEventListener('popstate',()=>{if(F)close()});if(history.state?.f)history.replaceState(null,'');
$('dlg').addEventListener('input',e=>{const t=e.target,k=t.name;if(!F||!k)return;
 if(t.type==='checkbox')F.v[k]=[...document.querySelectorAll(`[name=${k}]:checked`)].map(x=>x.value);else F.v[k]=t.value;
 if(F.kind==='res'&&k==='from'&&isD(t.value)&&!(F.v.to>t.value)){F.v.to=iso(dn(t.value)+2);$('f-to').value=F.v.to}
 if(k==='mode'||k==='kind'||k==='role')sub();live()});

const ERR={'42501':'Seu acesso não permite essa alteração.','23503':'Esse sócio está em uso. Atualize a página e tente de novo.','23514':'Algum valor não foi aceito. Confira os campos.',CASA2:'Esta nota já foi reembolsada. Para mudar, desfaça o reembolso antes.',CASA3:'Alguma nota mudou ou já foi reembolsada. Feche, confira a lista e tente de novo.',CASA1:'Outra pessoa mudou os sócios agora há pouco. Feche, confira a lista e tente de novo.'};
const errT=e=>e?.show||ERR[e?.code]||'Não consegui salvar. Confira a internet e tente de novo.';
const chk=({data,error})=>{if(error)throw error;return data};
async function fn(body,f='acessos'){const{data,error}=await sb.functions.invoke(f,{body});if(error){let m;try{m=(await error.context.json()).error}catch{}throw{show:m||'Não consegui falar com o servidor. Tente de novo.'}}return data}
const linkOf=(m,r)=>open('link','',{name:m.name,email:m.email||'',username:r.username,link:SITE()+'#convite='+r.code}),convOk=m=>m.email&&Date.parse(m.expires_at)>Date.now();
/* gravou, mas a lista não veio: avisa, para ninguém lançar de novo */
const fresh=t=>load(t).catch(()=>say('Salvo, mas a lista não atualizou. Confira a internet.',1));
async function put(t,row){chk(await sb.from(t).upsert(row));await fresh(t)}
/* na edição, envia só o que mudou, para não desfazer o que outra pessoa mudou no mesmo item */
const can=x=>JSON.stringify(x,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort()):v);
async function edit(t,id,d,old){const c=Object.fromEntries(Object.entries(d).filter(([k,v])=>can(v)!==can(old?.[k])));if(Object.keys(c).length){const g=chk(await sb.from(t).update(c).eq('id',id).select('id'));if(!g.length){load(t).catch(()=>{});throw{show:'Outra pessoa excluiu este item. Feche e confira a lista.'}}}await fresh(t)}
async function up(bucket,blob){const pdf=blob.type==='application/pdf',id=crypto.randomUUID()+(pdf?'.pdf':'.jpg');chk(await sb.storage.from(bucket).upload(id,blob,{contentType:pdf?blob.type:'image/jpeg'}));return id}
$('dlg').addEventListener('submit',async e=>{e.preventDefault();if(!F||busy||['link','conv','ver'].includes(F.kind))return;const v=F.v,bad=t=>{$('err').textContent=t};
 if(!ok())return bad('Os dados ainda não carregaram. Tente em alguns segundos.');
 let d;
 if(F.kind==='res'){if(!K.includes(v.who))return bad('Escolha quem vai.');if(!isD(v.from)||!isD(v.to))return bad('Informe chegada e saída.');if(v.to<=v.from)return bad('A saída precisa ser depois da chegada.');d={who:v.who,from:v.from,to:v.to,note:v.note.trim()}}
 if(F.kind==='exp'){const c=cents(v.val),desc=v.desc.trim();if(!c)return bad(badV(v.val));if(prep)return bad('O anexo ainda está sendo preparado. Espere um instante.');if(!desc)return bad('Informe a descrição.');if(!isD(v.date))return bad('Informe a data.');if(!K.includes(v.paid))return bad('Escolha quem pagou.');if(v.mode==='some'&&!v.some.length)return bad('Escolha quem entra na divisão.');const p=parts();if(K.reduce((s,k)=>s+p[k],0)!==c)return bad('A soma das partes precisa ser igual ao valor.');d={cents:c,desc,date:v.date,cat:v.cat,paid:v.paid,mode:v.mode,split:p,w:v.mode==='some'?Object.fromEntries(v.some.map(k=>[k,1])):F.w,receipt:v.receipt||''}}
 if(F.kind==='pay'){const c=cents(v.val);if(!K.includes(v.from)||!K.includes(v.to))return bad('Escolha quem pagou e quem recebeu.');if(v.from===v.to)return bad('Quem pagou e quem recebeu precisam ser pessoas diferentes.');if(junto(v.from,v.to))return bad(`${name(v.from)} e ${name(v.to)} são sócios entre si e não acertam um com o outro.`);if(!c)return bad(badV(v.val));if(!isD(v.date))return bad('Informe a data.');d={from:v.from,to:v.to,cents:c,date:v.date}}
 if(F.kind==='set'){if(!v.house.trim()||v.ppl.some(k=>!v['n'+k].trim()))return bad('Preencha todos os nomes.');const low=v.ppl.map(k=>v['n'+k].trim().toLowerCase());if(new Set(low).size<low.length)return bad('Há dois sócios com o mesmo nome.');const pct=v.mode==='pct'?Object.fromEntries(v.ppl.map(k=>[k,pc(v['p'+k])/100])):(o=>{v.ppl.forEach(k=>o[k]/=100);return o})(Object.fromEntries(v.ppl.map((k,i)=>[k,Math.floor(1e4/v.ppl.length)+(i<1e4%v.ppl.length?1:0)])));if(v.mode==='pct'&&(v.ppl.reduce((s,k)=>s+pc(v['p'+k]),0)!==1e4||v.ppl.some(k=>pct[k]<0)))return bad('Os percentuais precisam somar 100%.');const jt=v.juntos.filter(k=>v.ppl.includes(k));if(jt.length===1)return bad('Em Sócios entre si, marque pelo menos dois ou nenhum.');if(jt.length&&jt.length===v.ppl.length)return bad('Em Sócios entre si, deixe pelo menos um de fora.');d={juntos:[...jt,...S.juntos.filter(k=>!A.includes(k))],house:v.house.trim(),people:[...v.ppl.map(id=>({id,name:v['n'+id].trim()})),...K.filter(k=>!v.ppl.includes(k)&&used(k)).map(id=>({id,name:name(id),off:true}))],mode:v.mode,pct}}
 if(F.kind==='note'){const x=v.text.trim();if(!x)return bad('Escreva a anotação.');if(prep)return bad('O anexo ainda está sendo preparado. Espere um instante.');const r=v.kind==='rmb',c=r?cents(v.val):null;if(r&&!c)return bad(badV(v.val));if(r&&!isD(v.date))return bad('Informe a data da compra.');d={photos:v.photos,kind:v.kind,text:x,done:r?false:!!v.done,at:v.at||Date.now(),cents:c,date:r?v.date:null}}
 if(F.kind==='pix'){const p=v.pix.trim()?pixDe(v.pix):[''];if(!p)return bad('Confira a chave. Vale CPF, CNPJ, celular com DDD, e-mail ou chave aleatória.');d={p_pix:p[0]}}
 if(F.kind==='ree'){if(!A.includes(v.paid))return bad('Escolha quem pagou.');const l=pend().filter(n=>v.ids.includes(n.id));if(l.length!==v.ids.length)return bad(ERR.CASA3);d={p_paid:v.paid,p_w:rule(),p_items:l.map(n=>({id:n.id,cents:n.cents,split:split(n.cents,rule(),v.paid)}))}}
 if(F.kind==='mem'){if(!v.name.trim())return bad('Informe o nome.');if(v.email.trim()?!isMail(v.email):F.id)return bad('Confira o e-mail.');d={name:v.name.trim(),email:v.email.trim(),role:v.role,partner_id:v.partner_id,...(F.id?{action:'update',user_id:F.id,active:v.active==='1'}:{action:'invite_new'})}}
 busy=true;$('save').disabled=true;$('save').textContent='Salvando…';const f=F;
 try{
  if(f.kind==='exp'&&photo){d.receipt=f.v.receipt=await up('recibos',photo);photo=null}
  if(f.kind==='note'){while(pics.length){const id=await up('notas',pics[0].b);URLS.set(id,{url:pics[0].url,t:Date.now()});f.v.photos=[...f.v.photos,id];pics=pics.slice(1)}d.photos=f.v.photos}
  /* um item por linha, todos na mesma gravação: ou entram todos, ou nenhum */
  const many=f.kind==='note'&&!f.id&&(d.kind==='buy'||d.kind==='fix')&&!d.photos.length?d.text.split('\n').map(x=>x.trim()).filter(Boolean):[];
  if(f.kind==='set'){chk(await sb.rpc('save_house',{p_house:d.house,p_mode:d.mode,p_pct:d.pct,p_people:d.people,p_known:f.known}));if(can([...d.juntos].sort())!==can([...S.juntos].sort()))chk(await sb.from('rule').update({juntos:d.juntos}).eq('id',1));await fresh('house')}
  else if(f.kind==='mem'){const r=await fn(d);await load('members').catch(()=>{});if(r.code){render();if(F===f)linkOf(d,r);return}}
  else if(f.kind==='pix'){chk(await sb.rpc('set_pix',d));await fresh('house')}
  else if(f.kind==='ree'){chk(await sb.rpc('refund_notes',d));SEL.clear();await Promise.all([fresh('notes'),fresh('expenses')])}
  else if(many.length>1)await put('notes',many.map((text,i)=>({id:(f.ids??=[])[i]??=crypto.randomUUID(),...d,text,at:d.at+i})));
  else if(f.old)await edit(TB[f.kind],f.id,d,f.old);
  else{f.novo??=crypto.randomUUID();await put(TB[f.kind],{id:f.novo,...d})}
  if(F===f)close();if(d.date&&f.kind==='exp')ym=d.date.slice(0,7);if(f.kind==='res')ym=d.from.slice(0,7);render();toast(f.kind==='mem'?'Acesso salvo.':f.kind==='ree'?'Reembolso lançado no acerto.':'Salvo.')
 }catch(x){if(F===f){if(f.kind==='note')sub();bad(pics.length?'Não consegui guardar o anexo. Tente de novo ou remova o anexo para salvar sem ele.':photo?'Não consegui guardar o anexo. Tente de novo ou remova o anexo para salvar sem ele.':errT(x));if(photo)$('scan').innerHTML='<button type="button" class="btn" data-do="nofoto">Remover anexo</button>'}}
 finally{busy=false;if($('save')){$('save').disabled=false;$('save').textContent=F?.kind==='ree'?'Confirmar':'Salvar'}}});

/* foto do recibo */
$('view').addEventListener('error',e=>{if(e.target.className==='foto')e.target.hidden=true},true);
/* o campo fica fora da tela: abrir a câmera pode redesenhar a página e perder a escolha */
const ARQ=document.createElement('input');ARQ.type='file';ARQ.accept='image/*';ARQ.id='c-foto';
ARQ.addEventListener('change',async()=>{const file=ARQ.files[0];if(!file||busy)return;busy=true;toast('Enviando a foto…');let b;
 try{try{b=await shrink(file)}catch{throw{show:'Não consegui abrir essa imagem. Tente uma foto JPG ou PNG.'}}
  const id=await up('casa',b);chk(await sb.rpc('set_house_photo',{p_photo:id}));await fresh('house');toast('Foto salva.');
  /* apaga as anteriores; se falhar, sobra só um arquivo sem uso */
  try{const{data}=await sb.storage.from('casa').list(),v=(data||[]).map(x=>x.name).filter(x=>x!==id);if(v.length)await sb.storage.from('casa').remove(v)}catch{}
 }catch(x){toast(errT(x))}finally{busy=false;ARQ.value=''}});
async function shrink(file){const u=URL.createObjectURL(file);try{const i=new Image;i.src=u;await i.decode();const s=Math.min(1,1800/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=Math.round(i.naturalWidth*s);c.height=Math.round(i.naturalHeight*s);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(i,0,0,c.width,c.height);return await new Promise((r,j)=>c.toBlob(b=>b?r(b):j(),'image/jpeg',.85))}finally{URL.revokeObjectURL(u)}}
/* foto vira JPG menor; PDF vai como está, até 10 MB */
async function prepara(file){if(file.type!=='application/pdf'&&!/\.pdf$/i.test(file.name)){try{return await shrink(file)}catch{throw{show:'Não consegui abrir essa imagem. Tente uma foto JPG ou PNG.'}}}
 if(file.size>10485760)throw{show:'O PDF passa de 10 MB. Escolha um arquivo menor.'};
 let b;try{b=await file.arrayBuffer()}catch{throw{show:'Não consegui abrir esse PDF. Tente de novo.'}}
 if(!new TextDecoder('latin1').decode(b.slice(0,1024)).includes('%PDF-'))throw{show:'Esse arquivo não é um PDF válido.'};return new Blob([b],{type:'application/pdf'})}
const doCampo=(e,c)=>[c,c+'-cam',c+'-pdf'].includes(e.target.id);
$('dlg').addEventListener('change',async e=>{if(!doCampo(e,'f-foto'))return;const file=e.target.files[0],f=F;if(!file)return;prep++;try{const say=t=>{if(F===f&&$('scan'))$('scan').textContent=t};
 let b;try{b=await prepara(file)}catch(x){return say(x.show||'Não consegui abrir esse arquivo.')}
 if(F!==f)return;photo=b;const pdf=b.type==='application/pdf',x=document.createElement(pdf?'b':'img');if(pdf){x.className='pdf';x.textContent='PDF'}else{x.alt='Recibo escolhido';x.src=URL.createObjectURL(b)}const s=document.createElement('span');s.append(x);$('ph').replaceChildren(s);
 say(`${pdf?'PDF anexado':'Foto anexada'}. Preencha os campos abaixo.`)}finally{prep--;e.target.value=''}});
$('dlg').addEventListener('change',async e=>{if(!doCampo(e,'f-fotos'))return;const f=F,fs=[...e.target.files].slice(0,MAXP-F.v.photos.length-pics.length),over=e.target.files.length>fs.length;let fail='';prep++;sub();
 for(const x of fs){try{const b=await prepara(x);if(F!==f)break;if(F.v.photos.length+pics.length>=MAXP)break;pics=[...pics,{b,pdf:b.type==='application/pdf',url:URL.createObjectURL(b)}]}catch(y){fail=y.show||'Não consegui abrir um dos arquivos.'}}
 prep--;if(F!==f)return;sub();live();if(fail)$('err').textContent=fail;else if(over)$('err').textContent=`Cada anotação aceita até ${MAXP} anexos.`});
$('big').addEventListener('click',e=>{if(e.target===$('big'))$('big').close()});

let tt;function toast(t,undo){const o=$('toast');o.textContent=t;if(undo){const b=document.createElement('button');b.textContent='Desfazer';b.onclick=()=>{o.hidden=true;undo()};o.append(b)}o.hidden=false;clearTimeout(tt);tt=setTimeout(()=>o.hidden=true,undo?8000:2500)}
const TK=new Set;
const each2=f=>Object.fromEntries(K.map(k=>['v'+k,f(k)]));
const ACT={
 mon:b=>{ym=shift(+b.dataset.n);render()},ir:b=>{ym=b.dataset.d;render()},hoje:()=>{ym=today().slice(0,7);render()},close,
 zoom(b){$('big').querySelector('img').src=b.dataset.src;$('big').showModal()},unzoom(){$('big').close()},
 rmpic(b){const i=+b.dataset.n;if(b.dataset.k==='old')F.v.photos=F.v.photos.filter((_,j)=>j!==i);else pics=pics.filter((_,j)=>j!==i);sub();live()},
 nofoto(){photo=null;$('ph').replaceChildren();$('scan').textContent='Anexo removido.'},
 new(b){if(!ok()||!socio())return;const f=b.dataset.d||(ym>today().slice(0,7)?ym+'-01':today());open('res','',{who:eu(),from:f,to:iso(dn(f)+2),note:''})},
 res(b){const r=R.find(x=>x.id===b.dataset.id);r&&socio()&&open('res',r.id,{who:r.who,from:r.from,to:r.to,note:r.note||''})},
 foto(){if(!busy)ARQ.click()},async semfoto(){if(busy)return;busy=true;const id=S.foto,por=async x=>{chk(await sb.rpc('set_house_photo',{p_photo:x}));await fresh('house')};try{await por(null);toast('Foto removida.',()=>por(id).catch(e=>toast(errT(e))))}catch(e){toast(errT(e))}finally{busy=false}},
 sel(b){const id=b.dataset.id;SEL.has(id)?SEL.delete(id):SEL.add(id);render()},todas(){pend().forEach(n=>SEL.add(n.id));render()},
 ree(){const ids=pend().filter(n=>SEL.has(n.id)).map(n=>n.id);if(ids.length&&ok()&&socio())open('ree','',{ids,paid:eu()})},
 async desfaz(b){if(busy||!ok())return;const f=F;busy=true;b.disabled=true;try{chk(await sb.from('expenses').delete().eq('id',f.v.n.expense));await Promise.all([fresh('notes'),fresh('expenses')]);if(F===f)close();toast('Reembolso desfeito.')}catch(e){if(F===f)$('err').textContent=errT(e)}finally{busy=false;b.disabled=false}},
 exp(b){const e=E.find(x=>x.id===b.dataset.id),rn=e&&N.find(n=>n.expense===e.id);if(rn)return open('ver','',{n:rn});if(e){open('exp',e.id,{val:num(e.cents),desc:e.desc,date:e.date,cat:e.cat,paid:e.paid,mode:e.mode,some:e.mode==='some'?K.filter(k=>e.w?.[k]):K.filter(k=>e.split[k]),...each2(k=>num(e.split[k]||0)),receipt:e.receipt||''},e.mode==='some'?null:e.w);if($('recl'))ACT.recl();return}
  if(ok())open('exp','',{val:'',desc:'',date:today(),cat:'Outros',paid:eu(),mode:'rule',some:[...A],...each2(()=>''),receipt:''})},
 pay(b){const p=P.find(x=>x.id===b.dataset.id),q=b.dataset;if(p)open('pay',p.id,{from:p.from,to:p.to,val:num(p.cents),date:p.date});else open('pay','',{from:q.f||eu(),to:q.t||'',val:q.c?num(+q.c):'',date:today()})},
 note(b){const n=N.find(x=>x.id===b.dataset.id);if(n?.kind==='rmb'&&!mexe(n))return open('ver','',{n});if(n)open('note',n.id,{val:n.cents?num(n.cents):'',date:n.date||today(),kind:n.kind,text:n.text,done:n.done,at:n.at,photos:Array.isArray(n.photos)?n.photos.map(String):[]});else if(ok()&&!b.dataset.id)open('note','',{kind:'buy',val:'',date:today(),text:'',done:false,at:0,photos:[]})},
 async tick(b){const id=b.dataset.id,n=N.find(x=>x.id===id);if(!n||!ok()||TK.has(id))return;TK.add(id);const to=n.done=!n.done;render();
  try{const g=chk(await sb.from('notes').update({done:to}).eq('id',id).select('id'));if(!g.length)await sync();else await fresh('notes')}catch(e){const m=N.find(x=>x.id===id);if(m)m.done=!to;render();toast(errT(e))}finally{TK.delete(id)}},
 set(){const v={house:S.house,mode:S.mode,ppl:[...A],juntos:S.juntos.filter(k=>A.includes(k))};K.forEach(k=>{v['n'+k]=name(k);v['p'+k]=String(+S.pct[k]||0).replace('.',',')});open('set','',v)},
 addp(){const v=F.v,k=IDS.find(k=>!K.includes(k)&&!v.ppl.includes(k));if(!k)return;v.ppl=[...v.ppl,k];v['n'+k]='';v['p'+k]='0';sub();live();$('f-n'+k).focus()},
 rmp(b){F.v.ppl=F.v.ppl.filter(k=>k!==b.dataset.k);sub();live()},
 back(b){F.v.ppl=[...F.v.ppl,b.dataset.k];sub();live()},
 rerule(){F.w=rule();sub();live()},
 async del(){if(busy||!F?.id||!ok())return;const f=F,t=TB[f.kind],old=raw[f.id];busy=true;try{const g=chk(await sb.from(t).delete().eq('id',f.id).select('id'));if(!g.length){load(t).catch(()=>{});throw{show:f.kind==='note'&&!socio()?'Você só pode excluir o que você mesmo anotou. Marque como resolvido.':'Outra pessoa já tinha excluído este item.'}}close();load(t).catch(()=>{});toast('Excluído.',old&&(async()=>{try{await put(t,old)}catch(e){toast(errT(e))}}))}catch(e){$('err').textContent=errT(e)}finally{busy=false}},
 async recl(){const f=F,{data}=await sb.storage.from('recibos').createSignedUrl(f.v.receipt,3600);if(F===f&&$('recl')){if(data)$('recl').href=data.signedUrl;else $('err').textContent='Não consegui abrir o recibo.'}},
 async rec(){const{data}=await sb.storage.from('recibos').createSignedUrl(F.v.receipt,3600);if(data)ACT.zoom({dataset:{src:data.signedUrl}});else $('err').textContent='Não consegui abrir o recibo.'},
 mem(b){if(M.role!=='admin'||!ok())return;const m=MS.find(x=>x.user_id===b.dataset.id);open('mem',m?.user_id,{name:m?.name||'',role:m?.role||'zelador',partner_id:m?.partner_id||'',email:m&&CT[m.user_id]||'',active:m&&!m.active?'0':'1'})},
 conv(b){const m=INV.find(x=>x.username===b.dataset.id);if(m&&ok())open('conv','',{...m})},
 async reinv(){if(busy)return;const f=F;busy=true;try{/* e-mail que a pessoa digitou pode estar errado: o novo link pede de novo */
  const v={...f.v,email:f.v.email_self?'':f.v.email},r=await fn({action:'invite_new',...v});await load('members').catch(()=>{});if(F===f)linkOf(v,r)}catch(e){if(F===f)$('err').textContent=errT(e)}finally{busy=false}},
 async uninv(){if(busy)return;const f=F;busy=true;try{await fn({action:'invite_cancel',username:f.v.username});await load('members').catch(()=>{});if(F===f)close();toast('Convite cancelado.')}catch(e){if(F===f)$('err').textContent=errT(e)}finally{busy=false}},
 async gmail(b){if(busy)return;const f=F;busy=true;b.disabled=true;$('err').textContent='';$('live').textContent='Enviando…';try{await fn({action:'guide_mail',...(f.id?{user_id:f.id}:{username:f.v.username})});if(F===f)$('live').textContent='E-mail enviado.'}catch(e){if(F===f){$('live').textContent='';$('err').textContent=errT(e)}}finally{busy=false;b.disabled=false}},
 naoAviso(){localStorage.avisoNao=1;render()},
 pix(){if(ok()&&M.role==='admin')open('pix','',{pix:S.pix&&(pixDe(S.pix)?.[1].replace(/^(CPF|CNPJ|Celular|E-mail) /,'')||S.pix)})},
 async cpix(b){try{await navigator.clipboard.writeText(S.pix);b.textContent='Copiado'}catch{b.textContent='Não copiou'}setTimeout(()=>{if(b.isConnected)b.textContent='Copiar'},2000)},
 async copy(){try{await navigator.clipboard.writeText(F.v.link);$('live').textContent='Link copiado.'}catch{$('live').textContent='Toque no link e segure para copiar.'}},
 async pon(b){b.disabled=true;let s;try{if(await Notification.requestPermission()!=='granted'){PU=Notification.permission==='denied'?'denied':'off';return render()}
   const g=await reg();s=await g.pushManager.getSubscription();if(s&&enc(s.options.applicationServerKey)!==CASA.push){await s.unsubscribe();s=null}s||=await g.pushManager.subscribe(pushOpt());await savePush(s);localStorage.avisos=M.user_id;PU='on';render()
  }catch{render();return toast('Não consegui ativar os avisos. Tente de novo.')}
  const t=await sb.functions.invoke('avisos',{body:{action:'test',endpoint:s.endpoint}}).catch(()=>({}));toast(t.data?.sent?'Avisos ativados. Enviei um teste agora.':'Avisos ativados, mas o teste não saiu.')},
 async poff(b){b.disabled=true;localStorage.avisoNao=1;try{await pushOff();toast('Avisos desativados neste aparelho.')}catch{toast('Não consegui falar com o servidor, mas este aparelho não mostra mais avisos.')}PU='off';render()},
 async drop(b){if(busy)return;const f=F;busy=true;b.disabled=true;try{await fn({action:'disconnect',user_id:f.id});$('live').textContent='Aparelhos desconectados.'}catch(e){if(F===f)$('err').textContent=errT(e)}finally{busy=false;b.disabled=false}},
 async sair(){await pushOff().catch(()=>{});await sb.auth.signOut({scope:'local'});location.hash='';location.reload()}};
document.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b&&!b.disabled)ACT[b.dataset.do](b)});
/* voltar com um formulário aberto fecha o formulário e fica na mesma tela */
addEventListener('hashchange',()=>{if(M&&F){history.replaceState(null,'','#'+tab);return close()}if($('big').open)$('big').close();if(location.hash==='#instalar'&&M)return location.reload();if(M)render();else gate();scrollTo(0,0)});
$('view').addEventListener('toggle',e=>{if(e.target.open)localStorage.feitas=1;else delete localStorage.feitas},true);

const raw={};
/* só entra no cálculo o que tem formato válido */
const int=n=>Number.isInteger(n)&&n>0;
const pid=k=>IDS.includes(k);
const good={reservations:r=>pid(r.who)&&isD(r.from||'')&&isD(r.to||'')&&r.to>r.from,expenses:e=>pid(e.paid)&&int(e.cents)&&isD(e.date||'')&&e.split&&Object.keys(e.split).every(pid)&&Object.values(e.split).reduce((s,x)=>s+x,0)===e.cents,payments:p=>pid(p.from)&&pid(p.to)&&p.from!==p.to&&int(p.cents)&&isD(p.date||''),notes:n=>typeof n.text==='string'&&(n.kind!=='rmb'||int(n.cents)&&isD(n.date||''))&&NK.some(x=>x[0]===n.kind)&&(!n.photos||Array.isArray(n.photos))};
const say=(t,re)=>{const o=$('status');o.textContent=t;if(re){const b=document.createElement('button');b.textContent='Tentar de novo';b.onclick=()=>M?sync():location.reload();o.append(b)}};
/* busca em páginas: o servidor devolve no máximo 1000 linhas por vez */
async function all(t){const o=[];for(let i=0;;i+=1000){const d=chk(await sb.from(t).select('*').order(t==='partners'?'pos':t==='members'?'created_at':'id').range(i,i+999));o.push(...d);if(d.length<1000)return o}}
/* se outra busca da mesma tabela começar no meio, espera a mais nova */
const seq={},cur={};
const load=t=>{if(['partners','house','rule'].includes(t))t='house';return cur[t]=fetchT(t)};
async function fetchT(t){
 const n=seq[t]=(seq[t]||0)+1;let set,k;
 if(t==='house'){const[p,h,r]=await Promise.all([all('partners'),sb.from('house').select('name,photo').maybeSingle().then(chk),socio()?sb.from('rule').select('mode,pct,juntos,pix').maybeSingle().then(chk):null]);const foto=h?.photo||'';if(foto&&!(FOTO.id===foto&&Date.now()-FOTO.t<3e6)){const{data}=await sb.storage.from('casa').createSignedUrl(foto,3600);if(data)FOTO={id:foto,url:data.signedUrl,t:Date.now()}}k='s';set=()=>S={foto,house:h?.name||DEF.house,people:p.length?p:DEF.people,mode:r?.mode==='pct'?'pct':'equal',pct:r?.pct||{},juntos:r?.juntos||[],pix:r?.pix||''}}
 else if(t==='members'){const[m,c,i]=await Promise.all([all(t),sb.from('contacts').select('*').then(chk),M.role==='admin'?fn({action:'invite_list'}).then(x=>x.invites).catch(()=>null):[]]);k='m';set=()=>{MS=m;INV=i||INV;INVOK=!!i;CT=Object.fromEntries(c.map(x=>[x.user_id,x.email]))}}
 else{const l=(await all(t)).filter(good[t]);if(!l.length&&{reservations:R,expenses:E,payments:P,notes:N}[t].length&&!await self_(M.user_id))return;if(t==='notes')await sign(l.flatMap(x=>x.photos));k={reservations:'r',expenses:'e',payments:'p',notes:'n'}[t];
  set=()=>{l.forEach(x=>{const{created_by,created_at,author,expense,paid_by,paid_at,...d}=x;raw[x.id]=d});if(k==='r')R=l;if(k==='e')E=l;if(k==='p')P=l;if(k==='n')N=l}}
 if(n!==seq[t])return cur[t];set();ready[k]=true;roster();render()}
async function sign(ids){const old=Date.now()-3e6,x=[...new Set(ids)].filter(i=>!(URLS.get(i)?.t>old));if(!x.length)return;const{data}=await sb.storage.from('notas').createSignedUrls(x,3600);data?.forEach(d=>d.signedUrl&&URLS.set(d.path,{url:d.signedUrl,t:Date.now()}))}
const TABLES=()=>socio()?['house','reservations','expenses','payments','notes','members']:['house','reservations','notes'];
async function sync(){if(!M)return;const slow=setTimeout(()=>say('A conexão está demorando. O que aparece pode estar desatualizado.'),10000);
 try{const data=await self_(M.user_id);if(!data){M=null;return}
  if(data.role!==M.role)return location.reload();M=data;await Promise.all(TABLES().map(load));say('')}catch{if(M)say('Sem conexão com os dados.',1)}finally{clearTimeout(slow)}}
/* quem sou eu: confere bloqueio e prazo da entrada; se não valer mais, volta para a tela de entrada */
async function self_(id){const[m,w,c]=await Promise.all([sb.from('members').select('*').eq('user_id',id).maybeSingle().then(chk),sb.rpc('whoami').then(chk),sb.from('contacts').select('email').eq('user_id',id).maybeSingle().then(chk)]);
 if(m?.active&&w){UNTIL=w.until;if(c)CT[id]=c.email;return m}
 M=null;await pushOff().catch(()=>{});await sb.auth.signOut({scope:'local'});gate(m&&!m.active?'Seu acesso está bloqueado. Fale com quem administra o aplicativo.':'Por segurança, confirme o seu e-mail de novo.');return null}
const isMail=e=>/^[a-z0-9._%+'-]+@([a-z0-9-]+\.)+[a-z0-9-]{2,}$/i.test(e.trim()),login=b=>fn(b,'entrar');
/* o pedido em andamento fica guardado: no celular, abrir o e-mail pode recarregar o aplicativo */
const WAIT='entrada',wait=()=>{try{const w=JSON.parse(localStorage[WAIT]);return w.id&&Date.now()-w.at<6e5?w:null}catch{return null}};
const form=(html,go)=>{say('');$('nav').hidden=true;close();top_();$('view').innerHTML=`<form class="login" id="lg" novalidate>${html}<p class="warn" id="l-err" role="alert"></p><button class="btn main" id="l-go"></button></form>`;
 $('lg').addEventListener('submit',async e=>{e.preventDefault();const b=$('l-go');if(b.disabled)return;b.disabled=true;$('l-err').textContent='';try{await go()}catch(x){if(b.isConnected)$('l-err').textContent=x?.show||'Não consegui concluir. Tente de novo.'}finally{b.disabled=false}})};
async function ask(w){const r=await login({action:'send',...w});w={...w,id:r.id,to:r.to||w.email,at:Date.now()};localStorage[WAIT]=JSON.stringify(w);codeForm(w)}
/* instalar vem antes de entrar: no iPhone, o ícone não herda a entrada feita no Safari */
let BIP=null;addEventListener('beforeinstallprompt',e=>{e.preventDefault();BIP=e;if($('g-inst'))$('g-inst').hidden=false});
addEventListener('appinstalled',()=>{BIP=null;if($('g-inst')){$('g-inst').hidden=true;$('g-ok').textContent='Instalado. Agora abra pelo ícone na tela inicial.'}});
const SHARE='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg>';
function guia(o={}){let so=isAnd()?'and':'ios';say('');$('nav').hidden=true;close();top_();
 const mail=o.email?`o e-mail ${esc(o.email)}`:'o seu e-mail',pinta=()=>{$('g-p').innerHTML=(so==='ios'?[
  ['Abra esta página no Safari','Se ela abriu dentro de outro aplicativo, toque no ícone da bússola ou copie o link e cole no Safari.'],
  [`Toque em Compartilhar ${SHARE}`,'Fica na barra do Safari. Se não aparecer, toque antes em •••.'],
  ['Toque em Adicionar à Tela de Início','Talvez seja preciso rolar a lista ou tocar em Ver Mais. Se aparecer Abrir como app web, deixe ligado. Depois toque em Adicionar.']]:[
  ['Abra esta página no Chrome','Se ela abriu dentro de outro aplicativo, toque no menu ⋮ e em Abrir no Chrome.'],
  ['Toque no menu ⋮ do Chrome','Fica no canto superior direito.'],
  ['Toque em Adicionar à tela inicial ou Instalar app','Depois confirme em Instalar.']]).concat([
  ['Abra pelo ícone novo e entre',`Use ${mail}. Você recebe um código de 6 números, sem senha.`],
  ['Toque em Ativar avisos e em Permitir',so==='ios'?'É assim que as notificações chegam. O iPhone precisa ter o iOS 16.4 ou mais novo.':'É assim que as notificações chegam.']]).map(([a,b])=>`<li><b>${a}</b><p>${b}</p></li>`).join('');$('g-inst').hidden=so!=='and'||!BIP};
 $('view').innerHTML=`<div class="login guia"><h2>${o.name?`Olá, ${esc(o.name)}`:'Coloque na tela inicial'}</h2><p>${o.name?'Falta pouco. Coloque o aplicativo na tela inicial antes de entrar.':'Siga estes passos no celular antes de entrar.'}</p>${o.own?`<p class="any">Seu e-mail: ${esc(o.email)} <button type="button" class="btn" id="g-mail">Corrigir</button></p>`:''}<fieldset class="f"><legend>Seu celular</legend>${radios('so',[['ios','iPhone'],['and','Android']],so)}</fieldset><button type="button" class="btn main" id="g-inst" hidden>Instalar agora</button><p id="g-ok" class="note" role="status"></p><ol class="passos" id="g-p"></ol><button type="button" class="btn" id="g-skip">Entrar sem instalar</button></div>`;pinta();
 $('view').querySelector('.chips').onchange=e=>{so=e.target.value;pinta()};
 $('g-inst').onclick=async()=>{const p=BIP;BIP=null;$('g-inst').hidden=true;await p?.prompt()};
 $('g-skip').onclick=()=>{if(o.c)return mailForm(o);location.href=SITE()};
 if(o.own)$('g-mail').onclick=()=>guiaMail(o)}
const guiaMail=o=>{form(`<h2>Olá, ${esc(o.name)}</h2><p>Informe o seu e-mail. É por ele que você entra no aplicativo, com um código e sem senha.</p>`+mailBox,async()=>guia({...o,...await login({action:'email',invite:o.c,email:mailVal()})}));$('l-go').textContent='Continuar'};
const mailForm=i=>{form(`<h2>Olá, ${esc(i.name)}</h2><p>Você entra com um código enviado ao seu e-mail, sem senha.</p>`+(i.email?`<p>O código vai para ${esc(i.email)}.</p>`:mailBox),()=>ask({invite:i.c,...(i.email?{}:{email:mailVal()})}));$('l-go').textContent='Enviar código'};
async function gate(msg){
 if(location.hash==='#instalar'&&!msg&&!app())return guia();
 const c=location.hash.match(/^#convite=([0-9a-f-]{20,60})$/)?.[1],w=wait();
 if(w&&!msg&&(!c||c===w.invite))return codeForm(w);
 if(c&&!msg){say('Abrindo o convite…');$('nav').hidden=true;close();$('view').innerHTML='';let i;
  try{i=await login({action:'invite',invite:c})}catch(x){history.replaceState(null,'',location.pathname);return gate(x?.show||'Não consegui abrir o convite.')}
  i.c=c;return app()||!isIOS()&&!isAnd()?mailForm(i):i.email?guia(i):guiaMail(i)}
 form(`<h2>Entrar</h2><p>Informe o seu e-mail. Vou enviar um código para você entrar.</p>`+mailBox,()=>ask({email:mailVal()}));$('l-go').textContent='Enviar código';$('l-err').textContent=msg||'';if(!app())$('lg').insertAdjacentHTML('beforeend','<a class="btn" href="#instalar">Como instalar no celular</a>')}
const mailBox='<label class="f">Seu e-mail<input id="l-mail" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="120"></label>',mailVal=()=>{const e=$('l-mail').value.trim().toLowerCase();if(!isMail(e))throw{show:'Confira o e-mail.'};return e};
function codeForm(w){
 form(`<h2>Digite o código</h2><p style="overflow-wrap:anywhere">${w.invite?`Enviei um código para ${esc(w.to)}.`:`Se ${esc(w.to)} estiver cadastrado, o código chega em instantes.`} Ele vale por 10 minutos. Se não chegar, confira o spam.</p><label class="f">Código de 6 números<input id="l-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" class="cod"></label>`,async()=>{
  const code=$('l-code').value.replace(/\D/g,'');if(code.length!==6)throw{show:'O código tem 6 números.'};
  const s=await login({action:'verify',id:w.id,code,email:w.email,invite:w.invite});delete localStorage[WAIT];history.replaceState(null,'',location.pathname);
  const{error}=await sb.auth.setSession(s);if(error)throw{show:'Não consegui entrar. Peça outro código.'};await enter(s.id)});
 $('l-go').textContent='Entrar';$('lg').insertAdjacentHTML('beforeend','<div class="row"><button type="button" class="btn" id="l-again">Enviar outro código</button><button type="button" class="btn" id="l-back">Trocar e-mail</button></div>');
 $('l-again').onclick=async e=>{const b=e.target;b.disabled=true;$('l-err').textContent='';try{await ask({email:w.email,invite:w.invite});$('l-err').textContent='Pedi outro código. Use o mais recente.'}catch(x){$('l-err').textContent=x?.show||'Tente de novo.'}finally{b.disabled=false}};
 $('l-back').onclick=()=>{delete localStorage[WAIT];gate()};$('l-code').focus()}
async function enter(id){const data=await self_(id);if(!data)return;
 M=data;say('Carregando os dados da casa…');render();const tm={};
 await sb.removeAllChannels();const ch=sb.channel('casa');['partners','house','rule','reservations','expenses','payments','notes'].filter(t=>socio()||['partners','house','reservations','notes'].includes(t)).forEach(t=>ch.on('postgres_changes',{event:'*',schema:'public',table:t},()=>{clearTimeout(tm[t]);tm[t]=setTimeout(()=>load(t).catch(()=>{}),250)}));ch.subscribe();
 await sync();pushInit()}
setInterval(()=>{if(M&&UNTIL&&Date.now()>Date.parse(UNTIL))sync()},6e4);
/* saiu em outra aba: esta também sai */
sb.auth.onAuthStateChange(ev=>{if(ev==='SIGNED_OUT'&&M){M=null;setTimeout(()=>location.reload())}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});addEventListener('online',sync);
(async()=>{top_();if(location.hash==='#instalar'&&!app())return guia();const{data,error}=await sb.auth.getSession();if(!data.session&&!error)return gate();try{if(error)throw error;await enter(data.session.user.id)}catch{say('Sem conexão.',1);addEventListener('online',()=>location.reload())}})();
}
