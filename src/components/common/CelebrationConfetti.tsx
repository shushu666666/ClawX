import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  spin: number;
  color: string;
  shape: 'rect' | 'circle';
  life: number;
};

const COLORS = ['#2563eb', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];

function randomBetween(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function createBurst(
  originX: number,
  originY: number,
  count: number,
  angleMin: number,
  angleMax: number,
): Particle[] {
  return Array.from({ length: count }, () => {
    const angle = randomBetween(angleMin, angleMax);
    const speed = randomBetween(4, 11);
    return {
      x: originX + randomBetween(-10, 10),
      y: originY + randomBetween(-8, 8),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: randomBetween(5, 9),
      rotation: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-0.25, 0.25),
      color: COLORS[Math.floor(Math.random() * COLORS.length)] ?? COLORS[0],
      shape: Math.random() > 0.5 ? 'rect' : 'circle',
      life: randomBetween(55, 95),
    };
  });
}

function createParticles(width: number, height: number, count: number, burst: 'center' | 'dual'): Particle[] {
  if (burst === 'dual') {
    const perSide = Math.floor(count / 2);
    return [
      ...createBurst(width * 0.22, height * 0.52, perSide, -Math.PI * 0.92, -Math.PI * 0.35),
      ...createBurst(width * 0.78, height * 0.52, count - perSide, -Math.PI * 0.65, -Math.PI * 0.08),
    ];
  }

  return createBurst(width / 2, height / 2, count, -Math.PI * 0.95, -Math.PI * 0.05);
}

type CelebrationConfettiProps = {
  /** 为 true 时播放一次礼炮动画 */
  active: boolean;
  onComplete?: () => void;
  className?: string;
  /** center：中间喷发；dual：Logo 两侧 */
  burst?: 'center' | 'dual';
};

/**
 * 激活成功等场景的轻量礼炮动画（纯 Canvas，无额外依赖）
 */
export function CelebrationConfetti({
  active,
  onComplete,
  className,
  burst = 'center',
}: CelebrationConfettiProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const firedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!active) {
      firedRef.current = false;
      return;
    }
    if (firedRef.current) return;

    let disposed = false;
    let scheduleId = 0;
    let drawRafId = 0;
    let completed = false;
    let stopResize: (() => void) | null = null;

    const startAnimation = () => {
      if (disposed || firedRef.current) return;

      const canvas = canvasRef.current;
      if (!canvas) {
        onCompleteRef.current?.();
        return;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        onCompleteRef.current?.();
        return;
      }

      firedRef.current = true;

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(rect.width * dpr);
        canvas.height = Math.floor(rect.height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };

      resize();
      const particleCount = burst === 'dual' ? 56 : 72;
      const particles = createParticles(canvas.clientWidth, canvas.clientHeight, particleCount, burst);
      let frame = 0;

      const draw = () => {
        if (disposed) return;

        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        ctx.clearRect(0, 0, width, height);

        let alive = 0;
        for (const particle of particles) {
          if (particle.life <= 0) continue;
          alive += 1;
          particle.life -= 1;
          particle.x += particle.vx;
          particle.y += particle.vy;
          particle.vy += 0.16;
          particle.vx *= 0.99;
          particle.rotation += particle.spin;

          ctx.save();
          ctx.translate(particle.x, particle.y);
          ctx.rotate(particle.rotation);
          ctx.fillStyle = particle.color;
          if (particle.shape === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, particle.size / 2, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(-particle.size / 2, -particle.size / 3, particle.size, particle.size * 0.6);
          }
          ctx.restore();
        }

        frame += 1;
        if (alive > 0 && frame < 120) {
          drawRafId = window.requestAnimationFrame(draw);
          return;
        }

        ctx.clearRect(0, 0, width, height);
        if (!completed) {
          completed = true;
          firedRef.current = false;
          onCompleteRef.current?.();
        }
      };

      drawRafId = window.requestAnimationFrame(draw);
      const onResize = () => resize();
      window.addEventListener('resize', onResize);
      stopResize = () => window.removeEventListener('resize', onResize);
    };

    // 等 canvas 挂载后再开动画，避免 ref 未就绪导致礼炮卡住
    scheduleId = window.requestAnimationFrame(startAnimation);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(scheduleId);
      window.cancelAnimationFrame(drawRafId);
      stopResize?.();
      firedRef.current = false;
    };
  }, [active, burst]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid="celebration-confetti"
      className={cn('pointer-events-none', className ?? 'fixed inset-0 z-[80]')}
    />
  );
}
