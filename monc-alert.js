// 잠금 화면에는 이름, 면접 정보, 공지 본문을 표시하지 않는다.
self.addEventListener('push',event=>{
 const kind=event.data?.json()?.kind;
 const messages={notice:'새 수강생 공지가 있습니다.',work:'확인할 업무가 있습니다.',interview:'담당 수강생의 면접 일정이 등록됐습니다.'};
 if(!Object.hasOwn(messages,kind))return;
 event.waitUntil(self.registration.showNotification('MONC',{body:messages[kind],data:kind,icon:'/images/MONC_Logo_Full_Package/assets/favicon/android-chrome-192x192.png'}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const path=event.notification.data==='notice'?'/academy.html#hubNotices':event.notification.data==='work'?'/operations.html#work':'/operations.html#schedule';
 event.waitUntil(self.clients.openWindow(path));
});
