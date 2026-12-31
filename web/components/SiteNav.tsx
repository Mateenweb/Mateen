'use client';
import { useEffect, useState } from 'react';

// شريط التنقل — نفس شكل js/nav.js القديم (renderNav + _addAdminBtn)
const LINKS = [
  { href: 'home.html', label: 'الرئيسية' },
  { href: 'about.html', label: 'عن البرنامج' },
  { href: 'courses.html', label: 'المسارات العلمية' },
  { href: 'library.html', label: 'المكتبة' },
  { href: 'news.html', label: 'الأخبار' },
  { href: 'home.html#contact', label: 'تواصل معنا' },
];

function isLoggedIn(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('firebase:authUser:') && localStorage.getItem(key) && localStorage.getItem(key) !== 'null') return true;
    }
  } catch {}
  return false;
}

export default function SiteNav({ active }: { active: string }) {
  const [logged, setLogged] = useState(false);
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    setLogged(isLoggedIn());
    (async () => {
      try {
        const keys = Object.keys(localStorage).filter(k => k.startsWith('firebase:authUser:'));
        if (!keys.length) return;
        const u = JSON.parse(localStorage.getItem(keys[0]) || 'null');
        if (!u?.uid) return;
        // نفس وحدات Firebase اللي بتستخدمها السكريبتات القديمة (نفس الرابط = نفس النسخة)
        const { initializeApp, getApps } = await import(/* webpackIgnore: true */ 'https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js' as string);
        const { getFirestore, doc, getDoc } = await import(/* webpackIgnore: true */ 'https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js' as string);
        const { FIREBASE_CONFIG } = await import(/* webpackIgnore: true */ '/js/config.js' as string);
        const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
        const snap = await getDoc(doc(getFirestore(app), 'users', u.uid));
        if (snap.exists() && snap.data().role === 'admin') setAdmin(true);
      } catch {}
    })();
  }, []);

  return (
    <nav>
      <a href="home.html" className="nav-logo" style={{ textDecoration: 'none' }}>
        <img src="/logo.png" alt="متين" style={{ width: 38, height: 38, borderRadius: '50%', objectFit: 'cover', border: '1.5px solid var(--gold)', background: '#fff' }} />
        <div>
          <div className="nav-brand">برنامج متين العلمي</div>
          <div className="nav-tagline">نحو بناء علميٍّ متين</div>
        </div>
      </a>
      <div className="nav-shuraka"><img src="/shuraka-logo.png" alt="شركاء الخير" className="nav-shuraka-img" /></div>
      <ul className="nav-links">
        {LINKS.map(l => (
          <li key={l.href}><a href={l.href} className={active === l.href ? 'active' : undefined}>{l.label}</a></li>
        ))}
      </ul>
      <div className="nav-btns" id="navBtnsRendered" style={logged || admin ? (admin ? undefined : { display: 'none' }) : undefined}>
        {admin && <a href="admin.html#tools" className="btn-outline" id="navHubBtn"><i className="ti ti-tools" /> مركز الإدارة</a>}
        {!logged && <a href="login.html" className="btn-admin"><i className="ti ti-dashboard" /> لوحة الإدارة</a>}
        {!logged && <a href="login.html" className="btn-outline"><i className="ti ti-user" /> تسجيل الدخول</a>}
        {!logged && <button className="btn-solid" onClick={() => document.getElementById('reg-modal')?.classList.add('open')}>التسجيل في البرنامج</button>}
      </div>
      <button className="nav-toggle" aria-label="Open sidebar menu" onClick={() => document.querySelector('.nav-links')?.classList.toggle('open')}>
        <i className="ti ti-menu-2" />
      </button>
    </nav>
  );
}
