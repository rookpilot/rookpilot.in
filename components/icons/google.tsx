import type { SVGProps } from "react";

// Google's own marks, drawn inline so they keep their colours in light and dark.

type IconProps = SVGProps<SVGSVGElement>;

export function GoogleIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" {...props}>
      <path fill="#4285F4" d="M45 24.5c0-1.6-.1-2.8-.4-4H24v7.6h11.9c-.5 3-2.6 5.9-5.6 7.6l9 6.9C44 38.1 45 31.9 45 24.5z" />
      <path fill="#34A853" d="M24 46c6 0 11-2 14.4-5.4l-9-6.9c-1.5 1-3.4 1.7-5.4 1.7-5.6 0-10.4-3.8-12-9H2.6v7.1C6.2 40.7 14.4 46 24 46z" />
      <path fill="#FBBC05" d="M12 26.4a13 13 0 0 1 0-8.4v-7.1H2.6a22 22 0 0 0 0 22.6z" />
      <path fill="#EA4335" d="M24 10.6c3.2 0 6 1.1 8.2 3.2l6.1-6.1A21 21 0 0 0 24 2C14.4 2 6.2 7.3 2.6 15.3L12 22.4c1.6-5.2 6.4-9 12-9z" transform="translate(0 -1.8)" />
    </svg>
  );
}

export function GoogleCalendarIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" {...props}>
      <rect x="6" y="6" width="36" height="36" rx="6" fill="#fff" stroke="#4285F4" strokeWidth="3" />
      <path d="M6 12a6 6 0 0 1 6-6h24a6 6 0 0 1 6 6v4H6z" fill="#4285F4" />
      <text x="24" y="36" textAnchor="middle" fontFamily="Inter, Arial, sans-serif" fontWeight="600" fontSize="16" fill="#4285F4">
        31
      </text>
    </svg>
  );
}

export function GmailIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" {...props}>
      <path fill="#4285F4" d="M6 40h7V22L4 15v22a3 3 0 0 0 2 3z" />
      <path fill="#34A853" d="M35 40h7a3 3 0 0 0 2-3V15l-9 7z" />
      <path fill="#FBBC05" d="M35 11v11l9-7v-3c0-4-4-6-7-4z" />
      <path fill="#EA4335" d="M13 22V11l11 8 11-8v11l-11 8z" />
      <path fill="#C5221F" d="M4 12v3l9 7V11l-2-1.5C8 7 4 8 4 12z" />
    </svg>
  );
}
