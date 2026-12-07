import Svg, { Circle, Path, Rect } from 'react-native-svg';

type Props = { primary: string; soft: string; accent: string; size?: number };

export default function StorefrontIllustration({ primary, soft, accent, size = 120 }: Props) {
  return (
    <Svg width={size} height={size * 0.84} viewBox="0 0 160 134">
      <Circle cx="128" cy="25" r="17" fill={soft} opacity={0.8} />
      <Path d="M20 119h120v6H20z" fill={primary} opacity={0.14} />
      <Rect x="29" y="51" width="102" height="67" rx="7" fill="#ffffff" />
      <Path d="m20 53 12-29h96l12 29z" fill={primary} />
      <Path d="M20 50h120v7c0 6-4 10-10 10s-10-4-10-10c0 6-4 10-10 10s-10-4-10-10c0 6-4 10-10 10s-10-4-10-10c0 6-4 10-10 10s-10-4-10-10c0 6-4 10-10 10s-10-4-10-10v-7z" fill={accent} />
      <Path d="M20 50h24v7c0 6-4 10-10 10s-10-4-10-10v-7zm48 0h24v7c0 6-4 10-10 10s-10-4-10-10v-7zm48 0h24v7c0 6-4 10-10 10s-10-4-10-10v-7z" fill={primary} />
      <Rect x="39" y="79" width="34" height="39" rx="4" fill={soft} />
      <Rect x="84" y="75" width="34" height="43" rx="4" fill={primary} opacity={0.12} />
      <Rect x="90" y="81" width="22" height="19" rx="3" fill={accent} opacity={0.75} />
      <Path d="M101 81v19M90 90h22" stroke={primary} strokeWidth="2" opacity={0.7} />
      <Circle cx="66" cy="99" r="2" fill={primary} />
      <Path d="M31 52h98" stroke="#ffffff" strokeWidth="2" opacity={0.65} />
    </Svg>
  );
}
