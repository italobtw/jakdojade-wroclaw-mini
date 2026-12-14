import { NativeTabs } from 'expo-router/native-tabs';
import { useTheme } from '@/lib/theme';

export default function AppTabs() {
  const theme = useTheme();
  return (
    <NativeTabs tintColor={theme.text}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Mapa</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'map', selected: 'map.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="trip">
        <NativeTabs.Trigger.Label>Dokąd</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{
            default: 'arrow.triangle.turn.up.right.diamond',
            selected: 'arrow.triangle.turn.up.right.diamond.fill',
          }}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="favorites">
        <NativeTabs.Trigger.Label>Ulubione</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'star', selected: 'star.fill' }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
