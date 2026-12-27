/* só cuida dos avisos; não guarda páginas nem dados */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{let m={};try{m=e.data.json()}catch{}
 e.waitUntil(self.registration.showNotification(m.title||'Casa da Lagoa',{body:m.body||'Há uma novidade no aplicativo.',icon:'icone-192.png',lang:'pt-BR',data:/^#[a-z]+$/.test(m.url)?m.url:''}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const u=new URL('./'+(e.notification.data||''),self.registration.scope).href;
 e.waitUntil((async()=>{const c=(await self.clients.matchAll({type:'window',includeUncontrolled:true})).find(x=>x.url.startsWith(self.registration.scope));if(!c)return self.clients.openWindow(u);await c.focus();try{await c.navigate(u)}catch{}})())});
