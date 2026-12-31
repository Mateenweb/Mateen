import Script from 'next/script';

// السكريبتات القديمة المشتركة (حارس الصلاحيات في nav.js، الإشعارات، الـ Service Worker)
const V = '?v=20260723';
export default function LegacyScripts() {
  return (
    <>
      <Script src={`/js/nav.js${V}`} strategy="afterInteractive" />
      <Script src={`/js/notifications.js${V}`} type="module" strategy="afterInteractive" />
      <Script src={`/js/sw-register.js${V}`} strategy="afterInteractive" />
    </>
  );
}
