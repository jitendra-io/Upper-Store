import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckIcon } from '../components/Icons';
import { POLICY_DEFINITIONS, STORE_BRAND } from '../data/storeGovernance';
import logoImg from '../assets/logo.jpg';
import './Policies.css';

const StoreIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path>
    <line x1="3" y1="6" x2="21" y2="6"></line>
    <path d="M16 10a4 4 0 0 1-8 0"></path>
  </svg>
);

const LockIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
    <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
  </svg>
);

const TermsIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
    <polyline points="14 2 14 8 20 8"></polyline>
    <line x1="16" y1="13" x2="8" y2="13"></line>
    <line x1="16" y1="17" x2="8" y2="17"></line>
    <polyline points="10 9 9 9 8 9"></polyline>
  </svg>
);

const ShieldIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
  </svg>
);

const DownloadPdfIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '6px', verticalAlign: 'middle' }}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
    <polyline points="7 10 12 15 17 10"></polyline>
    <line x1="12" y1="15" x2="12" y2="3"></line>
  </svg>
);

const CopyIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '5px', verticalAlign: 'middle' }}>
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
  </svg>
);

const ICON_MAP = {
  store: StoreIcon,
  privacy: LockIcon,
  terms: TermsIcon,
  conduct: ShieldIcon,
};

const POLICIES_DATA = Object.fromEntries(
  Object.entries(POLICY_DEFINITIONS).map(([key, def]) => [
    key,
    { ...def, iconComponent: ICON_MAP[key] || ShieldIcon },
  ])
);

const Policies = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('store');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedSection, setCopiedSection] = useState(null);
  const [pdfFeedback, setPdfFeedback] = useState('');
  const copyTimeoutRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  // Validate hash against allowed policy tabs
  useEffect(() => {
    const hash = location.hash.replace('#', '').trim().toLowerCase();
    if (hash && POLICIES_DATA[hash]) {
      setActiveTab(hash);
    } else if (hash) {
      setActiveTab('store');
    }
    setPdfFeedback('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [location.hash]);

  const handleTabChange = (tabKey) => {
    if (!POLICIES_DATA[tabKey]) return;
    setActiveTab(tabKey);
    setPdfFeedback('');
    navigate(`/policies#${tabKey}`, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopyText = (text, idx) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedSection(idx);
    if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    copyTimeoutRef.current = setTimeout(() => setCopiedSection(null), 2000);
  };

  const currentPolicy = POLICIES_DATA[activeTab] || POLICIES_DATA.store;
  const CurrentIcon = currentPolicy.iconComponent;

  const cleanQuery = searchQuery.trim().toLowerCase();
  const filteredSections = currentPolicy.sections.filter((s) => {
    if (!cleanQuery) return true;
    return s.title.toLowerCase().includes(cleanQuery) || s.content.toLowerCase().includes(cleanQuery);
  });

  const handleDownloadPdf = () => {
    if (filteredSections.length === 0) {
      setPdfFeedback('Cannot download PDF while search results are empty. Clear your search filter first.');
      return;
    }
    setPdfFeedback('');
    const prevTitle = document.title;
    document.title = `${STORE_BRAND.name} - ${currentPolicy.title}`;

    const restoreTitle = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);
    window.print();
    setTimeout(restoreTitle, 1500);
  };

  return (
    <div className="policies-page-container">
      {/* HEADER HERO */}
      <header className="policies-header">
        <div className="policies-badge">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '6px', verticalAlign: 'middle' }}>
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
          </svg>
          Legal &amp; Governance Center
        </div>
        <h1>Store <span className="crimson-highlight">Policies</span> &amp; Terms</h1>
        <p className="policies-subtitle">
          Unified platform standards, consent commitments, licensing terms, and customer guarantees for {STORE_BRAND.name}.
        </p>

        {/* Global Policy Search Bar */}
        <div className="policies-search-box">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="search-icon">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="text"
            placeholder="Search within policies (e.g., refund, license, consent, security)..."
            value={searchQuery}
            maxLength={100}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (pdfFeedback) setPdfFeedback('');
            }}
          />
          {searchQuery && (
            <button
              type="button"
              className="clear-search-btn"
              onClick={() => {
                setSearchQuery('');
                setPdfFeedback('');
              }}
              aria-label="Clear search"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          )}
        </div>
      </header>

      {/* TABS NAVIGATION */}
      <div className="policies-tabs-nav">
        {Object.keys(POLICIES_DATA).map((key) => {
          const item = POLICIES_DATA[key];
          const IconComp = item.iconComponent;
          return (
            <button
              type="button"
              key={key}
              className={`policy-nav-tab ${activeTab === key ? 'active' : ''}`}
              onClick={() => handleTabChange(key)}
            >
              <span className="tab-icon"><IconComp /></span>
              <span className="tab-label">{item.title}</span>
            </button>
          );
        })}
      </div>

      {/* POLICY CONTENT AREA */}
      <div className="policies-content-card">
        {/* BRANDED DOCUMENT MASTHEAD (Included in Page & Downloaded PDF) */}
        <div className="policy-doc-brand-header">
          <div className="policy-doc-brand-left">
            <img src={logoImg} alt={`${STORE_BRAND.name} Logo`} className="policy-doc-brand-logo" />
            <div className="policy-doc-brand-meta">
              <div className="policy-doc-brand-name">
                <span className="brand-upper">Upper</span> <span className="brand-store">Store</span>
              </div>
              <span className="policy-doc-brand-entity">{STORE_BRAND.legalEntity}</span>
            </div>
          </div>
          <div className="policy-doc-brand-right">
            <span className="policy-doc-doc-badge">Official Policy Document</span>
            <span className="policy-doc-version">{STORE_BRAND.policyVersion} · Revised {STORE_BRAND.lastRevised}</span>
          </div>
        </div>

        <div className="policy-meta-bar">
          <div className="meta-left">
            <span className="policy-big-icon">
              <CurrentIcon />
            </span>
            <div>
              <h2>{currentPolicy.title}</h2>
              <p>{currentPolicy.subtitle}</p>
            </div>
          </div>
          <div className="meta-right">
            <span className="last-updated-badge">Last Revised: {STORE_BRAND.lastRevised}</span>
            <button
              type="button"
              className="print-policy-btn"
              onClick={handleDownloadPdf}
              disabled={filteredSections.length === 0}
              title={`Download ${STORE_BRAND.name} ${currentPolicy.title} PDF`}
            >
              <DownloadPdfIcon /> Download PDF
            </button>
          </div>
        </div>

        {pdfFeedback && (
          <div className="policy-pdf-alert" role="alert">
            {pdfFeedback}
          </div>
        )}

        <hr className="policy-divider" />

        {/* SECTIONS LIST */}
        {filteredSections.length === 0 ? (
          <div className="policy-no-results">
            <p>No clauses matching &quot;<strong>{searchQuery}</strong>&quot; found in {currentPolicy.title}.</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setPdfFeedback('');
              }}
              className="reset-search-link"
            >
              Reset Search
            </button>
          </div>
        ) : (
          <div className="policy-sections-wrapper">
            {filteredSections.map((sec, idx) => (
              <div key={idx} className="policy-section-block">
                <div className="section-header">
                  <h3>{sec.title}</h3>
                  <button
                    type="button"
                    className="copy-clause-btn"
                    onClick={() => handleCopyText(`${sec.title}\n\n${sec.content}`, idx)}
                  >
                    {copiedSection === idx ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <CheckIcon size={12} /> Copied
                      </span>
                    ) : (
                      <>
                        <CopyIcon /> Copy Clause
                      </>
                    )}
                  </button>
                </div>
                <div className="section-body">
                  {sec.content.split('\n').map((line, lineIdx) => (
                    <p key={lineIdx}>{line}</p>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* FOOTER DIRECT CHANNEL CONTACT */}
        <div className="policy-contact-box">
          <div className="contact-box-left">
            <h4>Grievance Officer &amp; Policy Support</h4>
            <p>
              <strong>{STORE_BRAND.grievanceOfficer}</strong> &bull; {STORE_BRAND.location}
            </p>
            <p>{STORE_BRAND.postalNotice}</p>
          </div>
          <div className="contact-box-right">
            <a href={`mailto:${STORE_BRAND.supportEmail}`} className="policy-contact-btn">
              Email Support ({STORE_BRAND.supportEmail})
            </a>
            <a href={`mailto:${STORE_BRAND.grievanceEmail}?subject=Legal%20%2F%20Grievance%20Notice`} className="policy-contact-btn crimson">
              File Grievance / Takedown
            </a>
          </div>
        </div>

        {/* PRINT-ONLY OFFICIAL FOOTER */}
        <div className="policy-print-brand-footer">
          <span>{STORE_BRAND.name} — {STORE_BRAND.legalEntity}</span>
          <span>Support &amp; Grievance: {STORE_BRAND.grievanceEmail}</span>
        </div>
      </div>
    </div>
  );
};

export default Policies;
