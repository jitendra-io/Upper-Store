import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import logoImg from '../assets/logo.jpg';
import eliteBadgeImg from '../assets/elite-badge-preview.png';
import proBadgeImg from '../assets/pro-badge-preview.png';
import './Blog.css';

const BLOG_POSTS = [
  {
    id: 'serverless-cdn-zero-crash-architecture',
    title: 'High-Availability Architecture: How Upper Store Handles Heavy Traffic',
    category: 'Tech & Development',
    date: 'Oct 2, 2026',
    readTime: '4 min read',
    author: 'Upper Engineering Team',
    image: logoImg,
    excerpt: 'Our architecture has been engineered using modern serverless and CDN distribution patterns that isolate heavy workloads and keep API latency low.',
    featured: true,
    content: `
      <h2>High-Availability Infrastructure</h2>
      <p>Our architecture uses serverless static hosting and CDN distribution patterns that isolate heavy downloads from core application APIs.</p>
      
      <h3>Key Architectural Safeguards</h3>
      <ul>
        <li><strong>Edge CDN Asset Distribution:</strong> Static React frontend components are served globally via Cloudflare Pages edge nodes.</li>
        <li><strong>Offloaded Binary Streams:</strong> APK and EXE downloads stream directly from GitHub Release mirrors and ImageKit CDN, keeping the Node.js API server lightweight.</li>
        <li><strong>Cloud Database Scaling:</strong> Firebase Firestore manages application records, user reviews, and message threads without blocking binary transfers.</li>
        <li><strong>Process Crash Guards:</strong> Node.js backend includes process-level error handling and health check monitoring via <code>/api/health</code>.</li>
      </ul>
    `
  },
  {
    id: 'upper-store-2-0',
    title: 'Introducing Upper Store 2.0: High-Speed Downloads & CDN Infrastructure',
    category: 'Release Announcements',
    date: 'Sep 30, 2026',
    readTime: '4 min read',
    author: 'Upper Core Team',
    image: eliteBadgeImg,
    excerpt: 'Upper Store 2.0 brings direct GitHub Release mirrors for package downloads and global ImageKit CDN integration.',
    featured: false,
    content: `
      <h2>The Next Generation of Developer Asset Distribution</h2>
      <p><strong>Upper Store 2.0</strong> is engineered to streamline software deployment and verified digital distribution.</p>
      
      <h3>What's Included</h3>
      <ul>
        <li><strong>Direct GitHub Release Mirrors:</strong> Clean release hosting for Android APKs and Windows EXEs synced directly from repository releases.</li>
        <li><strong>ImageKit Global CDN:</strong> Logo and screenshot optimization with global edge caching.</li>
        <li><strong>Real-Time Admin Inbox:</strong> Direct customer inquiry routing stored in Firebase Firestore via <code>/api/contact</code>.</li>
        <li><strong>Obsidian &amp; Crimson Aesthetics:</strong> Responsive dark UI with crisp glassmorphism and hardware-accelerated scenes.</li>
      </ul>

      <h3>Security & Verification</h3>
      <p>Compiled binaries published on Upper Store support SHA-256 integrity checksum inspection before download.</p>
    `
  },
  {
    id: 'smtp-inbox-architecture',
    title: 'Overcoming Cloud SMTP Port Blocks with Firebase Firestore Inboxes',
    category: 'Tech & Development',
    date: 'Sep 29, 2026',
    readTime: '5 min read',
    author: 'Upper Engineering Team',
    image: proBadgeImg,
    excerpt: 'How we engineered a database inbox system to avoid free-tier cloud platform SMTP blocks.',
    featured: false,
    content: `
      <h2>The Cloud SMTP Challenge</h2>
      <p>Cloud hosting tiers often restrict outbound SMTP ports (25, 465, and 587) to prevent spam abuse, which causes standard mail setups to time out in production environments.</p>
      
      <h3>The Solution: Real-Time Database Inbox</h3>
      <ol>
        <li>Contact submissions are validated and sent to <code>POST /api/contact</code>.</li>
        <li>Messages are written to Firebase Firestore for immediate inspection.</li>
        <li>Admins review incoming support requests and appeals directly inside the Admin Dashboard.</li>
      </ol>
    `
  },
  {
    id: 'android-apk-security-guide',
    title: 'Android APK Installation & Unknown Sources Security Guide',
    category: 'Security Advisories',
    date: 'Sep 28, 2026',
    readTime: '3 min read',
    author: 'Security Advisory Board',
    image: logoImg,
    excerpt: 'Best practices for installing side-loaded Android APK applications safely and inspecting device permissions.',
    featured: false,
    content: `
      <h2>Safe APK Sideloading</h2>
      <p>When installing Android applications outside the Google Play Store, Android prompts users to grant "Install Unknown Apps" permission to their browser or file manager.</p>

      <h3>Security Checklist</h3>
      <ul>
        <li><strong>Verify Source URLs:</strong> Ensure you are downloading binaries directly from <code>upperstore.pages.dev</code> or official GitHub Release mirrors.</li>
        <li><strong>Check App Permissions:</strong> Inspect extracted permissions in the Pre-Flight Verification panel before installing.</li>
        <li><strong>Check SHA-256 Hashes:</strong> Compare the published binary SHA-256 hash against your downloaded file.</li>
      </ul>
    `
  },
  {
    id: 'github-pat-release-automation',
    title: 'Publishing Releases Directly from GitHub Repositories',
    category: 'Tutorials',
    date: 'Sep 27, 2026',
    readTime: '6 min read',
    author: 'Upper Core Team',
    image: '/landing-pages/secret-pathways-assets/generated/kage-sanmon-preview.webp',
    excerpt: 'Learn how developers link GitHub Releases to Upper Store Developer Studio to publish APKs and installers cleanly.',
    featured: false,
    content: `
      <h2>Automating Binary Publishing</h2>
      <p>Upper Store Developer Studio lets registered creators publish APK, EXE, MSI, and ZIP packages linked directly to GitHub Releases.</p>

      <h3>How It Works</h3>
      <p>Paste your release asset URL inside Developer Studio to run automated pre-flight metadata inspection, SHA-256 verification, and version tagging.</p>
    `
  }
];

const CATEGORIES = ['All', 'Release Announcements', 'Tech & Development', 'Security Advisories', 'Tutorials'];

const Blog = () => {
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [activeArticle, setActiveArticle] = useState(null);

  useEffect(() => {
    if (activeArticle) {
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    };
  }, [activeArticle]);

  const featuredPost = BLOG_POSTS.find((p) => p.featured) || BLOG_POSTS[0];
  const regularPosts = BLOG_POSTS.filter((p) => {
    if (selectedCategory === 'All') return true;
    return p.category === selectedCategory;
  });

  return (
    <div className="blog-container" style={{ zIndex: 1, position: 'relative' }}>
      <header className="blog-header">
        <h1>Blog & <span className="highlight">Updates</span></h1>
        <p>Insights, release notes, security advisories, and technical deep-dives from the Upper Store team.</p>
      </header>

      {/* Featured Post Hero */}
      {selectedCategory === 'All' && featuredPost && (
        <div className="featured-post-card" onClick={() => setActiveArticle(featuredPost)}>
          <div className="featured-image-wrapper">
            <img src={featuredPost.image} alt={featuredPost.title} />
            <span className="featured-badge">Featured Spotlight</span>
          </div>
          <div className="featured-info">
            <div className="blog-meta-row">
              <span className="blog-category-tag">{featuredPost.category}</span>
              <span className="blog-meta-dot">•</span>
              <span className="blog-date">{featuredPost.date}</span>
              <span className="blog-meta-dot">•</span>
              <span className="blog-read-time">{featuredPost.readTime}</span>
            </div>
            <h2>{featuredPost.title}</h2>
            <p>{featuredPost.excerpt}</p>
            <div className="featured-author-row">
              <span className="author-name">By {featuredPost.author}</span>
              <button className="read-more-btn">Read Article →</button>
            </div>
          </div>
        </div>
      )}

      {/* Category Tabs */}
      <div className="blog-category-tabs">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            className={`blog-tab ${selectedCategory === cat ? 'active' : ''}`}
            onClick={() => setSelectedCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Blog Cards Grid */}
      <div className="blog-grid">
        {regularPosts.map((post) => (
          <div key={post.id} className="blog-card" onClick={() => setActiveArticle(post)}>
            <div className="blog-card-image">
              <img src={post.image} alt={post.title} />
              <span className="blog-card-cat">{post.category}</span>
            </div>
            <div className="blog-card-content">
              <div className="blog-card-meta">
                <span>{post.date}</span>
                <span>•</span>
                <span>{post.readTime}</span>
              </div>
              <h3>{post.title}</h3>
              <p>{post.excerpt}</p>
              <div className="blog-card-footer">
                <span className="blog-author">{post.author}</span>
                <span className="read-link">Read →</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* ARTICLE READER MODAL */}
      {activeArticle && createPortal(
        <div className="blog-modal-backdrop" onClick={() => setActiveArticle(null)}>
          <div className="blog-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="blog-modal-header">
              <span className="blog-modal-cat">{activeArticle.category}</span>
              <button className="blog-modal-close" onClick={() => setActiveArticle(null)}>✕</button>
            </div>
            <div className="blog-modal-body">
              <div className="blog-modal-hero">
                <img src={activeArticle.image} alt={activeArticle.title} />
                <div className="blog-modal-hero-text">
                  <h1>{activeArticle.title}</h1>
                  <div className="blog-modal-author-bar">
                    <span>By <strong>{activeArticle.author}</strong></span>
                    <span>Published {activeArticle.date}</span>
                    <span>{activeArticle.readTime}</span>
                  </div>
                </div>
              </div>
              <div
                className="blog-article-content"
                dangerouslySetInnerHTML={{ __html: activeArticle.content }}
              />
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default Blog;
