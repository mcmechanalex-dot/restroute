import { useId } from "react";

export function Logo({ className = "size-7" }: { className?: string }) {
  const clip = `logo-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <rect width="32" height="32" rx="9" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="32" height="32" fill="#1eb8b0" />
        <path d="M11-2v36" stroke="#062a33" strokeWidth="3.6" />
        <path d="M11 12.5h22" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="23.2" cy="12.5" r="2.35" fill="#e8a317" />
      </g>
    </svg>
  );
}
