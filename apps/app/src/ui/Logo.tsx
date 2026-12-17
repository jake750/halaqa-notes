import Svg, { Circle, Path, Rect } from 'react-native-svg';

/**
 * Halaqa mark: six people sitting in a circle (the ring, broken into arcs) around
 * one shared note (the centre). Same geometry as assets/logo.svg.
 */
export function ringArcs(cx: number, cy: number, r: number, count: number, gapDeg: number): string[] {
  const out: string[] = [];
  const step = 360 / count;
  for (let i = 0; i < count; i++) {
    const a0 = ((i * step + gapDeg / 2 - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * step - gapDeg / 2 - 90) * Math.PI) / 180;
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    out.push(`M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`);
  }
  return out;
}

export function Logo({ size = 64, plain }: { size?: number; plain?: boolean }) {
  const arcs = ringArcs(50, 50, 27, 6, 22);
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Halaqa">
      {!plain ? <Rect x="0" y="0" width="100" height="100" rx="28" fill="#1F6B55" /> : null}
      {arcs.map((d) => (
        <Path key={d} d={d} stroke="#F7F6F2" strokeWidth={9} strokeLinecap="round" fill="none" />
      ))}
      <Circle cx="50" cy="50" r="10" fill="#F2C14E" />
    </Svg>
  );
}
