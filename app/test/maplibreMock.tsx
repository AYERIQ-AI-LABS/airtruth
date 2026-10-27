// Jest stand-in for @maplibre/maplibre-react-native (Task 16, D23): its modules
// look up native components at import, which Jest has none of. Each component
// renders a View carrying its props, with a testID, so tests read what the app
// passed; the ref methods are jest.fns tests can inspect.
import { useEffect, useImperativeHandle, type ReactNode, type Ref } from 'react';
import { View } from 'react-native';

type Props = Record<string, unknown> & { children?: ReactNode };

export const cameraRef = {
  easeTo: jest.fn(),
  flyTo: jest.fn(),
  zoomTo: jest.fn(),
  setStop: jest.fn(() => Promise.resolve()),
};
export const sourceRef = {
  getClusterExpansionZoom: jest.fn((_id: number) => Promise.resolve(12)),
  getClusterLeaves: jest.fn(() => Promise.resolve([])),
  getClusterChildren: jest.fn(() => Promise.resolve([])),
  getData: jest.fn(() => Promise.resolve({ type: 'FeatureCollection', features: [] })),
};

function host(name: string, idProp?: string) {
  function Host({ children, ...props }: Props) {
    const id = idProp !== undefined && typeof props[idProp] === 'string' ? `-${props[idProp]}` : '';
    return (
      <View testID={`maplibre-${name}${id}`} {...props}>
        {children}
      </View>
    );
  }
  Host.displayName = `MapLibre.${name}`;
  return Host;
}

const MapHost = host('map');
const CameraHost = host('camera');
const SourceHost = host('source', 'id');

export function Map(props: Props) {
  return <MapHost {...props} />;
}
export function Camera({ ref, ...props }: Props & { ref?: Ref<typeof cameraRef> }) {
  useImperativeHandle(ref, () => cameraRef, []);
  return <CameraHost {...props} />;
}
export function GeoJSONSource({ ref, ...props }: Props & { ref?: Ref<typeof sourceRef> }) {
  useImperativeHandle(ref, () => sourceRef, []);
  return <SourceHost {...props} />;
}
export const Layer = host('layer', 'id');
const ImagesHost = host('images');
/** How many times an Images element mounted: a remount re-adds its images to the style. */
export const imageMounts = { count: 0 };
export function Images(props: Props) {
  useEffect(() => {
    imageMounts.count += 1;
  }, []);
  return <ImagesHost {...props} />;
}
export const VectorSource = host('vector-source', 'id');
export const Marker = host('marker');
export const ViewAnnotation = host('view-annotation');
export const UserLocation = host('user-location');
export const NativeUserLocation = host('native-user-location');
export const useCurrentPosition = jest.fn(() => null);
export const LocationManager = {
  start: jest.fn(),
  stop: jest.fn(),
  getCurrentPosition: jest.fn(() => Promise.resolve(null)),
  addListener: jest.fn(),
  removeListener: jest.fn(),
  setMinDisplacement: jest.fn(),
  requestAndroidLocationPermissions: jest.fn(() => Promise.resolve(false)),
};
export const LogManager = { setLogLevel: jest.fn(), onLog: jest.fn() };
export const NetworkManager = { setConnected: jest.fn() };
export const OfflineManager = {};
