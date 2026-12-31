// nav.js — loads Navigation bar across all pages

function renderNav(activePage) {
  const links = [
    { href: 'home.html',    label: 'الرئيسية' },
    { href: 'about.html',   label: 'عن البرنامج' },
    { href: 'courses.html', label: 'المسارات العلمية' },
    { href: 'library.html', label: 'المكتبة' },
    { href: 'news.html',    label: 'الأخبار' },
    { href: 'home.html#contact', label: 'تواصل معنا' },
  ];

  // Check if user is logged in via Firebase localStorage key
  const isLoggedIn = _navIsLoggedIn();

  const navHTML = `
<nav>
  <a href="home.html" class="nav-logo" style="text-decoration:none">
    <img src="../logo.png" alt="متين" style="width:38px;height:38px;border-radius:50%;object-fit:cover;border:1.5px solid var(--gold);background:#fff;">
    <div>
      <div class="nav-brand">برنامج متين العلمي</div>
      <div class="nav-tagline">نحو بناء علميٍّ متين</div>
    </div>
  </a>
  <div class="nav-shuraka"><img src="../shuraka-logo.png" alt="شركاء الخير" class="nav-shuraka-img"/></div>
  <ul class="nav-links">
    ${links.map(l => `<li><a href="${l.href}"${activePage === l.href ? ' class="active"' : ''}>${l.label}</a></li>`).join('\n    ')}
  </ul>
  <div class="nav-btns"${isLoggedIn ? ' style="display:none"' : ''} id="navBtnsRendered">
    <a href="login.html" class="btn-admin"><i class="ti ti-dashboard"></i> لوحة الإدارة</a>
    <a href="login.html" class="btn-outline"><i class="ti ti-user"></i> تسجيل الدخول</a>
    <button class="btn-solid" onclick="document.getElementById('reg-modal')?.classList.add('open')">التسجيل في البرنامج</button>
  </div>
  <button onclick="typeof startPageTour==='function'&&startPageTour()" title="جولة تعريفية"
    id="navTourBtn"
    style="background:none;border:none;color:rgba(255,255,255,0.85);font-size:18px;cursor:pointer;padding:6px 8px;display:flex;align-items:center;flex-shrink:0;">❓</button>
  <button class="nav-toggle" aria-label="Open sidebar menu" onclick="document.querySelector('.nav-links').classList.toggle('open')">
    <i class="ti ti-menu-2"></i>
  </button>
</nav>`;

  const placeholder = document.getElementById('nav-placeholder');
  if (placeholder) {
    placeholder.outerHTML = navHTML;
  }
  // Hide tour button if page has no tour
  setTimeout(() => {
    const tourBtn = document.getElementById('navTourBtn');
    if (tourBtn && typeof startPageTour !== 'function') tourBtn.style.display = 'none';
  }, 300);
}

function _navIsLoggedIn() {
  // Firebase stores auth session in localStorage with key matching firebaseLocalStorage
  // Key pattern: "firebase:authUser:<API_KEY>:[DEFAULT]"
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('firebase:authUser:')) {
        const val = localStorage.getItem(key);
        if (val && val !== 'null') return true;
      }
    }
  } catch(e) {}
  return false;
}

// Auto-run if nav-placeholder exists and renderNav isn't called manually
async function _addAdminBtn() {
  const page = location.pathname.split('/').pop() || 'home.html';
  const onHome = (page === 'home.html' || page === '');
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith('firebase:authUser:'));
    if (!keys.length) return;
    const userData = JSON.parse(localStorage.getItem(keys[0]));
    if (!userData?.uid) return;
    const { initializeApp, getApps } = await import('https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js');
    const { getFirestore, doc, getDoc } = await import('https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js');
    const { FIREBASE_CONFIG } = await import('./config.js');
    const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
    const db = getFirestore(app);
    const snap = await getDoc(doc(db, 'users', userData.uid));
    if (!snap.exists() || snap.data().role !== 'admin') return;
    const navBtns = document.querySelector('.nav-btns');
    if (!navBtns) return;
    if (document.getElementById('navHubBtn')) return;
    const hub = document.createElement('a');
    hub.id = 'navHubBtn';
    hub.href = 'admin.html#tools';
    hub.className = 'btn-outline';
    hub.innerHTML = '<i class="ti ti-tools"></i> مركز الإدارة';
    navBtns.prepend(hub);
    if (onHome) {
      const btn = document.createElement('a');
      btn.href = 'admin.html';
      btn.className = 'btn-admin';
      btn.innerHTML = '<i class="ti ti-dashboard"></i> لوحة الإدارة';
      navBtns.prepend(btn);
    }
  } catch(e) {}
}

// حجب الصفحات حسب خريطة الصلاحيات (settings/accessConfig.blockPages). بيشتغل على اللي سجّل دخول بس،
// والإدارة وصفحتي home/login ما بيتحجبوش أبدًا. البيانات نفسها محمية بقواعد Firestore.
async function _enforcePageAccess() {
  try {
    const page = (location.pathname.split('/').pop() || 'home.html').replace(/\.html$/, '');
    if (!page || ['home', 'login', 'index'].includes(page)) return;
    const keys = Object.keys(localStorage).filter(k => k.startsWith('firebase:authUser:'));
    if (!keys.length) return;
    const u = JSON.parse(localStorage.getItem(keys[0]) || 'null');
    if (!u || !u.uid) return;
    let c = null;
    try { c = JSON.parse(sessionStorage.getItem('mateenAccess:' + u.uid) || 'null'); } catch (e) {}
    if (!c || Date.now() - c.t > 300000) {
      const { initializeApp, getApps } = await import('https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js');
      const { getFirestore, doc, getDoc } = await import('https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js');
      const { FIREBASE_CONFIG } = await import('./config.js');
      const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
      const db = getFirestore(app);
      const [me, cfg] = await Promise.all([getDoc(doc(db, 'users', u.uid)), getDoc(doc(db, 'settings', 'accessConfig'))]);
      c = { t: Date.now(), role: me.exists() ? (me.data().role || 'student') : '', block: cfg.exists() ? (cfg.data().blockPages || {}) : {} };
      try { sessionStorage.setItem('mateenAccess:' + u.uid, JSON.stringify(c)); } catch (e) {}
    }
    if (c.role && c.role !== 'admin' && (c.block[page] || []).indexOf(c.role) !== -1) location.replace('home.html');
  } catch (e) {}
}

addEventListener('DOMContentLoaded', function() {
  _enforcePageAccess();
  if (document.getElementById('nav-placeholder')) {
    const page = location.pathname.split('/').pop() || 'home.html';
    renderNav(page);
    _addAdminBtn();
  }
});
