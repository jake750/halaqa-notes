/**
 * Halaqa mark: six classmates seen from above (a head and shoulders each), sitting in
 * a circle around one shared note (the saffron square). Same geometry as assets/logo.svg.
 */
export const PEOPLE = Array.from({ length: 6 }, (_, i) => {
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
