import { Image, StyleSheet, Text, View, useNativeStream, useParameter } from '@soundor/react';
import { G, Line, Path, Svg } from '@soundor/react/svg';
import type { ReactNode } from 'react';
import { streams } from 'soundor:native';
import { Cabinets } from './cabinets';
import { Dial } from './dial';
import { parameters as p } from './gestures';
import { DIAL, DRIVE, FRAME, KNOBS, METER, NAME, NEEDLE, OVERDRIVE, PRINT, SPEAKER, TAKE, TONE, UNIT, VOLTS, swing, top } from './layout';
import { ChannelButton, Led, Switch } from './switches';
import enamel from '../../assets/enamel.png';
import face from '../../assets/meter.svg';
import name from '../../assets/name.svg';
import power from '../../assets/power.svg';
import preamp from '../../assets/preamp.svg';
import speaker from '../../assets/speaker.svg';

export function Unit({ at, art, children }: { at: number; art: typeof preamp; children: ReactNode }) {
  return (
    <View style={[s.unit, { top: top(at) }]}>
      <Image source={enamel} style={s.plate} />
      <Image source={art} style={s.plate} />
      {children}
    </View>
  );
}

export function Title({ frame, lamp, children }: { frame: { x: number }; lamp?: boolean; children: string }) {
  return (
    <View style={[s.title, { left: frame.x + FRAME.title }]}>
      {lamp !== undefined && <Led on={lamp} />}
      <Text style={s.print} accessibilityRole="header">{children}</Text>
    </View>
  );
}

export function Preamp() {
  const overdrive = useParameter(p.channel) === 'overdrive';
  const awake = !useParameter(p.bypass);
  return (
    <Unit at={1} art={preamp}>
      <View style={s.channel}><ChannelButton /></View>
      <Title frame={DRIVE} lamp={awake && !overdrive}>DRIVE CHANNEL</Title>
      <Dial parameter={p.drive} x={DRIVE.x + 4} y={KNOBS} dim={overdrive} />
      <Dial parameter={p.volume1} x={DRIVE.x + 100} y={KNOBS} dim={overdrive} />
      <View style={[s.buttons, { left: DRIVE.x + 196 }]}>
        <Switch parameter={p.bright} hint="Drive channel only" dim={overdrive} />
        <Switch parameter={p.boost} hint="Drive channel only" dim={overdrive} />
        <Switch parameter={p.extraBoost} hint="Drive channel only" dim={overdrive} />
      </View>
      <Title frame={OVERDRIVE} lamp={awake && overdrive}>OVERDRIVE CHANNEL</Title>
      <Dial parameter={p.overdrive} x={OVERDRIVE.x + 4} y={KNOBS} dim={!overdrive} />
      <Dial parameter={p.volume2} x={OVERDRIVE.x + 100} y={KNOBS} dim={!overdrive} />
      <View style={[s.buttons, { left: OVERDRIVE.x + 196 }]}>
        <Switch parameter={p.thick} hint="Fuller, with more gain" />
      </View>
      <Title frame={TONE}>TONE</Title>
      <Dial parameter={p.bass} x={TONE.x + 7} y={KNOBS} />
      <Dial parameter={p.middle} x={TONE.x + 109} y={KNOBS} />
      <Dial parameter={p.treble} x={TONE.x + 211} y={KNOBS} />
    </Unit>
  );
}

const { y: PIVOT, reach: REACH } = NEEDLE;
const MIDDLE = (UNIT.h - DIAL.h) / 2;

/** How far the supply gives way: further with more Sag, and the harder the output stage works. */
function SagMeter({ awake }: { awake: boolean }) {
  const volts = Math.max(0, useNativeStream(streams.sag) ?? 0);
  return (
    <View style={s.meter} accessibilityLabel="Supply sag">
      <Image source={face} style={[s.face, { opacity: awake ? 1 : 0.35 }]} />
      {VOLTS.numbers.map((v) => {
        const a = swing(v) * Math.PI / 180;
        const out = REACH + (v < 100 ? 23 : 27);
        return (
          <Text key={v} accessible={false} style={[s.number, { left: METER.w / 2 + out * Math.sin(a) - 15,
            top: PIVOT - out * Math.cos(a) - 8, color: v > VOLTS.red ? '#a32914' : '#1d1a14' }]}>{v}</Text>
        );
      })}
      <Text accessible={false} style={s.unitName}>SUPPLY SAG, VOLTS</Text>
      <Svg width={METER.w} height={METER.h} viewBox={`0 0 ${METER.w} ${METER.h}`} accessible={false} style={s.face}>
        <G transform={`translate(${METER.w / 2} ${PIVOT}) rotate(${swing(volts)})`}>
          <Line x1={2.5} y1={-REACH - 8} x2={2.5} y2={-30} stroke="#000" strokeOpacity={0.18} strokeWidth={2.4} />
          <Line x1={0} y1={-REACH - 10} x2={0} y2={-30} stroke="#14110c" strokeWidth={2} />
        </G>
        <Path d={`M${METER.w / 2 - 40} ${METER.h}A40 26 0 0 1 ${METER.w / 2 + 40} ${METER.h}Z`} fill="#171b19" />
      </Svg>
    </View>
  );
}

export function PowerAmp() {
  const awake = !useParameter(p.bypass);
  return (
    <Unit at={2} art={power}>
      <Image source={name} style={s.name} />
      <SagMeter awake={awake} />
      <Dial parameter={p.sag} x={690} y={MIDDLE} />
      <Dial parameter={p.depth} x={802} y={MIDDLE} />
      <Dial parameter={p.feedback} x={914} y={MIDDLE} />
      <Dial parameter={p.presence} x={1026} y={MIDDLE} />
    </Unit>
  );
}

export function GateLight() {
  const enabled = useParameter(p.gate) > -90;
  const open = (useNativeStream(streams.gateGain) ?? 0) > 0.5;
  const label = !enabled ? 'Gate off' : open ? 'Gate open' : 'Gate closed';
  const color = !enabled ? '#16201c' : open ? '#7ee08f' : '#ff5a3a';
  return <View accessibilityLabel={label} style={[s.gate, { backgroundColor: color }]} />;
}

export function SpeakerUnit() {
  const double = useParameter(p.double);
  return (
    <Unit at={3} art={speaker}>
      <View style={s.channel}><Switch parameter={p.cab} hint="Off gives the speaker's own signal, for a cabinet after the plugin" /></View>
      <Title frame={SPEAKER}>4×12 AND MICROPHONE</Title>
      <Cabinets />
      <Title frame={TAKE}>SECOND TAKE</Title>
      <View style={[s.buttons, { left: TAKE.x + 1 }]}>
        <Switch parameter={p.double} hint="Plays the guitar again, a little later, on the right" />
      </View>
      <Dial parameter={p.spread} x={TAKE.x + 91} y={KNOBS} dim={!double} />
      <Dial parameter={p.output} x={1026} y={KNOBS} />
    </Unit>
  );
}

const s = StyleSheet.create({
  unit: { position: 'absolute', left: UNIT.x, width: UNIT.w, height: UNIT.h },
  plate: { position: 'absolute', left: 0, top: 0, width: UNIT.w, height: UNIT.h },
  title: { position: 'absolute', top: FRAME.y - 8, height: 16, flexDirection: 'row', alignItems: 'center', gap: 7 },
  print: { color: PRINT, fontFamily: 'Geist', fontSize: 12, lineHeight: 16, fontWeight: 'bold', letterSpacing: 0.7 },
  channel: { position: 'absolute', left: 52, top: FRAME.y, width: 106, height: FRAME.h, alignItems: 'center', justifyContent: 'center' },
  buttons: { position: 'absolute', top: FRAME.y + 10, width: 100, height: FRAME.h - 14, alignItems: 'center', justifyContent: 'center', gap: 3 },
  name: { position: 'absolute', left: NAME.x, top: NAME.y, width: NAME.w, height: NAME.h },
  meter: { position: 'absolute', left: METER.x, top: METER.y, width: METER.w, height: METER.h, overflow: 'hidden' },
  face: { position: 'absolute', left: 0, top: 0, width: METER.w, height: METER.h },
  number: { position: 'absolute', width: 30, textAlign: 'center', fontFamily: 'Geist', fontSize: 13, lineHeight: 16, fontWeight: 'bold' },
  unitName: { position: 'absolute', left: 0, top: 75, width: METER.w, textAlign: 'center', color: '#1d1a14',
    fontFamily: 'Geist', fontSize: 11, lineHeight: 14, fontWeight: 'bold', letterSpacing: 0.8 },
  gate: { position: 'absolute', left: 228, top: KNOBS + 3, width: 10, height: 10, borderRadius: 5, pointerEvents: 'none',
    borderWidth: 1.5, borderColor: '#0b0e0d' },
});
