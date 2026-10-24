import { LanternMark } from '@/components/app/LanternMark';

/**
 * Lantern's loading indicator: the logo with its flame burning. Use the big
 * one for a page or panel that's waiting, the inline one beside a short label.
 * Still (but lit) when the OS asks for reduced motion.
 */
export function LanternLoader({ label = 'Loading…', size = 56, inline = false, className = '' }: { label?: string; size?: number; inline?: boolean; className?: string }) {
  if (inline) {
    return (
      <span role="status" className={`inline-flex items-center gap-2 text-muted ${className}`}>
        <LanternMark size={size} burning className="lantern-halo shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <div role="status" className={`flex flex-col items-center justify-center gap-3 text-center text-muted ${className}`}>
      <LanternMark size={size} burning className="lantern-halo" />
      <span className="text-[15px]">{label}</span>
    </div>
  );
}
