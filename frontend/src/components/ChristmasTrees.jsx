import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import trees from '../assets/christmas-trees.svg';

// Time in seconds, horizontal and vertical positions as viewport fractions.
const bursts = [
  [0, .24, .29, '#ffd376'], [.28, .76, .32, '#ff495b'],
  [.72, .52, .21, '#fff1c5'], [1.12, .15, .67, '#51e6b3'],
  [1.4, .84, .69, '#ffd376'], [1.86, .32, .31, '#ff495b'],
  [2.08, .68, .27, '#ffd376'],
];

function Fireworks({ onFinish }) {
  const canvas = useRef(null);
  useEffect(() => {
    const timer = setTimeout(() => onFinish(0), 4000);
    const surface = canvas.current;
    const ctx = surface.getContext('2d');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame;
    const start = performance.now();
    const sparks = bursts.map(() => Array.from({ length: 60 }, (_, i) => {
      const angle = i * Math.PI / 30;
      const speed = .5 + Math.random() * .55;
      return [Math.cos(angle) * speed, Math.sin(angle) * speed, 1 + Math.random() * .55];
    }));

    function draw(now) {
      const elapsed = (now - start) / 1000;
      const w = window.innerWidth, h = window.innerHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (surface.width !== Math.round(w * ratio) || surface.height !== Math.round(h * ratio)) {
        surface.width = Math.round(w * ratio);
        surface.height = Math.round(h * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      ctx.clearRect(0, 0, w, h);
      if (motion.matches || elapsed > 3.7) return;
      const radius = Math.min(w * .27, h * .23, 220);
      ctx.lineCap = 'round';
      ctx.lineWidth = 2;
      bursts.forEach(([delay, x, y, color], index) => {
        const age = elapsed - delay;
        if (age < 0 || age > 1.55) return;
        const distance = radius * (1 - Math.exp(-2.6 * age));
        const tail = radius * (1 - Math.exp(-2.6 * Math.max(0, age - .07)));
        sparks[index].forEach(([dx, dy, life], i) => {
          if (age >= life) return;
          ctx.globalAlpha = Math.min(1, (life - age) * 1.5);
          ctx.strokeStyle = i % 5 ? color : '#fff7da';
          ctx.beginPath();
          ctx.moveTo(x * w + dx * tail, y * h + dy * tail + radius * .25 * (age - .07) ** 2);
          ctx.lineTo(x * w + dx * distance, y * h + dy * distance + radius * .25 * age ** 2);
          ctx.stroke();
        });
      });
      frame = requestAnimationFrame(draw);
    }
    if (ctx && !motion.matches) frame = requestAnimationFrame(draw);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [onFinish]);

  return createPortal(
    <div className="christmas-celebration" role="status">
      <canvas ref={canvas} aria-hidden="true" />
      <strong>Merry Christmas!</strong>
    </div>,
    document.body
  );
}

export default function ChristmasTrees() {
  const [show, setShow] = useState(0);
  return (
    <>
      <button type="button" className="christmas-trees" aria-label="Celebrate Christmas with fireworks"
        onClick={() => setShow(n => n + 1)}>
        <img src={trees} alt="" />
      </button>
      {show > 0 && <Fireworks key={show} onFinish={setShow} />}
    </>
  );
}
