import { useEffect, useRef } from 'react';
import './KageBotanicalBackdrop.css';

const VARIANT_CONFIG = {
  gardens: {
    particleMode: 'leaves',
    layers: [
      { key: 'sakura', cls: 'kage-botanical-sakura', src: '/landing-pages/secret-pathways-assets/foreground/png/sakura-branch.webp' },
      { key: 'maple', cls: 'kage-botanical-maple', src: '/landing-pages/secret-pathways-assets/foreground/png/maple-leaves.webp' },
      { key: 'lantern', cls: 'kage-botanical-lantern', src: '/landing-pages/secret-pathways-assets/foreground/png/stone-lantern.webp' },
      { key: 'bush', cls: 'kage-botanical-bush', src: '/landing-pages/secret-pathways-assets/foreground/png/garden-bush.webp' },
    ],
  },
  about: {
    particleMode: 'sanctuary',
    layers: [
      { key: 'hill', cls: 'kage-botanical-hill', src: '/landing-pages/secret-pathways-assets/foreground/png/hill.webp' },
      { key: 'wall', cls: 'kage-botanical-wall', src: '/landing-pages/secret-pathways-assets/foreground/png/temple-wall.webp' },
      { key: 'pine', cls: 'kage-botanical-pine', src: '/landing-pages/secret-pathways-assets/foreground/png/pine-tree.webp' },
      { key: 'grass', cls: 'kage-botanical-grass', src: '/landing-pages/secret-pathways-assets/foreground/png/tall-grass.webp' },
    ],
  },
  faq: {
    particleMode: 'sanctuary',
    layers: [
      { key: 'hill', cls: 'kage-botanical-hill', src: '/landing-pages/secret-pathways-assets/foreground/png/hill.webp' },
      { key: 'stones', cls: 'kage-botanical-stones', src: '/landing-pages/secret-pathways-assets/foreground/png/basalt-stones.webp' },
      { key: 'pine', cls: 'kage-botanical-pine', src: '/landing-pages/secret-pathways-assets/foreground/png/pine-tree.webp' },
      { key: 'grass', cls: 'kage-botanical-grass', src: '/landing-pages/secret-pathways-assets/foreground/png/tall-grass.webp' },
    ],
  },
  contact: {
    particleMode: 'sanctuary',
    layers: [
      { key: 'hill', cls: 'kage-botanical-hill', src: '/landing-pages/secret-pathways-assets/foreground/png/hill.webp' },
      { key: 'ruins', cls: 'kage-botanical-ruins', src: '/landing-pages/secret-pathways-assets/foreground/png/shrine-ruins.webp' },
      { key: 'pine', cls: 'kage-botanical-pine', src: '/landing-pages/secret-pathways-assets/foreground/png/pine-tree.webp' },
      { key: 'grass', cls: 'kage-botanical-grass', src: '/landing-pages/secret-pathways-assets/foreground/png/tall-grass.webp' },
    ],
  },
};

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

const KageBotanicalBackdrop = ({ variant = 'gardens' }) => {
  const canvasRef = useRef(null);
  const skyRef = useRef(null);
  const layerRefs = useRef({});
  const config = VARIANT_CONFIG[variant] || VARIANT_CONFIG.gardens;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    let isMobile = width <= 768;

    const isLeavesOnly = config.particleMode === 'leaves';
    const wispCount = isLeavesOnly ? 0 : (isMobile ? 10 : 18);
    const leafCount = isLeavesOnly ? (isMobile ? 12 : 22) : (isMobile ? 8 : 14);

    const particles = [];

    for (let i = 0; i < wispCount; i++) {
      const isWarm = i % 3 === 0;
      particles.push({
        kind: 'wisp',
        x: Math.random() * width,
        y: Math.random() * height,
        r: 1.4 + Math.random() * 2.2,
        vy: -(0.18 + Math.random() * 0.32),
        vx: -0.15 + Math.random() * 0.3,
        phase: Math.random() * Math.PI * 2,
        sway: 0.25 + Math.random() * 0.4,
        alpha: 0.28 + Math.random() * 0.45,
        depth: 0.5 + Math.random() * 0.7,
        isWarm,
      });
    }

    for (let i = 0; i < leafCount; i++) {
      const isPetal = isLeavesOnly ? i % 3 === 0 : i % 4 === 0;
      const isSage = !isLeavesOnly && i % 2 === 1;
      particles.push({
        kind: 'leaf',
        x: Math.random() * width,
        y: Math.random() * height,
        size: isPetal ? 4.5 + Math.random() * 4 : 6.5 + Math.random() * 5.5,
        vy: 0.35 + Math.random() * 0.55,
        vx: -0.22 + Math.random() * 0.44,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.018,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 0.35 + Math.random() * 0.45,
        opacity: isLeavesOnly ? (0.38 + Math.random() * 0.42) : (0.30 + Math.random() * 0.38),
        depth: 0.45 + Math.random() * 0.85,
        isPetal,
        isSage,
      });
    }

    // Smooth scroll-linked parallax + wind gust state (always start cleanly from top on route transition)
    let lastScrollY = 0;
    let targetScrollY = 0;
    let smoothScrollY = 0;
    let targetProg = 0;
    let smoothProg = 0;
    let scrollVel = 0;
    let rafId = null;
    let isPaused = false;

    const computeScrollProgress = (sy) => {
      const docHeight = document.documentElement.scrollHeight || document.body.scrollHeight || height;
      const maxScroll = Math.max(1, docHeight - height);
      return clamp(sy / Math.max(220, maxScroll), 0, 1);
    };

    const applyLayerTransforms = (p, v) => {
      const motionScale = isMobile ? 0.55 : 1;

      if (skyRef.current) {
        skyRef.current.style.transform = `translate3d(0, ${(-p * 32 * motionScale).toFixed(1)}px, 0) scale(${(1 + p * 0.035).toFixed(4)})`;
      }

      const applyByKey = (key, transform) => {
        const el = layerRefs.current[key];
        if (el) el.style.transform = transform;
      };

      // Far hill
      applyByKey(
        'hill',
        `translate3d(${(-p * 14 * motionScale).toFixed(1)}px, ${(-p * 26 * motionScale).toFixed(1)}px, 0) scale(${(1 + p * 0.055).toFixed(4)})`
      );

      // Architectural silhouettes (wall / stones / ruins / lantern)
      const stoneTx = `translate3d(${(p * 20 * motionScale).toFixed(1)}px, ${(-p * 36 * motionScale).toFixed(1)}px, 0) scale(${(1 + p * 0.04).toFixed(4)})`;
      applyByKey('wall', stoneTx);
      applyByKey('stones', stoneTx);
      applyByKey('ruins', stoneTx);
      applyByKey(
        'lantern',
        `translate3d(${(p * 14 * motionScale).toFixed(1)}px, ${(-p * 38 * motionScale).toFixed(1)}px, 0) scale(${(1 + p * 0.03).toFixed(4)})`
      );

      // Pine tree bends gently in scroll breeze while rising with depth parallax
      const pineTilt = (-p * 5.2 - v * 0.18 + Math.sin(p * Math.PI * 2) * 1.4) * motionScale;
      applyByKey(
        'pine',
        `translate3d(${(p * 22 * motionScale).toFixed(1)}px, ${(-p * 42 * motionScale).toFixed(1)}px, 0) rotate(${pineTilt.toFixed(2)}deg) scale(${(1 + p * 0.065).toFixed(4)})`
      );

      // Foreground tall grass sways across the floor with scroll progress and velocity gust
      const grassSkew = (Math.sin(p * Math.PI * 3.2) * 3.8 - v * 0.26) * motionScale;
      const grassTilt = (Math.sin(p * Math.PI * 2.2) * 1.6 - v * 0.09) * motionScale;
      applyByKey(
        'grass',
        `translate3d(${(-p * 34 * motionScale).toFixed(1)}px, ${(-p * 48 * motionScale).toFixed(1)}px, 0) skewX(${grassSkew.toFixed(2)}deg) rotate(${grassTilt.toFixed(2)}deg) scale(${(1 + p * 0.08).toFixed(4)})`
      );

      // Products page branches & garden bush
      const sakuraRot = (p * 5.4 + v * 0.16 + Math.sin(p * Math.PI * 2) * 1.2) * motionScale;
      applyByKey(
        'sakura',
        `translate3d(${(-p * 24 * motionScale).toFixed(1)}px, ${(-p * 48 * motionScale).toFixed(1)}px, 0) rotate(${sakuraRot.toFixed(2)}deg) scale(${(1 + p * 0.065).toFixed(4)})`
      );

      const mapleRot = (-p * 6.0 - v * 0.18 - Math.sin(p * Math.PI * 2.2) * 1.4) * motionScale;
      applyByKey(
        'maple',
        `translate3d(${(p * 26 * motionScale).toFixed(1)}px, ${(-p * 54 * motionScale).toFixed(1)}px, 0) rotate(${mapleRot.toFixed(2)}deg) scale(${(1 + p * 0.07).toFixed(4)})`
      );

      const bushSkew = (Math.sin(p * Math.PI * 2.8) * 3.0 - v * 0.22) * motionScale;
      applyByKey(
        'bush',
        `translate3d(${(-p * 28 * motionScale).toFixed(1)}px, ${(-p * 44 * motionScale).toFixed(1)}px, 0) skewX(${bushSkew.toFixed(2)}deg) scale(${(1 + p * 0.07).toFixed(4)})`
      );
    };

    const drawLeaf = (leaf) => {
      ctx.save();
      ctx.translate(leaf.x, leaf.y);
      ctx.rotate(leaf.rot);
      ctx.globalAlpha = leaf.opacity;

      if (leaf.isPetal) {
        ctx.fillStyle = '#e8b6b0';
        ctx.beginPath();
        ctx.ellipse(0, 0, leaf.size * 0.55, leaf.size, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const s = leaf.size;
        const grad = ctx.createLinearGradient(-s, -s, s, s);
        if (leaf.isSage) {
          grad.addColorStop(0, '#5a8c6b');
          grad.addColorStop(1, '#264532');
        } else {
          grad.addColorStop(0, '#e0231c');
          grad.addColorStop(1, '#7a1210');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.quadraticCurveTo(s * 0.55, -s * 0.3, s, -s * 0.15);
        ctx.quadraticCurveTo(s * 0.4, s * 0.25, s * 0.55, s * 0.78);
        ctx.quadraticCurveTo(0, s * 0.45, 0, s);
        ctx.quadraticCurveTo(0, s * 0.45, -s * 0.55, s * 0.78);
        ctx.quadraticCurveTo(-s * 0.4, s * 0.25, -s, -s * 0.15);
        ctx.quadraticCurveTo(-s * 0.55, -s * 0.3, 0, -s);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawWisp = (w, t) => {
      const pulse = 0.55 + 0.45 * Math.sin(t * 1.4 + w.phase);
      const radius = w.r * (1 + pulse * 0.6);
      ctx.save();
      ctx.globalAlpha = w.alpha * pulse;
      const g = ctx.createRadialGradient(w.x, w.y, 0, w.x, w.y, radius * 3.2);
      if (w.isWarm) {
        g.addColorStop(0, 'rgba(255, 132, 74, 0.95)');
        g.addColorStop(0.45, 'rgba(224, 35, 28, 0.35)');
        g.addColorStop(1, 'rgba(224, 35, 28, 0)');
      } else {
        g.addColorStop(0, 'rgba(223, 231, 224, 0.95)');
        g.addColorStop(0.5, 'rgba(170, 195, 185, 0.32)');
        g.addColorStop(1, 'rgba(170, 195, 185, 0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(w.x, w.y, radius * 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const onScroll = () => {
      const sy = window.scrollY || 0;
      const dy = sy - lastScrollY;
      lastScrollY = sy;
      targetScrollY = sy;
      targetProg = computeScrollProgress(sy);
      scrollVel = clamp(scrollVel + dy * 0.22, -34, 34);
    };

    const tick = (now) => {
      if (!isPaused) {
        // Re-check progress safely in case accordion/filter height changed
        targetProg = computeScrollProgress(targetScrollY);
        const prevSmoothY = smoothScrollY;
        smoothScrollY += (targetScrollY - smoothScrollY) * 0.14;
        smoothProg += (targetProg - smoothProg) * 0.12;
        const scrollStep = smoothScrollY - prevSmoothY;
        scrollVel *= 0.90;
        if (Math.abs(scrollVel) < 0.01) scrollVel = 0;

        if (!prefersReduced) {
          applyLayerTransforms(smoothProg, scrollVel);

          ctx.clearRect(0, 0, width, height);
          const t = now * 0.001;
          for (let i = 0; i < particles.length; i++) {
            const p = particles[i];
            if (p.kind === 'wisp') {
              p.y += p.vy - scrollStep * 0.18 * p.depth;
              p.x += p.vx + Math.sin(t * 0.7 + p.phase) * p.sway + scrollVel * 0.06 * p.depth;
              if (p.y < -20) {
                p.y = height + 20;
                p.x = Math.random() * width;
              } else if (p.y > height + 24) {
                p.y = -18;
                p.x = Math.random() * width;
              }
              if (p.x > width + 20) p.x = -20;
              else if (p.x < -20) p.x = width + 20;
              drawWisp(p, t);
            } else {
              p.y += p.vy - scrollStep * 0.26 * p.depth;
              p.x += p.vx + Math.sin(t * 0.8 + p.swayPhase) * p.swayAmp + scrollVel * 0.11 * p.depth;
              p.rot += p.vrot + scrollVel * 0.0022;
              if (p.y > height + 30) {
                p.y = -24;
                p.x = Math.random() * width;
              } else if (p.y < -30) {
                p.y = height + 24;
                p.x = Math.random() * width;
              }
              if (p.x > width + 30) p.x = -24;
              else if (p.x < -30) p.x = width + 24;
              drawLeaf(p);
            }
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      isMobile = width <= 768;
      targetProg = computeScrollProgress(window.scrollY || 0);
    };

    const handleVisibility = () => {
      isPaused = document.hidden;
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    if (!prefersReduced) {
      applyLayerTransforms(smoothProg, 0);
    }
    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [variant, config.particleMode]);

  return (
    <div className={`kage-botanical-backdrop kage-botanical--${variant}`} aria-hidden="true">
      <div ref={skyRef} className="kage-botanical-sky" />
      <canvas ref={canvasRef} className="kage-botanical-leaves-canvas" />
      {config.layers.map((layer) => (
        <div
          key={layer.key}
          ref={(el) => {
            if (el) layerRefs.current[layer.key] = el;
            else delete layerRefs.current[layer.key];
          }}
          className={`kage-botanical-tree ${layer.cls}`}
        >
          <img src={layer.src} alt="" decoding="async" />
        </div>
      ))}
    </div>
  );
};

export default KageBotanicalBackdrop;
