import Svg, { Circle, Path, Rect } from 'react-native-svg';

type Props = { primary: string; soft: string; accent: string; size?: number };

export default function DeliveryVanIllustration({ primary, soft, accent, size = 122 }: Props) {
  return (
    <Svg width={size} height={size * 0.78} viewBox="0 0 160 125">
      <Circle cx="126" cy="27" r="18" fill={soft} opacity={0.75} />
      <Path d="M15 99h129v7H15z" fill={primary} opacity={0.14} />
      <Rect x="18" y="46" width="79" height="48" rx="8" fill={primary} />
      <Path d="M97 60h24l22 21v13H97z" fill={accent} />
      <Rect x="29" y="57" width="48" height="25" rx="4" fill="#ffffff" opacity={0.92} />
      <Path d="M104 66h14l13 13h-27z" fill="#ffffff" opacity={0.9} />
      <Rect x="40" y="63" width="20" height="17" rx="3" fill={soft} />
      <Path d="M50 63v17M40 71h20" stroke={primary} strokeWidth="2" opacity={0.65} />
      <Path d="M18 87h125v7H18z" fill={primary} />
      <Circle cx="47" cy="96" r="13" fill="#ffffff" />
      <Circle cx="47" cy="96" r="7" fill={primary} />
      <Circle cx="119" cy="96" r="13" fill="#ffffff" />
      <Circle cx="119" cy="96" r="7" fill={primary} />
      <Path d="M10 58H4M13 68H4" stroke={primary} strokeWidth="3" strokeLinecap="round" opacity={0.55} />
      <Path d="m122 43 4-6 4 6" fill="none" stroke={primary} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
