import Svg, { Circle, Path, Rect } from 'react-native-svg';

type Props={primary:string;accent:string;size?:number};

export default function DeliveryPackageIllustration({primary,accent,size=96}:Props){
  return <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
    <Circle cx={50} cy={50} r={48} fill="#e5f1f1"/>
    <Path d="M20 70c12 0 13-13 25-13s13 13 25 13 11-8 15-13" stroke="#9abfc0" strokeWidth={3} strokeLinecap="round" strokeDasharray="3 5"/>
    <Rect x={26} y={38} width={43} height={36} rx={5} fill={primary}/>
    <Path d="m26 47 21 12 22-12M47 59v15" stroke="#e5f1f1" strokeWidth={3} strokeLinejoin="round"/>
    <Path d="m35 38 12-8 13 8" stroke={accent} strokeWidth={4} strokeLinejoin="round"/>
    <Path d="M75 26c-8 0-14 6-14 14 0 10 14 22 14 22s14-12 14-22c0-8-6-14-14-14Z" fill={accent}/>
    <Circle cx={75} cy={40} r={5} fill="#fff"/>
  </Svg>;
}
