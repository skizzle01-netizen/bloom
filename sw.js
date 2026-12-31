// Shows Bloom notifications and opens the app when one is tapped.
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(clients.claim()));
self.addEventListener("push",e=>{let m={};try{m=e.data.json()}catch{}
 e.waitUntil(self.registration.showNotification(m.title||"Bloom",{body:m.body||"",tag:m.tag,icon:"icon-180.png"}))});
self.addEventListener("notificationclick",e=>{e.notification.close();
 e.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(l=>{const c=l.find(x=>x.url.startsWith(self.registration.scope));return c?c.focus():clients.openWindow("./")}))});
