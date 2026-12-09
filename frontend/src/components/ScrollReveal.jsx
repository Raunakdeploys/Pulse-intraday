import { useInViewReveal } from '@/hooks/useScrollAnimations';
import { cn } from '@/lib/utils';

export function RevealBlock({
  children,
  delay = 0,
  reducedMotion = false,
  className,
  as: Tag = 'div',
}) {
  const [ref, visible] = useInViewReveal({ reducedMotion });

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
