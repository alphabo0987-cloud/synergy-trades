class SynergySiteFooter extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;

    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; }
        * { box-sizing: border-box; }
        footer {
          padding: 42px 24px 22px;
          border-top: 1px solid rgba(255,255,255,.12);
          background: #080b3d;
          color: #cbd5e1;
          font: 14px/1.5 "Outfit", system-ui, -apple-system, sans-serif;
        }
        .inner { width: min(1120px, 100%); margin: 0 auto; }
        .grid {
          display: grid;
          grid-template-columns: 1.5fr repeat(4, minmax(0, 1fr));
          gap: 28px;
        }
        .brand-name { display: inline-block; margin-bottom: 10px; color: #fff; font-size: 19px; font-weight: 600; }
        .brand-copy { max-width: 240px; margin: 0 0 12px; color: #9ca3af; }
        .group h2 { margin: 0 0 12px; color: #fff; font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
        ul { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
        a { color: inherit; text-decoration: none; }
        a:hover { color: #fff; text-decoration: underline; }
        .email { overflow-wrap: anywhere; }
        .bottom {
          display: flex;
          justify-content: space-between;
          gap: 16px;
          margin-top: 32px;
          padding-top: 18px;
          border-top: 1px solid rgba(255,255,255,.12);
          color: #9ca3af;
          font-size: 12px;
        }
        @media (max-width: 820px) {
          .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
          .brand { grid-column: 1 / -1; }
        }
        @media (max-width: 560px) {
          footer { padding: 32px 18px 20px; }
          .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 18px; }
          .brand { grid-column: 1 / -1; }
          .bottom { flex-direction: column; }
        }
        @media (max-width: 340px) {
          .grid { grid-template-columns: 1fr; }
          .brand { grid-column: auto; }
        }
        :host-context(body.light-mode) footer,
        :host-context(body:not(.dark-mode):not(:has(.site-drawer))) footer { border-color: #cbd5e1; background: #eaf0f7; color: #475569; }
        :host-context(body.light-mode) .brand-name,
        :host-context(body.light-mode) .group h2,
        :host-context(body:not(.dark-mode):not(:has(.site-drawer))) .brand-name,
        :host-context(body:not(.dark-mode):not(:has(.site-drawer))) .group h2 { color: #0f172a; }
        :host-context(body.light-mode) .brand-copy,
        :host-context(body.light-mode) .bottom,
        :host-context(body:not(.dark-mode):not(:has(.site-drawer))) .brand-copy,
        :host-context(body:not(.dark-mode):not(:has(.site-drawer))) .bottom { color: #64748b; }
        :host-context(body.light-mode) .bottom,
        :host-context(body:not(.dark-mode):not(:has(.site-drawer))) .bottom { border-color: #cbd5e1; }
        :host-context(body.light-mode) a:hover,
        :host-context(body:not(.dark-mode):not(:has(.site-drawer))) a:hover { color: #0369a1; }
      </style>
      <footer>
        <div class="inner">
          <div class="grid">
            <section class="brand">
              <a class="brand-name" href="index.html" style="display:inline-flex;align-items:center;gap:9px"><svg width="24" height="24" viewBox="0 0 64 64" aria-hidden="true" style="flex:none;border-radius:6px"><defs><linearGradient id="synergyFooterGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#087f75"/><stop offset="100%" stop-color="#38c7b5"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="#0b1423" stroke="rgba(56,199,181,0.35)" stroke-width="2"/><path d="M16 40 L27 28 L35 35 L48 20" fill="none" stroke="url(#synergyFooterGrad)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M39 20 H48 V29" fill="none" stroke="url(#synergyFooterGrad)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg><span>SynergyechoTrade</span></a>
              <p class="brand-copy">Market information and trading tools to help you make informed decisions.</p>
              <a class="email" href="mailto:synergyechotrades@gmail.com" style="display:inline-flex;align-items:center;gap:7px"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg><span>synergyechotrades@gmail.com</span></a>
            </section>
            <nav class="group" aria-label="Markets">
              <h2>Markets</h2>
              <ul>
                <li><a href="trading.html">Trading</a></li>
                <li><a href="crypto-trading.html">Crypto</a></li>
                <li><a href="stocks-trading.html">Stocks</a></li>
                <li><a href="forex-trading.html">Forex</a></li>
                <li><a href="copy-trading.html">Copy Trading</a></li>
              </ul>
            </nav>
            <nav class="group" aria-label="Company">
              <h2>Company</h2>
              <ul>
                <li><a href="about-us.html">About Us</a></li>
                <li><a href="reviews.html">Reviews</a></li>
                <li><a href="faqs.html">FAQs</a></li>
                <li><a href="contact.html">Contact</a></li>
              </ul>
            </nav>
            <nav class="group" aria-label="Resources">
              <h2>Resources</h2>
              <ul>
                <li><a href="plans.html">Plans</a></li>
                <li><a href="buy-crypto.html">Buy Crypto</a></li>
                <li><a href="live-trading.html">Live Trading</a></li>
                <li><a href="responsible-trading.html">Responsible Trading</a></li>
              </ul>
            </nav>
            <nav class="group" aria-label="Policies">
              <h2>Policies</h2>
              <ul>
                <li><a href="terms-and-conditions.html">Terms &amp; Conditions</a></li>
                <li><a href="privacy-policy.html">Privacy Policy</a></li>
                <li><a href="cookie-policy.html">Cookie Policy</a></li>
                <li><a href="aml-policy.html">AML Policy</a></li>
              </ul>
            </nav>
          </div>
          <div class="bottom">
            <span>© ${new Date().getFullYear()} SynergyechoTrade. All rights reserved.</span>
            <a href="contact.html">Contact us</a>
          </div>
        </div>
      </footer>
    `;
  }
}

if (!customElements.get('synergy-site-footer')) {
  customElements.define('synergy-site-footer', SynergySiteFooter);
}

const existingFooter = document.querySelector('footer');
const sharedFooter = document.createElement('synergy-site-footer');
if (existingFooter) {
  existingFooter.replaceWith(sharedFooter);
} else {
  document.body.append(sharedFooter);
}
