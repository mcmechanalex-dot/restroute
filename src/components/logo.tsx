import { useId } from "react";

export function Logo({ className = "h-12 w-auto" }: { className?: string }) {
  const clip = `pin-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 64 80" className={className} aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <path d="M32 2C16.2 2 4.5 14 4.5 30.4 4.5 47.2 32 78 32 78S59.5 47.2 59.5 30.4C59.5 14 47.8 2 32 2z" />
        </clipPath>
      </defs>
      <path
        d="M32 2C16.2 2 4.5 14 4.5 30.4 4.5 47.2 32 78 32 78S59.5 47.2 59.5 30.4C59.5 14 47.8 2 32 2z"
        fill="#1ec4bc"
      />
      <g clipPath={`url(#${clip})`} fill="none" stroke="#f4fffd" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 36.5 18 24.5 25.5 31 34 16.5 42 28.5 50 21.5 58 36" />
        <path d="M11 42c12-6 24 2 22 12-2 9-14 8-12 18" />
      </g>
    </svg>
  );
}
