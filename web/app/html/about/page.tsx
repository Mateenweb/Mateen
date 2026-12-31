import type { Metadata } from 'next';
import Basmala from '@/components/Basmala';
import SiteNav from '@/components/SiteNav';
import BackButton from '@/components/BackButton';
import Footer from '@/components/Footer';
import LegacyScripts from '@/components/LegacyScripts';
import { ABOUT_ITEMS } from '@/lib/about-items';

const URL_ = 'https://mateen.academy/html/about.html';
const DESC = 'تعرّفي على برنامج متين العلمي: رسالتنا وأهدافنا في تقديم تعليم إسلامي أصيل من القرآن والسنة، لتحصين المسلمة في زمن الفتن.';

export const metadata: Metadata = {
  title: 'عن البرنامج — متين العلمي',
  description: DESC,
  keywords: ['عن برنامج متين', 'رسالة متين', 'تعليم إسلامي أصيل'],
  alternates: { canonical: URL_ },
  openGraph: { title: 'عن برنامج متين العلمي', description: 'رسالتنا في تقديم تعليم إسلامي أصيل من القرآن والسنة', url: URL_, images: ['/logo.png'] },
  twitter: { card: 'summary', title: 'عن برنامج متين العلمي', description: DESC, images: ['/logo.png'] },
};

const card = { background: 'white', borderRadius: 16, padding: '28px 32px', border: '1px solid var(--border)', display: 'flex', alignItems: 'flex-start', gap: 20, boxShadow: '0 2px 12px rgba(0,0,0,0.05)' } as const;
const circle = { width: 52, height: 52, borderRadius: '50%', background: 'var(--beige)', border: '2px solid var(--gold)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, flexShrink: 0 } as const;

export default function AboutPage() {
  const ld = {
    '@context': 'https://schema.org', '@type': 'AboutPage', name: 'عن برنامج متين العلمي', url: URL_, inLanguage: 'ar',
    isPartOf: { '@type': 'WebSite', name: 'برنامج متين العلمي', url: 'https://mateen.academy/' },
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <Basmala />
      <SiteNav active="about.html" />
      <BackButton />
      <div className="main-wrap" style={{ maxWidth: 800, margin: '48px auto', padding: '0 20px' }}>
        <div style={{ textAlign: 'center', marginBottom: 40 }}>
          <div style={{ fontFamily: 'Amiri,serif', fontSize: 15, color: 'var(--gold-dark)', marginBottom: 10 }}>✦ التعريف بالبرنامج ✦</div>
          <h1 style={{ fontFamily: 'Amiri,serif', fontSize: 'clamp(26px,4vw,42px)', color: 'var(--green-dark)', marginBottom: 12 }}>برنامج متين العلمي</h1>
          <p style={{ fontSize: 16, color: 'var(--text-mid)', lineHeight: 1.8 }}>برنامج علمي يهدف لتحصين المسلمة في زمن الفتن، من خلال جملة من الأمور:</p>
          <div style={{ width: 60, height: 3, background: 'var(--gold)', margin: '16px auto 0', borderRadius: 2 }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {ABOUT_ITEMS.map(it => (
            <div key={it.h} style={card}>
              <div style={circle}>{it.icon}</div>
              <div>
                <div style={{ fontFamily: 'Amiri,serif', fontSize: 20, color: 'var(--green-dark)', fontWeight: 700, marginBottom: 6 }}>{it.h}</div>
                <div style={{ fontSize: 17, color: 'var(--text-dark)', lineHeight: 1.8 }}>{it.t}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <Footer />
      <LegacyScripts />
    </>
  );
}
