import React, { type ReactElement, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { formatClock } from '@/lib/dates';
import { placedSessionIds, sessionById } from '@/lib/term/doc';
import { problems, toSlot, type Problem } from '@/lib/term/evaluate';
import type { Session, TermPlanDoc, Weekday } from '@/lib/term/types';

import { Block, type GridBlock } from './Block';
import { WEEKDAYS } from './SessionRow';

const HOUR_HEIGHT = 60;
const LANE_WIDTH = 104;
const TIME_WIDTH = 56;
const HEADER_HEIGHT = 24;
const GAP_AMBER = '#d97706';

const minutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** Clashes and short gaps between the placed sessions. */
export function placedProblems(doc: TermPlanDoc): Problem[] {
  const sessions = sessionById(doc);
  const slots = doc.placements.flatMap(p => {
    const found = sessions.get(p.sessionId);
    return found ? [toSlot(found.session, found.child.id)] : [];
  });
  return problems(slots, doc.allowApart);
}

/** A short-gap marker: `minute` is the middle of the gap, in minutes since midnight. */
type GapMark = { key: string; minute: number; lane: number; text: string };

type Column = { weekday: Weekday; lanes: number; blocks: { block: GridBlock; lane: number }[]; gaps: GapMark[] };

type Layout = { firstHour: number; hours: number; columns: Column[] };

/** Side-by-side lanes for one day's blocks: each goes in the first lane that is free at its start. */
function assignLanes(blocks: GridBlock[]): { block: GridBlock; lane: number }[] {
  const laneEnds: number[] = [];
  return [...blocks]
    .sort((x, y) => minutes(x.session.start) - minutes(y.session.start) || minutes(x.session.end) - minutes(y.session.end))
    .map(block => {
      const start = minutes(block.session.start);
      let lane = laneEnds.findIndex(end => end <= start);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = minutes(block.session.end);
      return { block, lane };
    });
}

function layout(doc: TermPlanDoc): Layout {
  const sessions = sessionById(doc);
  const all = [...sessions.values()];
  const placed = placedSessionIds(doc);
  const found = placedProblems(doc);
  const nameOf = (sessionId: string) => sessions.get(sessionId)?.group.name ?? '';
  const others = (sessionId: string, kind: Problem['kind']) =>
    found.filter(p => p.kind === kind && (p.a === sessionId || p.b === sessionId)).map(p => nameOf(p.a === sessionId ? p.b : p.a));

  const blocks: GridBlock[] = doc.placements.flatMap(p => {
    const entry = sessions.get(p.sessionId);
    if (!entry) return [];
    return [
      {
        placementId: p.id,
        ...entry,
        clashWith: others(p.sessionId, 'clash'),
        gapWith: others(p.sessionId, 'gap'),
        hasOthers: entry.group.sessions.some(s => !placed.has(s.id)),
      },
    ];
  });

  const starts = all.map(e => minutes(e.session.start));
  const ends = all.map(e => minutes(e.session.end));
  const firstHour = all.length ? Math.floor(Math.min(...starts) / 60) : 0;
  const lastHour = all.length ? Math.ceil(Math.max(...ends) / 60) : 0;
  const weekdays = [...new Set(all.map(e => e.session.weekday))].sort((x, y) => x - y);

  const columns = weekdays.map(weekday => {
    const laid = assignLanes(blocks.filter(b => b.session.weekday === weekday));
    const laneOf = new Map(laid.map(l => [l.block.session.id, l.lane]));
    const gaps = found.flatMap((p): GapMark[] => {
      const a = sessions.get(p.a)?.session;
      const b = sessions.get(p.b)?.session;
      if (p.kind !== 'gap' || !a || !b || a.weekday !== weekday) return [];
      const [earlier, later]: Session[] = minutes(a.start) <= minutes(b.start) ? [a, b] : [b, a];
      const middle = (minutes(earlier.end) + minutes(later.start)) / 2;
      const text = `Short gap between ${nameOf(earlier.id)} and ${nameOf(later.id)}`;
      return [{ key: `${p.a}|${p.b}`, minute: middle, lane: laneOf.get(later.id) ?? 0, text }];
    });
    return { weekday, lanes: Math.max(1, ...laid.map(l => l.lane + 1)), blocks: laid, gaps };
  });

  return { firstHour, hours: lastHour - firstHour, columns };
}

type Props = {
  doc: TermPlanDoc;
  onBlockPress: (placementId: string) => void;
  /** Wraps or replaces each block; gets the block and the default rendering of it, which fills the block's slot. */
  renderBlock?: (block: GridBlock, element: ReactElement) => ReactNode;
  /** Off while something is being dragged. */
  scrollEnabled?: boolean;
};

/**
 * The week: a column for each weekday that has any session, Mon to Sun, an hour per 60 pt from the
 * earliest start to the latest end. Overlapping blocks sit side by side; it scrolls sideways when wide.
 */
export function WeekGrid({ doc, onBlockPress, renderBlock, scrollEnabled = true }: Props) {
  const scheme = useColorScheme() ?? 'light';
  const colours = Colors[scheme];
  const { firstHour, hours, columns } = layout(doc);
  const height = hours * HOUR_HEIGHT;
  const toY = (m: number) => ((m - firstHour * 60) * HOUR_HEIGHT) / 60;
  const hourMarks = Array.from({ length: hours + 1 }, (_, i) => firstHour + i);

  return (
    <ScrollView horizontal scrollEnabled={scrollEnabled} contentContainerStyle={styles.grid}>
      <View style={{ width: TIME_WIDTH, paddingTop: HEADER_HEIGHT, height: height + HEADER_HEIGHT }}>
        {hourMarks.map(h => (
          <Text key={h} style={[styles.hour, { top: HEADER_HEIGHT + (h - firstHour) * HOUR_HEIGHT - 7, color: colours.icon }]}>
            {formatClock(`${h % 24}:00`)}
          </Text>
        ))}
      </View>
      {columns.map(column => (
          <View key={column.weekday} style={{ width: column.lanes * LANE_WIDTH }}>
            <Text accessibilityRole="header" style={[styles.day, { color: colours.text }]}>
              {WEEKDAYS[column.weekday - 1].label}
            </Text>
            <View style={[styles.body, { height, borderLeftColor: colours.icon }]}>
              {hourMarks.map(h => (
                <View key={h} style={[styles.line, { top: (h - firstHour) * HOUR_HEIGHT, backgroundColor: colours.icon }]} />
              ))}
              {column.blocks.map(({ block, lane }) => {
                const top = toY(minutes(block.session.start));
                const blockHeight = toY(minutes(block.session.end)) - top;
                const element = <Block block={block} onPress={() => onBlockPress(block.placementId)} style={styles.fill} />;
                return (
                  <View
                    key={block.placementId}
                    style={[styles.placed, { top, height: blockHeight, left: lane * LANE_WIDTH + 2, width: LANE_WIDTH - 4 }]}
                  >
                    {renderBlock ? renderBlock(block, element) : element}
                  </View>
                );
              })}
              {column.gaps.map(gap => (
                <Text
                  key={gap.key}
                  accessibilityLabel={gap.text}
                  style={[styles.gap, { top: toY(gap.minute) - 9, left: gap.lane * LANE_WIDTH + LANE_WIDTH / 2 - 8 }]}
                >
                  ⚠
                </Text>
              ))}
            </View>
          </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  grid: { paddingBottom: 8 },
  hour: { position: 'absolute', left: 0, fontSize: 11 },
  day: { height: HEADER_HEIGHT, textAlign: 'center', fontWeight: '700', fontSize: 14 },
  body: { borderLeftWidth: StyleSheet.hairlineWidth },
  line: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, opacity: 0.4 },
  placed: { position: 'absolute' },
  fill: { flex: 1 },
  gap: { position: 'absolute', fontSize: 16, color: GAP_AMBER, zIndex: 1 },
});
