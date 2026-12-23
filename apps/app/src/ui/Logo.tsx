import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { PEOPLE } from './logo-shape';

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
