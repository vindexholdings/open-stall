import { Tabs } from 'expo-router/js-tabs';
import { MainNav } from '../../components/MainNav';

/**
 * The four main destinations. They switch in place (Nearby, Favorites, Account, Settings) and keep their own tab history so
 * Back after a tab press returns to the previous tab. Everything that is OPENED from them (a restroom, a form, sign-in) is a
 * real stack screen in the root layout, which is what gives each opened screen its own history entry with its own
 * parameters and the native back gesture.
 *
 * The tab bar receives the library's own props (`state`, `descriptors`, `emitter`, `navigateToTab`, `insets`), passed straight through and
 * checked by the compiler: an earlier version cast them to a shape with a `navigation` object that this navigator does not provide, which
 * crashed on an iPhone the first time a tab was pressed (OS-IPHONE-TABS-01).
 */
export default function TabsLayout() {
  return (
    <Tabs backBehavior="history" screenOptions={{ headerShown: false }} tabBar={(props) => <MainNav {...props} />}>
      <Tabs.Screen name="index" options={{ title: 'Nearby', tabBarAccessibilityLabel: 'Nearby restrooms' }} />
      <Tabs.Screen name="favorites" options={{ title: 'Favorites' }} />
      <Tabs.Screen name="account" options={{ title: 'Account' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}
