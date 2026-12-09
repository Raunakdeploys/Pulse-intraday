import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export function RevealBlock({
  children,
  delay = 0,
  reducedMotion = false,
  className,
  as: Tag = 'div',
}) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(Boolean(reducedMotion));

  useEffect(() => {
    if (reducedMotion) {
      setVisible(true);
      return undefined;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top < window.innerHeight * 0.9) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.14, rootMargin: '0px 0px -6% 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [reducedMotion]);

  return (
    <Tag
      ref={ref}
      data-visible={visible ? 'true' : 'false'}
      style={reducedMotion ? undefined : { transitionDelay: `${delay}ms` }}
      className={cn(reducedMotion ? '' : 'reveal-block', className)}
    >
      {children}
    </Tag>
  );
}

export function ScaleMeter({
  value = 0,
  trackClassName,
  fillClassName,
  reducedMotion = false,
}) {
  const clamped = Math.min(100, Math.max(0, Number(value) || 0));
  return (
    <div className={cn('h-2 w-full rounded-full bg-black/[0.08] overflow-hidden', trackClassName)}>
      <div
        className={cn(
          'h-full w-full origin-left rounded-full',
          reducedMotion ? '' : 'transition-transform duration-500 ease-out',
          fillClassName
        )}
        style={{ transform: `scaleX(${(clamped / 100).toFixed(3)})` }}
      />
    </div>
  );
}
