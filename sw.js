// ── Mateen PWA Service Worker ──────────────────────────────────
// المسار الأساسي بيتحدد من نطاق التسجيل: '/' على mateen.academy و'/Mateen/' على GitHub Pages
const BASE = new URL(self.registration.scope).pathname;
const CACHE_NAME = 'mateen-v3'; // ⬆️ رفع رقم النسخة يجبر تحديث الكاش القديم
const ASSETS = [
  BASE + 'html/home.html',
  BASE + 'html/login.html',
  BASE + 'css/home.css',
  BASE + 'js/home.js',
  BASE + 'logo.png',
  BASE + 'manifest.json',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => Promise.all(ASSETS.map(a => cache.add(a).catch(() => null)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.includes('firestore') || e.request.url.includes('firebase')) return;

  const isCodeFile = /\.(js|html|css)(\?|$)/.test(e.request.url);

  if (isCodeFile) {
    // Network-first: نجيب أحدث نسخة دايمًا لو فيه إنترنت، ونستخدم الكاش بس لو الشبكة فشلت (offline)
    e.respondWith(
      fetch(e.request).then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
        }
        return res;
      }).catch(() => caches.match(e.request))
    );
  } else {
    // Cache-first للصور والملفات الثابتة اللي مش بتتغير كتير
    e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request).then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
        }
        return res;
      }))
    );
  }
});

// Firebase Messaging
importScripts('https://www.gstatic.com/firebasejs/10.7.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.7.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyBIVtK3tNHSnQW6Pfq-cZgSvLmTX6kaeTk",
  authDomain: "mateen-a122d.firebaseapp.com",
  projectId: "mateen-a122d",
  storageBucket: "mateen-a122d.firebasestorage.app",
  messagingSenderId: "90050379590",
  appId: "1:90050379590:web:a10d71638f09837cef2f47"
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage(payload => {
  self.registration.showNotification(payload.notification?.title || 'متين', {
    body: payload.notification?.body || '',
    icon: BASE + 'logo.png',
    badge: BASE + 'favicon.ico',
    dir: 'rtl',
    lang: 'ar',
    data: payload.data
  });
});
