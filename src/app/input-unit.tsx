import { Button, Plot, SegmentedControl, Select } from '@soundor/components';
import { ThemeProvider } from '@soundor/components/theme';
import { useKnob } from '@soundor/components/headless';
import { StyleSheet, Text, View, useParameter } from '@soundor/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dial } from './dial';
import { parameters as p } from './gestures';
import { FLAT, curve } from './input-eq';
import { AMBER, BOOST, EQUALISER, GRAPH, KNOBS, PRINT, SIDES, SMALL } from './layout';
import { copySide, sides, type Side } from './sides';
import { Switch } from './switches';
import { GateLight, Title, Unit } from './units';
import art from '../../assets/input.svg';

const DIALS = 76;
const PITCH = EQUALISER.w / 5;
const glass = { color: { display: '#140e05' } } as const;

/** What one side's equaliser does, flat while it is off. */
function useCurve({ eq, kind, hz, q, db, low, high }: (typeof sides)[Side]) {
  const settings = {
    kind: useParameter(kind), hz: useParameter(hz), q: useParameter(q), db: useParameter(db),
    low: useParameter(low), high: useParameter(high),
  };
  const on = useParameter(eq);
  return useMemo(() => (on ? curve(settings) : FLAT), [on, ...Object.values(settings)]);
}

/** The curve on its screen. Its handle moves frequency and gain, and the wheel over it moves Q. */
function Graph({ side, heard, double }: { side: Side; heard: boolean; double: boolean }) {
  const { eq, hz, q, db } = sides[side];
  const [x, y] = [useParameter(hz), useParameter(db)];
  const lit = useParameter(eq) && heard;
  const [own, across] = [useCurve(sides[side]), useCurve(sides[side === 'left' ? 'right' : 'left'])];
  const wheel = useKnob({ parameter: q }).handlers.onWheel;
  const held = useRef(false);
  const hold = (on: boolean) => {
    if (held.current === on) return;
    held.current = on;
    for (const parameter of [hz, db]) {
      if (on) parameter.beginGesture({ history: true });
      else parameter.endGesture();
    }
  };
  // The other side may be chosen in the middle of a drag.
  useEffect(() => () => hold(false), []);
  const color = lit ? AMBER : '#8d8877';
  return (
    <ThemeProvider theme={glass}><Plot width={GRAPH.w} height={GRAPH.h} style={s.graph} accessibilityLabel={`${eq.info.label} response`}>
      <Plot.XAxis domain={[20, 20_000]} scale="log" ticks={[100, 1000, 10_000]}
        format={v => (v < 1000 ? `${v}` : `${v / 1000}k`)} />
      <Plot.YAxis domain={[-15, 15]} ticks={[-12, 0, 12]} format={v => `${v}`} />
      <Plot.Grid />
      {double && <Plot.Line points={across} extend color={PRINT} opacity={0.3} hideInReadout />}
      <Plot.Line points={own} extend color={color} />
      <Plot.Marker x={x} y={y} color={color} accessibilityLabel={`${eq.info.label} band`}
        describeValue={(x, y) => `${hz.format(x)}, ${db.format(y)}`}
        constrain={([x, y]) => [Math.min(20_000, Math.max(20, x)), Math.min(12, Math.max(-12, y))]}
        onMoveStart={() => hold(true)} onMoveEnd={() => hold(false)}
        onMove={([x, y]) => { hz.set(x); db.set(y); }} onWheel={wheel} />
    </Plot></ThemeProvider>
  );
}

function Controls({ side, heard, double }: { side: Side; heard: boolean; double: boolean }) {
  const set = sides[side];
  const boost = useParameter(set.boost) && heard;
  const eq = useParameter(set.eq) && heard;
  const at = (n: number) => ({ x: EQUALISER.x + n * PITCH + (PITCH - SMALL.w) / 2, y: DIALS, small: true, dim: !eq });
  return (
    <>
      <View style={[s.row, { left: BOOST.x, width: BOOST.w }]}>
        <Switch bare parameter={set.boost} dim={!heard} hint="A clean boost before the first valve" />
        <Select parameter={set.voice} label="" accessibilityLabel={set.voice.info.label} size="sm" width={110} style={{ marginTop: 4 }} />
      </View>
      <Dial parameter={set.level} label="Level" x={BOOST.x + (BOOST.w - SMALL.w) / 2} y={DIALS} small dim={!boost} />
      <View style={[s.row, { left: EQUALISER.x, width: EQUALISER.w }]}>
        <Switch bare parameter={set.eq} dim={!heard} hint="Shapes the guitar before the first valve" />
        <SegmentedControl parameter={set.kind} size="sm" />
      </View>
      <Dial parameter={set.hz} label="Frequency" {...at(0)} />
      <Dial parameter={set.q} label="Q" {...at(1)} />
      <Dial parameter={set.db} label="Gain" {...at(2)} />
      <Dial parameter={set.low} label="Low cut" {...at(3)} />
      <Dial parameter={set.high} label="High cut" {...at(4)} />
      <Graph side={side} heard={heard} double={double} />
    </>
  );
}

export function InputUnit() {
  const double = useParameter(p.double);
  const [side, setSide] = useState<Side>('left');
  const heard = side === 'left' || double;
  return (
    <Unit at={0} art={art}>
      <Dial parameter={p.input} x={48} y={KNOBS} />
      <Dial parameter={p.gate} x={148} y={KNOBS} />
      <GateLight />
      <View style={s.sides}>
        <Text style={s.print}>INPUT SIDE</Text>
        <SegmentedControl<Side> label="Input side" size="sm" fill style={s.wide} value={side} onChange={setSide}
          options={[
            { value: 'left', label: 'L', hint: 'The amplifier, or the first take with Double on' },
            { value: 'right', label: 'R', hint: 'The second take. Heard with Double on' },
          ]} />
        <View style={s.copies}>
          <Button size="sm" variant="ghost" accessibilityLabel="Copy L to R" styles={{ root: s.copy }}
            onPress={() => copySide('left')}>L → R</Button>
          <Button size="sm" variant="ghost" accessibilityLabel="Copy R to L" styles={{ root: s.copy }}
            onPress={() => copySide('right')}>R → L</Button>
        </View>
      </View>
      <Title frame={SIDES}>INPUT BOOST</Title>
      <Title frame={EQUALISER}>INPUT EQ</Title>
      <Controls key={side} side={side} heard={heard} double={double} />
      {!heard && <Text style={s.note}>R needs Double</Text>}
    </Unit>
  );
}

const s = StyleSheet.create({
  sides: { position: 'absolute', left: 816, top: 7, width: 284, height: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  print: { color: PRINT, fontFamily: 'Geist', fontSize: 12, lineHeight: 16, fontWeight: 'bold', letterSpacing: 0.7 },
  wide: { width: 102 },
  copies: { flexDirection: 'row', width: 94, justifyContent: 'space-between' },
  copy: { width: 46, paddingHorizontal: 0 },
  note: { position: 'absolute', left: GRAPH.x, top: GRAPH.y + 8, width: GRAPH.w - 12, textAlign: 'right', pointerEvents: 'none',
    color: AMBER, fontFamily: 'Geist', fontSize: 11, lineHeight: 14 },
  row: { position: 'absolute', top: 38, height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  graph: { position: 'absolute', left: GRAPH.x, top: GRAPH.y },
});
