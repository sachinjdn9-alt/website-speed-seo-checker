export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <header className="brandbar">
        <div className="wrap">
          <a href="/" aria-label="Shiviteq Speed and SEO Checker home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/shiviteq-logo.png" alt="Shiviteq" />
          </a>
          <div className="brand-actions">
            <a className="site" href="/#pricing">Pricing</a>
            <a className="site" href="/">Check a site</a>
          </div>
        </div>
      </header>
      <main className="wrap legal-page">
        <h1>{title}</h1>
        <p className="muted">Shiviteq Speed &amp; SEO Checker · Last updated 26 December 2026</p>
        {children}
      </main>
      <footer className="wrap legal-footer">
        <span>© Shiviteq · Speed &amp; SEO Checker</span>
        <span className="legal-links">
          <a href="/terms">Terms</a>
          <a href="/privacy">Privacy</a>
          <a href="/refund">Refund</a>
          <a href="/contact">Contact</a>
          <a href="mailto:support@shiviteq.co.in">support@shiviteq.co.in</a>
        </span>
      </footer>
    </>
  );
}
