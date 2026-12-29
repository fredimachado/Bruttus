import { Pressable, StyleSheet, Text, View, useParameter } from '@soundor/react';
import { parameters as p } from './gestures';
import { AMBER, PRINT } from './layout';

type Flag = typeof p.bright | typeof p.boost | typeof p.extraBoost | typeof p.thick | typeof p.cab | typeof p.double
  | typeof p.inputBoost | typeof p.rightInputBoost | typeof p.inputEq | typeof p.rightInputEq;

export function Led({ on }: { on: boolean }) {
  return <View accessible={false} style={[s.led, on ? s.lit : null]} />;
}

/** A latching push button with its lamp. It stays in while it is on. A frame's title can stand in for its label. */
function PushButton({ name, hint, on, onPress, label, wide = false, dim = false }: {
  name: string; hint: string; on: boolean; onPress: () => void; label?: string; wide?: boolean; dim?: boolean;
}) {
  return (
    <Pressable accessibilityRole="togglebutton" accessibilityLabel={name} accessibilityHint={hint}
      accessibilityState={{ checked: on }} onPress={onPress}
      style={({ focusVisible }) => [s.root, { outlineWidth: focusVisible ? 2 : 0 }]}>
      {({ pressed, hovered }) => (
        <>
          {label && <Text accessible={false} style={[s.label, dim ? { opacity: 0.66 } : null]}>{label}</Text>}
          <View accessible={false} style={s.row}>
            <Led on={on && !dim} />
            <View style={[s.well, wide ? { width: 58, height: 34 } : null]}>
              <View style={[s.cap, on || pressed ? s.down : null, hovered && !pressed ? { backgroundColor: on ? '#a5aba8' : '#e6e9e7' } : null, dim ? s.out : null]} />
            </View>
          </View>
        </>
      )}
    </Pressable>
  );
}

export function Switch({ parameter, hint, dim = false, bare = false }: {
  parameter: Flag; hint: string; dim?: boolean; bare?: boolean;
}) {
  const on = useParameter(parameter);
  return (
    <PushButton name={parameter.info.label} label={bare ? undefined : parameter.info.label.toUpperCase()} hint={hint} on={on} dim={dim}
      onPress={() => parameter.set(!parameter.get(), { history: true })} />
  );
}

/** One button for both channels. In is Overdrive. */
export function ChannelButton() {
  const overdrive = useParameter(p.channel) === 'overdrive';
  return (
    <PushButton wide name="Overdrive channel" label="CHANNEL" on={overdrive}
      hint={overdrive ? 'Switches to Drive' : 'Switches to Overdrive'}
      onPress={() => p.channel.set(p.channel.get() === 'overdrive' ? 'drive' : 'overdrive', { history: true })} />
  );
}

const s = StyleSheet.create({
  root: { alignItems: 'center', gap: 3, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4, cursor: 'pointer', outlineColor: PRINT },
  label: { color: PRINT, fontFamily: 'Geist', fontSize: 12, lineHeight: 15, fontWeight: 'bold', letterSpacing: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  led: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#3b2a10', borderWidth: 1.5, borderColor: '#0b0e0d' },
  lit: { backgroundColor: AMBER, boxShadow: [{ blur: 9, color: '#ffb02ecc' }] },
  well: { width: 42, height: 22, padding: 2, borderRadius: 3, backgroundColor: '#0b0e0d' },
  cap: { flex: 1, borderRadius: 2, backgroundColor: '#ced3d1', borderTopWidth: 1.5, borderTopColor: '#fbfcfb',
    borderBottomWidth: 4, borderBottomColor: '#7d8583' },
  out: { backgroundColor: '#76807b', borderTopColor: '#909a95', borderBottomColor: '#4a5450' },
  down: { marginTop: 2, backgroundColor: '#979e9b', borderTopColor: '#5d6462', borderBottomWidth: 1, borderBottomColor: '#b6bcba' },
});
