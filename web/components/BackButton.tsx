'use client';
export default function BackButton() {
  return (
    <button
      onClick={() => (history.length > 1 ? history.back() : (window.location.href = 'home.html'))}
      className="nav-back-btn" aria-label="رجوع"
      style={{ position: 'fixed', top: 16, left: 16, zIndex: 1000, background: 'rgba(44,26,14,0.85)', border: 'none', borderRadius: '50%', width: 38, height: 38, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#e8c96a', fontSize: 18, boxShadow: '0 2px 10px rgba(0,0,0,0.2)' }}>
      <i className="ti ti-arrow-right" />
    </button>
  );
}
