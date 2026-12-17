import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

/**
 * Halaqa mark: six classmates seen from above (a head and shoulders each), sitting in
 * a circle around one shared note (the saffron square). Same geometry as assets/logo.svg.
 */
const PEOPLE = Array.from({ length: 6 }, (_, i) => {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const a = rad(i * 60 - 90);
  const a0 = rad(i * 60 - 90 - 17);
  const a1 = rad(i * 60 - 90 + 17);
  const R = 34.5;
  return {
    head: { cx: 50 + 23.5 * Math.cos(a), cy: 50 + 23.5 * Math.sin(a) },
    shoulders: `M ${(50 + R * Math.cos(a0)).toFixed(2)} ${(50 + R * Math.sin(a0)).toFixed(2)} A ${R} ${R} 0 0 1 ${(50 + R * Math.cos(a1)).toFixed(2)} ${(50 + R * Math.sin(a1)).toFixed(2)}`,
  };
});

export function Logo({ size = 64, plain }: { size?: number; plain?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Halaqa">
      {!plain ? <Rect x="0" y="0" width="100" height="100" rx="28" fill="#1F6B55" /> : null}
      {PEOPLE.map((p) => (
        <G key={p.shoulders}>
          <Circle cx={p.head.cx} cy={p.head.cy} r={6.2} fill={plain ? '#1F6B55' : '#F7F6F2'} />
          <Path d={p.shoulders} stroke={plain ? '#1F6B55' : '#F7F6F2'} strokeWidth={7.5} strokeLinecap="round" fill="none" />
        </G>
      ))}
      <Rect x="41" y="41" width="18" height="18" rx="5" fill="#F2C14E" />
    </Svg>
  );
}
