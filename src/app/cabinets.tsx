import { Button, SegmentedControl, Toggle } from '@soundor/components';
import { defaultTheme, useTheme } from '@soundor/components/theme';
import { StyleSheet, Text, View, useParameter, useStateValue } from '@soundor/react';
import { Circle, G, Path, Svg } from '@soundor/react/svg';
import {
  useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject,
} from 'react';
import type { IrSide } from 'soundor:native';
import { state } from 'soundor:state';
import { announce, focusedNode, type UiNode } from 'soundor:ui';
import { Dial } from './dial';
import { parameters as p } from './gestures';
import * as ir from './ir';
import { AMBER, FRAME, KNOBS, PLAN, SPEAKER } from './layout';

// The speaker's frame: which cabinet each side plays. The built-in one has its
// microphone's drawing on the screen and its knobs beside it, an impulse response
// of the player's own has its name there and one knob for its level.

/** Milliseconds a change has to last to be spoken: a loaded file's fade is over by then. */
const SETTLED = 500;

/** Letters of a status that may take more than three lines, as an error of the system in it does. */
const LONG = 84;

const sideNames = { left: 'L', right: 'R' } as const;
const spokenNames = { left: 'Left', right: 'Right' } as const;
const opposite = { left: 'right', right: 'left' } as const;

function describe(playback: ir.Playback, loaded: boolean) {
  switch (playback.kind) {
    // The built-in cabinet is what there is until something else is known.
    case 'unconfirmed': return loaded && 'Waiting for audio.';
    case 'pending': return `The ${playback.playing ? 'last one' : 'built-in'} still plays.`;
    case 'fading': return 'Fading in.';
    case 'damaged': return 'Damaged, the built-in plays.';
    case 'ready': return false;
  }
}

/**
 * What is worth saying of the cabinets, of the side shown before the other one:
 * as it is written, and as it is spoken. `about` is whether it is of a side's own
 * response, and not just of where that is heard.
 */
function useStatus(shown: IrSide, cabinets: ir.Cabinets, loaded: Readonly<Record<IrSide, boolean>>) {
  const notices = useSyncExternalStore(ir.subscribe, ir.getNotices);
  const awaited = useSyncExternalStore(ir.subscribe, ir.getAwaited);
  const heard = useSyncExternalStore(ir.subscribe, ir.getPlayback);
  const cab = useParameter(p.cab);
  const double = useParameter(p.double);
  const linked = cabinets.kind === 'linked';

  const playback = (side: IrSide) => {
    const of = (voice: IrSide) => ir.playbackFor(voice, cabinets, heard);
    const said = of(side);
    const audible = cab && (side === 'left' || double);
    if (!audible) return said.kind === 'damaged' && 'Damaged.';
    // Of linked cabinets, both amplifiers play the left one's.
    const other = linked && double && said.kind === 'ready' ? of('right') : said;
    return describe(other, loaded[side]);
  };
  const about = (side: IrSide) => [
    // Of a side that was linked meanwhile, too.
    linked ? notices.left || notices.right : notices[side],
    awaited?.side === side && 'Waiting for the file…',
    playback(side),
  ].filter(Boolean).join(' ');
  const sides: readonly IrSide[] = linked ? ['left'] : [shown, opposite[shown]];
  const side = sides.find(side => about(side) !== '');
  const line = (names: Readonly<Record<IrSide, string>>) => [
    side && (linked ? about(side) : `${names[side]}: ${about(side)}`),
    cabinets.kind === 'stereo' && 'Stereo, one level.',
    // The switch and its lamp say this of the built-in cabinet by themselves.
    !cab ? (loaded.left || loaded.right) && 'Not heard: Cabinet is off.'
      : !linked && !double && `${names.right} not heard: Double is off.`,
  ].filter(Boolean).join(' ');
  return { line: line(sideNames), spoken: line(spokenNames), about: side !== undefined };
}

/** Speaks a new name with its status, or a new status alone, once it has lasted. */
function useAnnouncements(name: string, status: string) {
  const said = useRef({ name, status });
  useEffect(() => {
    if (said.current.name === name && said.current.status === status) return;
    const timer = setTimeout(() => {
      announce(said.current.name === name ? status : [`${name}.`, status].filter(Boolean).join(' '));
      said.current = { name, status };
    }, SETTLED);
    return () => clearTimeout(timer);
  }, [name, status]);
}

/** Controls that are not always there. With the focus in them, it goes to `heir` when they go. */
function Passing({ heir, children }: { heir: RefObject<UiNode | null>; children: ReactNode }) {
  const box = useRef<UiNode>(null);
  // This ends before the nodes are gone.
  useLayoutEffect(() => {
    const node = box.current;
    return () => { if (node?.contains(focusedNode())) heir.current?.focus(); };
  }, [heir]);
  return <View ref={box}>{children}</View>;
}

/**
 * A name on one line, its middle left out where it is too long: names of one
 * pack often differ at the end alone. A Text would drop the words that do not fit
 * without a trace, and draw a long word over what is beside it.
 */
function Name({ children: name, label }: { children: string; label: string }) {
  const box = useRef<UiNode>(null);
  const ruler = useRef<UiNode>(null);
  const [fitted, setFitted] = useState({ name, text: name });
  useLayoutEffect(() => {
    const letters = Array.from(name);
    const cut = (kept: number) => kept === letters.length ? name
      : `${letters.slice(0, Math.ceil(kept / 2)).join('')}…${letters.slice(letters.length - Math.floor(kept / 2)).join('')}`;
    // Tells of the room there is now and of each change of it, and of another font
    // in the ruler: a browser's bundled one may come long after the name is there.
    const watch = new ResizeObserver(() => {
      const room = box.current!.getBoundingClientRect().width;
      const resting = ruler.current!.text;
      const fits = (text: string) => {
        ruler.current!.text = text;
        return ruler.current!.getBoundingClientRect().width <= room;
      };
      let [least, most] = [0, letters.length];
      while (least < most) {
        const kept = Math.ceil((least + most) / 2);
        if (fits(cut(kept))) least = kept;
        else most = kept - 1;
      }
      ruler.current!.text = resting;
      setFitted({ name, text: cut(least) });
    });
    watch.observe(box.current!);
    watch.observe(ruler.current!);
    return () => watch.disconnect();
  }, [name]);
  return <View ref={box} style={s.nameBox}>
    <Text accessibilityLabel={label} style={s.name}>{fitted.name === name ? fitted.text : name}</Text>
    {/* The ruler rests on a text of its own: whoever looks for the name finds it once. */}
    <View style={s.rulerBox}><Text ref={ruler} accessible={false} style={s.name}>{`${name}…`}</Text></View>
  </View>;
}

/** Before the control in `node` takes a cancelled press for a release. */
function cancelOnPointerCancel(node: UiNode | null) {
  node?.addEventListener('pointercancel', ir.cancelTrim, true);
  return () => node?.removeEventListener('pointercancel', ir.cancelTrim, true);
}

/** The screen's width in its drawing, which is 132 high. */
const WIDE = 132 * PLAN.w / PLAN.h;

/** The speaker cut open from above, and the microphone before it. */
function Plan() {
  const green = useParameter(p.speaker) === 'g12m';
  const across = useParameter(p.micPosition) / 10;
  const away = useParameter(p.micDistance);
  const on = useParameter(p.cab);
  // Thirty centimetres on a log scale, so that the close ones are apart.
  const x = 100 + (WIDE - 146) * Math.log(away) / Math.log(30);
  const y = 60 + 42 * across;
  return (
    <Svg width={PLAN.w} height={PLAN.h} viewBox={`8 0 ${WIDE} 132`} accessible={false} style={{ opacity: on ? 1 : 0.35 }}>
      <Path d="M88 9H16V111H88V105H22V15H88Z" fill={AMBER} />
      <Path d="M84 18L52 46V74L84 102Z" fill={AMBER} fillOpacity={green ? 0.5 : 0.2} stroke={AMBER} strokeWidth={1.5} />
      <Path d="M52 46Q68 60 52 74Z" fill="#120c04" stroke={AMBER} strokeWidth={1.5} />
      <Path d="M34 43H52V77H34Z" fill={AMBER} fillOpacity={0.45} stroke={AMBER} strokeWidth={1.5} />
      <Path d="M92 9V111" stroke={AMBER} strokeWidth={1.5} strokeDasharray="2 3" fill="none" />
      <Path d={`M100 60H${WIDE - 2}`} stroke={AMBER} strokeOpacity={0.55} strokeWidth={1} strokeDasharray="8 3 2 3" fill="none" />
      <Path d={`M92 121H${x}M92 117V125M${x} 117V125`} stroke={AMBER} strokeWidth={1.5} fill="none" />
      <G transform={`translate(${x} ${y})`}>
        <Path d="M0 -6Q0 -9 4 -9H15V9H4Q0 9 0 6Z" fill={AMBER} />
        <Path d="M17 -7L44 -4.5V4.5L17 7Z" fill={AMBER} />
        <Circle cx={8} cy={0} r={3} fill="#120c04" />
      </G>
    </Svg>
  );
}

export function Cabinets() {
  const left = useStateValue(state.irLeft);
  const right = useStateValue(state.irRight);
  const linked = useStateValue(state.irLinked);
  const stereo = useStateValue(state.irStereo);
  const cab = useParameter(p.cab);
  const [side, setSide] = useState<IrSide>('left');
  const load = useRef<UiNode>(null);
  const { color } = useTheme();
  // Its end comes before that of the controls in here, which would record a
  // trim still being changed.
  useLayoutEffect(ir.follow, []);
  const shown = linked ? 'left' : side;
  const level = useSyncExternalStore(ir.subscribe, () => ir.getTrim(shown));
  const names = { left: ir.irName(left), right: ir.irName(right) };
  const own = names[shown];
  const name = own ?? 'Built-in cabinet';
  const { line, spoken, about } = useStatus(shown, ir.readCabinets(), { left: left.length > 0, right: right.length > 0 });
  const whose = linked ? 'Both cabinets' : `${spokenNames[shown]} cabinet`;
  useAnnouncements(`${whose}: ${name}`, spoken);
  const status = line !== '' && <Text accessibilityLabel={`Cabinet status: ${spoken}`}
    style={[s.status, about && s.about, line.length > LONG && s.small]}>{line}</Text>;
  return <>
    <View style={s.choices}>
      <SegmentedControl parameter={p.speaker} size="md" fill />
      <View style={s.row}>
        <Button ref={load} size="sm" accessibilityHint={whose}
          styles={{ root: s.button }} onPress={() => void ir.load(shown)}>Load IR</Button>
        {own !== null && <Passing heir={load}>
          <Button size="sm" accessibilityLabel="Use built-in cabinet" accessibilityHint={whose}
            styles={{ root: s.half }} onPress={() => ir.clear(shown)}>Built-in</Button>
        </Passing>}
      </View>
      <View style={s.row}>
        {!linked && <Passing heir={load}>
          <SegmentedControl<IrSide> label="Cabinet side" size="sm" value={side} onChange={setSide}
            styles={{ root: s.sides, segment: s.side }}
            options={(['left', 'right'] as const).map(value => ({
              value, label: sideNames[value], hint: `${spokenNames[value]} cabinet: ${names[value] ?? 'Built-in cabinet'}`,
            }))} />
        </Passing>}
        <Toggle size="sm" value={linked} label={linked ? 'Link L/R' : 'Link'} accessibilityLabel="Link cabinets" onChange={ir.link}
          accessibilityHint="One cabinet for both sides"
          styles={{ indicator: s.noLamp,
            // As a chosen segment looks: linked is what they are to begin with.
            root: { ...s.button, ...s.toggle, borderColor: color.border, ...linked && { backgroundColor: color.selected } },
            label: { ...s.link, ...linked && { color: color.selectedForeground } } }} />
      </View>
    </View>
    {own === null
      ? <View accessibilityLabel={`${whose}: ${name}`} style={s.screen}>
        <Plan />
        {status && <View style={s.corner}>{status}</View>}
      </View>
      : <View style={s.screen}>
        <View style={[s.texts, { opacity: cab ? 1 : 0.6 }]}>
          <Text accessible={false} style={s.kind}>{`IMPULSE RESPONSE · ${linked ? 'L+R' : sideNames[shown]}`}</Text>
          <Name label={`${whose}: ${name}`}>{name}</Name>
          {status}
        </View>
      </View>}
    {level
      ? <Passing heir={load}>
        <View ref={cancelOnPointerCancel}>
          <Dial parameter={level} label="IR level" x={SPEAKER.x + 490} y={KNOBS} dim={!cab}
            name="IR level" hint={`${linked || stereo ? 'Both cabinets' : whose}. Delete for 0 dB.`} />
        </View>
      </Passing>
      // What a damaged response leaves to be heard is the built-in cabinet.
      : <>
        <Dial parameter={p.micPosition} label="Position" x={SPEAKER.x + 440} y={KNOBS} />
        <Dial parameter={p.micDistance} label="Distance" x={SPEAKER.x + 540} y={KNOBS} />
      </>}
  </>;
}

/** What has to fit is in the bundled font: a system's own may be far wider than that of Windows, as on Linux. */
const fontFamily = defaultTheme.font.sans;
const HALF = 58;

const s = StyleSheet.create({
  choices: { position: 'absolute', left: SPEAKER.x + 16, top: FRAME.y + 4, width: 122, height: FRAME.h - 4, justifyContent: 'center', gap: 9 },
  row: { flexDirection: 'row', gap: 122 - 2 * HALF },
  button: { flex: 1, height: 26, minWidth: 0, paddingHorizontal: 0 },
  half: { width: HALF, height: 26, minWidth: 0, paddingHorizontal: 0 },
  sides: { width: HALF, height: 26, padding: 2 },
  side: { width: (HALF - 6) / 2, minWidth: 0, height: 20, paddingHorizontal: 0 },
  toggle: { borderWidth: 1, borderRadius: 3, justifyContent: 'center' },
  noLamp: { display: 'none' },
  link: { letterSpacing: 0 },
  screen: { position: 'absolute', left: PLAN.x, top: PLAN.y, width: PLAN.w, height: PLAN.h, overflow: 'hidden' },
  /** The part of the drawing that the microphone never reaches. */
  corner: { position: 'absolute', left: 82, top: 3, width: PLAN.w - 88 },
  texts: { paddingHorizontal: 12, paddingTop: 11 },
  kind: { color: AMBER, opacity: 0.75, fontFamily, fontSize: 10, lineHeight: 13, fontWeight: 'bold', letterSpacing: 0.8 },
  nameBox: { marginTop: 3, alignItems: 'flex-start', overflow: 'hidden' },
  name: { fontFamily, fontSize: 15, lineHeight: 21, fontWeight: 'bold', color: '#ffd48a' },
  rulerBox: { position: 'absolute', width: 10000, alignItems: 'flex-start', opacity: 0 },
  status: { marginTop: 3, fontFamily, fontSize: 11, lineHeight: 14, color: '#c99a4d' },
  // One more line of it fits, where the ordinary size has room for three.
  small: { marginTop: 1, fontSize: 10, lineHeight: 11 },
  about: { color: AMBER },
});
