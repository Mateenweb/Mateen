export default function Footer() {
  return (
    <footer>
      <div className="footer-logo">
        <img alt="متين" src="/logo.png" width={40} height={40} style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', border: '1.5px solid var(--gold)', background: '#fff' }} />
        <span style={{ color: 'rgba(255,255,255,0.8)', fontFamily: 'Amiri,serif', fontSize: 14 }}>متين العلمي</span>
      </div>
      <div className="footer-dua">اللهم علمنا ما ينفعنا وانفعنا بما علمتنا</div>
      <div className="footer-social">
        <a href="#"><i className="ti ti-brand-telegram" /></a>
        <a href="https://x.com/programMateen?t=HENBpRB5qS0lFAyW4d10mg&s=35" target="_blank" rel="noopener"><i className="ti ti-brand-twitter" /></a>
        <a href="https://www.instagram.com/programmateen?igsh=cXZtNGd1c2Voa3p3" target="_blank" rel="noopener"><i className="ti ti-brand-instagram" /></a>
      </div>
    </footer>
  );
}
