// بينسخ ملفات الموقع الحالي (css/js/libs والصور) جوه web/public عشان الصفحات الجديدة تشتغل محليًا (npm run dev).
// في النشر الفعلي مش بنستخدم النسخ دي: الـ CI بينسخ html/ و _next/ بس فوق الموقع.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
mkdirSync(pub, { recursive: true });
for (const d of ['css', 'js', 'libs']) if (existsSync(join(root, d))) cpSync(join(root, d), join(pub, d), { recursive: true });
for (const f of ['logo.png', 'logo_transparent.png', 'shuraka-logo.png', 'star-ornament.png', 'star-ornament-transparent.png', 'hero-bg.png', 'hero-bg2.png', 'favicon.ico', 'manifest.json'])
  if (existsSync(join(root, f))) cpSync(join(root, f), join(pub, f));
console.log('assets synced');
