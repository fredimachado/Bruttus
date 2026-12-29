import { Button, LevelMeter, ResizeGrip, SegmentedControl, Toggle, Tooltip } from '@soundor/components';
import { ThemeProvider } from '@soundor/components/theme';
import { Redo2, Undo2 } from '@soundor/icons/lucide';
import { Image, StyleSheet, Text, View, useHistory, useNativeStream, useStateValue } from '@soundor/react';
import { useEffect, useSyncExternalStore } from 'react';
import { history } from 'soundor:history';
import { streams } from 'soundor:native';
import { state, type CompareSide } from 'soundor:state';
import { root, type KeyboardEvent } from 'soundor:ui';
import { copySetup, other, reset, showSide } from './compare';
import { closeGestures, parameters as p } from './gestures';
import { InputUnit } from './input-unit';
import { subscribe, trimChanged } from './ir';
import { AMBER, DARK, HEADER, PRINT } from './layout';
import { PresetControls } from './preset-controls';
import { onHistoryKey } from './shortcuts';
import { PowerAmp, Preamp, SpeakerUnit } from './units';
import mark from '../../assets/bruttus.svg';

const theme = {
  color: {
    text: PRINT, textSecondary: '#ddd6c3', textMuted: '#c3bdac', textDisabled: '#8f8c80',
    background: DARK, surface: '#1f2824', surfaceInset: '#0f1412', surfaceElevated: '#1b2420', divider: '#3a4640',
    border: '#46544d', borderStrong: '#97a59d', danger: '#ff927c', positive: '#8fdc9c', warning: AMBER,
    accent: AMBER, accentStrong: '#ffc562', accentForeground: '#1d1303', focus: PRINT,
    selected: AMBER, selectedForeground: '#1d1303',
    display: '#050706', displayPositive: '#7ee08f', displayWarning: AMBER, displayDanger: '#ff5a3a',
  },
  radius: { radiusSm: 3, radiusMd: 3, radiusLg: 4 },
} as const;

function Meter({ input }: { input: boolean }) {
  const level = useNativeStream(input ? streams.inputPeak : streams.outputPeak);
  return (
    <View style={s.meter}>
      <Text style={s.caption}>{input ? 'IN' : 'OUT'}</Text>
      <LevelMeter label={input ? 'Input peak' : 'Output peak'} value={level} length={112}
        orientation="horizontal" size="lg" max={0} fallRate={0} ticks={[-60, -30, 0]}
        styles={{ label: { color: '#c3bdac', fontSize: 11 } }} />
    </View>
  );
}

function UndoRedo() {
  const { canUndo, canRedo, undoLabel, redoLabel } = useHistory();
  // An IR level still being changed is no step yet: Undo records it first.
  const changing = useSyncExternalStore(subscribe, trimChanged);
  const steps = [
    { name: 'Undo', Icon: Undo2, can: canUndo || changing, label: undoLabel, run: history.undo },
    { name: 'Redo', Icon: Redo2, can: canRedo, label: redoLabel, run: history.redo },
  ];
  return (
    <View style={s.history}>
      {steps.map(({ name, Icon, can, label, run }) => (
        <Tooltip key={name} content={label ? `${name}: ${label}` : name}>
          <Button accessibilityLabel={name} variant="ghost" disabled={!can} onPress={() => closeGestures(run)}
            leading={<Icon size={16} color={PRINT} />} styles={{ root: { width: 30, paddingHorizontal: 0 } }} />
        </Tooltip>
      ))}
    </View>
  );
}

/** Two setups of the panel to switch between, and a copy of the one showing to the other. */
function Compare() {
  const side = useStateValue(state.compareSide);
  const [from, to] = [side.toUpperCase(), other(side).toUpperCase()];
  return (
    <View style={s.history}>
      <SegmentedControl<CompareSide> label="Compare" size="sm" value={side} onChange={showSide}
        options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />
      <Tooltip content={`Copy ${from} to ${to}`}>
        <Button accessibilityLabel={`Copy ${from} to ${to}`} variant="ghost" size="sm" onPress={copySetup}
          styles={{ root: { width: 52, paddingHorizontal: 0 } }}>{`${from} → ${to}`}</Button>
      </Tooltip>
    </View>
  );
}

export function App() {
  // On the view's root, so that the keys arrive with nothing focused as well.
  useEffect(() => {
    const listener = (event: Event) => onHistoryKey(event as KeyboardEvent);
    root.addEventListener('keydown', listener);
    return () => root.removeEventListener('keydown', listener);
  }, []);
  return (
    <ThemeProvider theme={theme}>
      <View style={s.root}>
        <View style={s.header}>
          <Image source={mark} style={{ width: 40, height: 40 }} />
          <PresetControls />
          <Compare />
          <UndoRedo />
          <Button variant="ghost" size="sm" onPress={reset}>Reset</Button>
          <Meter input />
          <Meter input={false} />
          <Toggle parameter={p.bypass} style={{ width: 104, alignSelf: 'center' }} />
        </View>
        <InputUnit />
        <Preamp />
        <PowerAmp />
        <SpeakerUnit />
        <ResizeGrip style={{ position: 'absolute', right: 2, bottom: 2 }} />
      </View>
    </ThemeProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: DARK },
  header: { height: HEADER, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  history: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  caption: { color: PRINT, fontFamily: 'Geist', fontSize: 12, fontWeight: 'bold', letterSpacing: 0.7 },
});
