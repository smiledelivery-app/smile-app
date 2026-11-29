import Svg, { Circle, Path, Rect } from 'react-native-svg';

type Props={primary:string;accent:string;size?:number};

export default function DeliveryRiderIllustration({primary,accent,size=110}:Props){
  return <Svg width={size} height={size*0.75} viewBox="0 0 160 120" fill="none">
    <Circle cx={30} cy={22} r={3} fill="#b9dadd"/>
    <Circle cx={44} cy={15} r={2} fill="#b9dadd"/>
    <Circle cx={137} cy={33} r={3} fill="#b9dadd"/>
    <Circle cx={42} cy={91} r={17} fill="#fff" stroke="#174c52" strokeWidth={5}/>
    <Circle cx={42} cy={91} r={5} fill="#b9dadd"/>
    <Circle cx={122} cy={91} r={17} fill="#fff" stroke="#174c52" strokeWidth={5}/>
    <Circle cx={122} cy={91} r={5} fill="#b9dadd"/>
    <Path d="M43 89 65 67l22 4 14 18H59" stroke={primary} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="m88 72 16-3 13 19" stroke="#174c52" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M98 68 108 48h14" stroke={primary} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="m66 66 8-20 18 2 10 20-12 9-20-2z" fill="#287c7e"/>
    <Path d="m72 48-5-8 9-13 16 3 4 10-9 10z" fill="#18545a"/>
    <Circle cx={82} cy={29} r={10} fill="#d99d72"/>
    <Path d="M72 28c1-10 7-15 17-11l7 8-13-2-7 6z" fill={primary}/>
    <Path d="m71 45-12 13 12 7 11-13" stroke="#d99d72" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="m87 49 17 6" stroke="#d99d72" strokeWidth={5} strokeLinecap="round"/>
    <Rect x={34} y={38} width={27} height={24} rx={4} fill={accent}/>
    <Path d="M42 38v-4h11v4" stroke="#fff4d6" strokeWidth={3} strokeLinecap="round"/>
    <Path d="M23 111h111" stroke="#dce8e8" strokeWidth={3} strokeLinecap="round"/>
  </Svg>;
}
