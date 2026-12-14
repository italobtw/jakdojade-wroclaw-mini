import { useLocalSearchParams } from 'expo-router';
import { MapScreen } from '@/components/MapScreen';

export default function IndexScreen() {
  const params = useLocalSearchParams<{ stopId?: string }>();
  const stopId = Array.isArray(params.stopId) ? params.stopId[0] : params.stopId;
  return <MapScreen initialStopId={stopId} />;
}
