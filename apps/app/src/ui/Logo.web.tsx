import { PEOPLE } from './logo-shape';

/** Same mark as Logo.tsx, as a plain <svg>. */
export function Logo({ size = 64, plain }: { size?: number; plain?: boolean }) {
  return (
    <svg role="img" width={size} height={size} viewBox="0 0 100 100" aria-label="Halaqa">
      {!plain ? <rect x="0" y="0" width="100" height="100" rx="28" fill="#1F6B55" /> : null}
      {PEOPLE.map((p) => (
        <g key={p.shoulders}>
          <circle cx={p.head.cx} cy={p.head.cy} r={6.2} fill={plain ? '#1F6B55' : '#F7F6F2'} />
          <path d={p.shoulders} stroke={plain ? '#1F6B55' : '#F7F6F2'} strokeWidth={7.5} strokeLinecap="round" fill="none" />
        </g>
      ))}
      <rect x="41" y="41" width="18" height="18" rx="5" fill="#F2C14E" />
    </svg>
  );
}
