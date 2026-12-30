// track.js — المسار المسجّل: جدول إتاحة + فتح بالترتيب + تتبّع إنجاز
import { initializeApp, getApps, getApp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, addDoc, updateDoc,
         deleteDoc, setDoc, query, orderBy, serverTimestamp, Timestamp, arrayUnion }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";

const app  = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db   = getFirestore(app);

const $app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let me = null, role = null, myName = '';
const canManage = () => ['admin', 'supervisor', 'teacher'].includes(role);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = ts => ts?.toDate ? ts.toDate().toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const toLocalInput = ts => {
  if (!ts?.toDate) return '';
  const d = ts.toDate(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

onAuthStateChanged(auth, async user => {
  if (!user) {
    $app.innerHTML = `<div class="tk-card tk-empty">سجّلي الدخول لعرض المسار المسجّل.<br><br><a class="tk-btn" href="login.html">تسجيل الدخول</a></div>`;
    return;
  }
  me = user;
  const snap = await getDoc(doc(db, 'users', user.uid));
  const d = snap.exists() ? snap.data() : {};
  role = d.role || null; myName = d.name || '';
  if (d.status && d.status !== 'active') {
    $app.innerHTML = `<div class="tk-card tk-empty">حسابك قيد المراجعة.</div>`; return;
  }
  params.get('t') ? showTrack(params.get('t')) : showList();
});

// ───────────────────────── قائمة المسارات ─────────────────────────
async function showList() {
  $app.innerHTML = `<div class="tk-empty">جارٍ التحميل…</div>`;
  const snap = await getDocs(query(collection(db, 'tracks'), orderBy('createdAt', 'desc')));
  const tracks = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                          .filter(t => canManage() || t.published !== false);
  let html = '';
  if (canManage()) html += `
    <div class="tk-card tk-form">
      <h3>➕ مسار جديد</h3>
      <input id="nT" placeholder="اسم المسار (مثال: مسار التفسير المسجّل)"/>
      <input id="nS" placeholder="المادة"/>
      <textarea id="nD" rows="2" placeholder="وصف مختصر"></textarea>
      <button class="tk-btn" id="addTrack">إنشاء المسار</button>
    </div>`;
  html += tracks.length ? tracks.map(t => `
    <div class="tk-card">
      <h3>${esc(t.title)} ${t.published === false ? '<span class="tk-badge lock">مسودة</span>' : ''}</h3>
      <div class="tk-sub">${esc(t.subject || '')}${t.description ? ' — ' + esc(t.description) : ''}</div>
      <div class="tk-actions"><a class="tk-btn" href="track.html?t=${t.id}">فتح المسار</a></div>
    </div>`).join('') : `<div class="tk-card tk-empty">لا توجد مسارات بعد.</div>`;
  $app.innerHTML = html;
  document.getElementById('addTrack')?.addEventListener('click', async () => {
    const title = document.getElementById('nT').value.trim();
    if (!title) return alert('اكتبي اسم المسار');
    const ref = await addDoc(collection(db, 'tracks'), {
      title, subject: document.getElementById('nS').value.trim(),
      description: document.getElementById('nD').value.trim(),
      published: true, createdAt: serverTimestamp(), createdBy: me.uid
    });
    location.href = `track.html?t=${ref.id}`;
  });
}

// ───────────────────────── صفحة مسار ─────────────────────────
async function showTrack(tid) {
  $app.innerHTML = `<div class="tk-empty">جارٍ التحميل…</div>`;
  const tSnap = await getDoc(doc(db, 'tracks', tid));
  if (!tSnap.exists()) { $app.innerHTML = `<div class="tk-card tk-empty">المسار غير موجود.</div>`; return; }
  const track = tSnap.data();

  const lSnap = await getDocs(query(collection(db, 'tracks', tid, 'lessons'), orderBy('order', 'asc')));
  const lessons = lSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  let done = new Set();
  if (!canManage()) {
    const pSnap = await getDoc(doc(db, 'tracks', tid, 'progress', me.uid));
    if (pSnap.exists()) done = new Set(pSnap.data().completed || []);
  }

  const now = new Date();
  // حالة كل درس: done | open | wait-prev | wait-date
  const state = (l, i) => {
    if (done.has(l.id)) return 'done';
    if (i > 0 && !done.has(lessons[i - 1].id)) return 'wait-prev';
    if (l.releaseAt?.toDate && l.releaseAt.toDate() > now) return 'wait-date';
    return 'open';
  };

  const total = lessons.length, cnt = lessons.filter(l => done.has(l.id)).length;
  const pct = total ? Math.round(cnt / total * 100) : 0;

  let html = `
    <div class="tk-actions" style="margin:0 0 12px"><a class="tk-btn alt" href="track.html"><i class="ti ti-arrow-right"></i> كل المسارات</a></div>
    <div class="tk-card">
      <h3>${esc(track.title)}</h3>
      <div class="tk-sub">${esc(track.subject || '')}${track.description ? ' — ' + esc(track.description) : ''}</div>
      ${canManage() ? '' : `<div class="tk-bar"><i style="width:${pct}%"></i></div>
      <div class="tk-sub">أنجزتِ ${cnt} من ${total} (${pct}%)</div>`}
    </div>`;

  if (canManage()) html += lessonForm();

  html += lessons.length ? lessons.map((l, i) => {
    const s = canManage() ? 'manage' : state(l, i);
    const badge = {
      done: '<span class="tk-badge ok">✔ مكتمل</span>',
      open: '<span class="tk-badge ok">متاح الآن</span>',
      'wait-prev': '<span class="tk-badge lock">🔒 أكملي الدرس السابق أولاً</span>',
      'wait-date': `<span class="tk-badge lock">🔒 يُفتح في ${fmt(l.releaseAt)}</span>`,
      manage: l.releaseAt ? `<span class="tk-badge">📅 ${fmt(l.releaseAt)}</span>` : '<span class="tk-badge">بدون موعد</span>'
    }[s];
    const locked = s === 'wait-prev' || s === 'wait-date';
    const actions = locked ? '' : `
      <div class="tk-actions">
        ${l.url ? `<a class="tk-btn" target="_blank" rel="noopener noreferrer" href="${esc(l.url)}"><i class="ti ti-player-play"></i> ${l.type === 'تسجيل صوتي' ? 'استماع' : 'مشاهدة'}</a>` : ''}
        ${s === 'open' ? `<button class="tk-btn alt" data-done="${l.id}">✔ أنهيت هذا الدرس</button>` : ''}
        ${s === 'manage' ? `<button class="tk-btn alt" data-edit="${l.id}">تعديل</button><button class="tk-btn danger" data-del="${l.id}">حذف</button>` : ''}
      </div>`;
    return `<div class="tk-card tk-lesson ${s === 'done' ? 'done' : ''} ${locked ? 'locked' : ''}">
      <div class="tk-num">${s === 'done' ? '✔' : l.order ?? i + 1}</div>
      <div class="tk-body">
        <b>${esc(l.title)}</b> ${badge}
        ${l.description ? `<div class="tk-sub" style="margin-top:4px">${esc(l.description)}</div>` : ''}
        ${actions}
      </div></div>`;
  }).join('') : `<div class="tk-card tk-empty">لا توجد دروس بعد.</div>`;

  if (canManage()) html += `<div class="tk-card" id="progBox"><h3>📊 تقدّم الطالبات</h3><div class="tk-sub">جارٍ التحميل…</div></div>`;
  $app.innerHTML = html;

  // إنهاء درس (للطالبة)
  $app.querySelectorAll('[data-done]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    const ref = doc(db, 'tracks', tid, 'progress', me.uid);
    const lid = b.dataset.done;
    const exists = (await getDoc(ref)).exists();
    if (exists) await updateDoc(ref, { completed: arrayUnion(lid), updatedAt: serverTimestamp() });
    else await setDoc(ref, { completed: [lid], name: myName, updatedAt: serverTimestamp() });
    showTrack(tid);
  }));

  if (!canManage()) return;
  wireManage(tid, lessons);
  loadProgress(tid, lessons);
}

function lessonForm(l = {}) {
  return `<div class="tk-card tk-form" id="lessonForm" data-id="${l.id || ''}">
    <h3>${l.id ? '✏️ تعديل درس' : '➕ إضافة درس'}</h3>
    <div class="tk-row">
      <input id="lTitle" placeholder="عنوان الدرس" value="${esc(l.title || '')}"/>
      <input id="lOrder" type="number" min="1" placeholder="الترتيب (1، 2، 3…)" value="${esc(l.order ?? '')}"/>
    </div>
    <div class="tk-row">
      <select id="lType">
        ${['محاضرة','فيديو','تسجيل صوتي','ملخص'].map(t => `<option ${l.type === t ? 'selected' : ''}>${t}</option>`).join('')}
      </select>
      <input id="lRelease" type="datetime-local" value="${toLocalInput(l.releaseAt)}" title="موعد الإتاحة"/>
    </div>
    <input id="lUrl" placeholder="رابط الدرس (يوتيوب / درايف / رابط مباشر)" value="${esc(l.url || '')}"/>
    <textarea id="lDesc" rows="2" placeholder="وصف (اختياري)">${esc(l.description || '')}</textarea>
    <div class="tk-sub" style="margin-bottom:8px">موعد الإتاحة اختياري. الدرس يُفتح عند حلول الموعد وبعد إتمام السابق.</div>
    <button class="tk-btn" id="saveLesson">${l.id ? 'حفظ التعديل' : 'إضافة الدرس'}</button>
  </div>`;
}

function wireManage(tid, lessons) {
  document.getElementById('saveLesson').addEventListener('click', async () => {
    const f = document.getElementById('lessonForm');
    const title = document.getElementById('lTitle').value.trim();
    const url = document.getElementById('lUrl').value.trim();
    if (!title) return alert('اكتبي عنوان الدرس');
    if (url && !/^https?:\/\//i.test(url)) return alert('الرابط لازم يبدأ بـ https://');
    const rel = document.getElementById('lRelease').value;
    const data = {
      title, url,
      order: Number(document.getElementById('lOrder').value) || lessons.length + 1,
      type: document.getElementById('lType').value,
      description: document.getElementById('lDesc').value.trim(),
      releaseAt: rel ? Timestamp.fromDate(new Date(rel)) : null
    };
    const id = f.dataset.id;
    if (id) await updateDoc(doc(db, 'tracks', tid, 'lessons', id), data);
    else await addDoc(collection(db, 'tracks', tid, 'lessons'), { ...data, createdAt: serverTimestamp() });
    showTrack(tid);
  });
  $app.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const l = lessons.find(x => x.id === b.dataset.edit);
    document.getElementById('lessonForm').outerHTML = lessonForm(l);
    wireManage(tid, lessons);
    document.getElementById('lessonForm').scrollIntoView({ behavior: 'smooth' });
  }));
  $app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('حذف هذا الدرس؟')) return;
    await deleteDoc(doc(db, 'tracks', tid, 'lessons', b.dataset.del));
    showTrack(tid);
  }));
}

async function loadProgress(tid, lessons) {
  const box = document.getElementById('progBox');
  try {
    const snap = await getDocs(collection(db, 'tracks', tid, 'progress'));
    const ids = new Set(lessons.map(l => l.id));
    const rows = snap.docs.map(d => {
      const x = d.data(), n = (x.completed || []).filter(i => ids.has(i)).length;
      return `<tr><td>${esc(x.name || d.id.slice(0, 6))}</td><td>${n} / ${lessons.length}</td>
              <td>${lessons.length ? Math.round(n / lessons.length * 100) : 0}%</td></tr>`;
    });
    box.innerHTML = `<h3>📊 تقدّم الطالبات</h3>` + (rows.length
      ? `<table class="tk-t"><tr><th>الطالبة</th><th>المنجز</th><th>النسبة</th></tr>${rows.join('')}</table>`
      : `<div class="tk-sub">لم تبدأ أي طالبة بعد.</div>`);
  } catch (e) { box.innerHTML = `<h3>📊 تقدّم الطالبات</h3><div class="tk-sub">تعذّر التحميل.</div>`; }
}
