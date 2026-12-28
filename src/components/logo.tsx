export function Logo({ className = "h-20 w-auto" }: { className?: string }) {
  return <img src="/logo-lines.png" alt="" className={`shrink-0 object-contain ${className}`} />;
}