import { Pressable, type PressableProps } from 'react-native';
import { useFocusStyle } from './focus';

/** Same keyboard outline as the existing primary and secondary buttons. */
export function FocusButton({ style, ...props }: Omit<PressableProps, 'onFocus' | 'onBlur'>) {
  const focus = useFocusStyle();
  return <Pressable accessibilityRole="button" {...props} {...focus.handlers}
    style={state => [typeof style === 'function' ? style(state) : style, focus.style]} />;
}
