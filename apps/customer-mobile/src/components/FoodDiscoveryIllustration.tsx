import Svg, { Circle, Ellipse, Path } from 'react-native-svg';

type Props={primary:string;accent:string;size?:number};

export default function FoodDiscoveryIllustration({primary,accent,size=96}:Props){
  return <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
    <Circle cx={50} cy={50} r={48} fill="#fff4e3"/>
    <Path d="M23 51h54c-2 17-11 27-27 27S25 68 23 51Z" fill="#fff" stroke={primary} strokeWidth={3} strokeLinejoin="round"/>
    <Ellipse cx={50} cy={51} rx={27} ry={8} fill="#e7a54c"/>
    <Path d="M31 49c5-7 11-7 16 0 5-9 12-9 18 0" stroke="#fff1ce" strokeWidth={4} strokeLinecap="round"/>
    <Circle cx={40} cy={47} r={3} fill={accent}/>
    <Circle cx={57} cy={45} r={3} fill="#6e9a58"/>
    <Path d="M38 31c-4-5 3-7 0-12m13 12c-4-5 3-7 0-12m13 12c-4-5 3-7 0-12" stroke={primary} strokeWidth={2.5} strokeLinecap="round"/>
    <Path d="M29 81h42" stroke="#d7e5df" strokeWidth={3} strokeLinecap="round"/>
  </Svg>;
}
