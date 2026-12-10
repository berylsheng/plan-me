/**
 * The app is light only (app.json sets userInterfaceStyle to "light"). This always says light, so
 * every screen agrees even where that setting doesn't reach, such as the web build and Expo Go.
 */
export function useColorScheme(): 'light' {
  return 'light';
}
