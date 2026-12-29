import type { RangeParameter } from '@soundor/components';
import { useKnob } from '@soundor/components/headless';
import { Image, StyleSheet, Text, View } from '@soundor/react';
import { Circle, Line, Svg } from '@soundor/react/svg';
import type { parameters } from './gestures';
import { DIAL, PAINT, PRINT, SMALL } from './layout';
import cap from '../../assets/knob.svg';

export type Range = Extract<(typeof parameters)[keyof typeof parameters], { info: { type: 'float32' } }>;

/**
 * An aluminium knob on its printed scale: the name above, the value below.
 * `name` is what it is called where `label` alone would not tell.
 */
export function Dial({ parameter, label = parameter.info.label, name = parameter.info.label, hint, x, y, dim = false, small = false }: {
  parameter: Range | RangeParameter; label?: string; name?: string; hint?: string; x: number; y: number; dim?: boolean; small?: boolean;
}) {
  const { w, size, label: line, h } = small ? SMALL : DIAL;
  const art = { width: size, height: size };
  const knob = useKnob({ parameter, accessibilityLabel: name, accessibilityHint: hint }, { resetOnHome: true });
  return (
    <View style={[s.root, { left: x, top: y, width: w, height: h }]}>
      <Text accessible={false} style={[s.label, { height: line }, dim ? s.dim : null]}>{label.toUpperCase()}</Text>
      <View style={art}>
        <Image source={cap} style={[s.art, art, { opacity: knob.hovered || knob.pressed ? 1 : 0.94 }]} />
        <Svg {...knob.handlers} width={size} height={size} viewBox="-50 -50 100 100"
          style={{ borderRadius: size / 2, cursor: 'ns-resize',
            outlineWidth: knob.focusVisible ? 2 : 0, outlineColor: PRINT }}>
          {dim && <Circle r={46} fill={PAINT} fillOpacity={0.6} />}
          <Line x1={0} y1={-30} x2={0} y2={-9} stroke="#141816" strokeWidth={4.4}
            transform={`rotate(${(knob.normalized - 0.5) * 300})`} />
        </Svg>
      </View>
      <Text accessible={false} style={[s.value, small ? s.close : null, dim ? s.dim : null]}>{knob.valueText}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { position: 'absolute', alignItems: 'center' },
  label: { color: PRINT, fontFamily: 'Geist', fontSize: 12, lineHeight: 16, fontWeight: 'bold', letterSpacing: 0.7 },
  dim: { opacity: 0.66 },
  art: { position: 'absolute', left: 0, top: 0 },
  value: { height: 18, marginTop: 1, color: PRINT, fontFamily: 'Geist Mono', fontSize: 13, lineHeight: 18 },
  close: { height: 15, fontSize: 12, lineHeight: 15 },
});
