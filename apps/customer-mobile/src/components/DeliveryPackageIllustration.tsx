import Svg, { Path } from 'react-native-svg';

type Props = { primary: string; size?: number };

export default function DeliveryPackageIllustration({ primary, size = 96 }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 30 30">
      <Path
        fill={primary}
        d="M3 7C1.895 7 1 7.895 1 9v12a1 1 0 1 0 0 2h2.05C3.3 24.69 4.75 26 6.5 26s3.2-1.31 3.45-3h11.1c.25 1.69 1.7 3 3.45 3s3.2-1.31 3.45-3H29a1 1 0 1 0 0-2v-5c0-1.11-.9-2-2-2h-5c-.55 0-1-.45-1-1v-3c0-.55.45-1 1-1h2.86l-.34-.79A2.01 2.01 0 0 0 22.68 7H3Zm2 2.5a1.5 1.5 0 0 0 3 0 1.5 1.5 0 0 0 3 0 1.5 1.5 0 0 0 3 0 1.5 1.5 0 0 0 3 0c.49 0 .93.24 1.2.61V15c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1v-4.09c.3.06.62-.02.87-.27.27-.27.49-.55.63-.85Zm1.5 11.5A1.5 1.5 0 1 1 6.5 24a1.5 1.5 0 0 1 0-3Zm18 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z"
      />
    </Svg>
  );
}
