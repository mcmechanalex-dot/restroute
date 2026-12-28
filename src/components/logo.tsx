export function Logo({ className = "h-20 w-auto" }: { className?: string }) {
  return <img src="/logo-mark.png" alt="" className={`shrink-0 object-contain ${className}`} />;
}