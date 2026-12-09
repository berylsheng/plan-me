import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { currentStep, steps, type Step } from '@/lib/term/stages';
import type { TermPlanDoc } from '@/lib/term/types';

import { PRIORITY_LABEL } from './GroupForm';
import { TextButton } from './TextButton';

/** 'High (Mia)' in one-by-one mode, 'High' when planning together. */
function stepName(doc: TermPlanDoc, step: Step): string {
  const child = step.childId === null ? undefined : doc.children.find(c => c.id === step.childId);
  return child ? `${PRIORITY_LABEL[step.level]} (${child.name})` : PRIORITY_LABEL[step.level];
}

/** A string naming a step, for keys. */
export const stepKey = (step: Step): string => `${step.level}|${step.childId ?? ''}`;

type Props = {
  doc: TermPlanDoc;
  onConfirm: () => void;
  onWorkOutAgain: () => void;
  onReplan: (step: Step) => void;
  /** A save is running: actions are off. */
  busy?: boolean;
};

/** Where planning is up to, with Confirm, Work out again and a Re-plan menu for confirmed steps. */
export function StageBar({ doc, onConfirm, onWorkOutAgain, onReplan, busy = false }: Props) {
  const scheme = useColorScheme() ?? 'light';
  const [replanOpen, setReplanOpen] = useState(false);
  const step = currentStep(doc);
  const confirmed = steps(doc).filter(s => doc.confirmed.some(c => c.level === s.level && c.childId === s.childId));
  const status = !doc.started ? "Planning hasn't started." : step ? `Planning: ${stepName(doc, step)}` : 'Planned';

  return (
    <View style={styles.bar}>
      <Text style={[styles.status, { color: Colors[scheme].text }]}>{status}</Text>
      <View style={styles.actions}>
        {step ? <TextButton text={`Confirm ${PRIORITY_LABEL[step.level]}`} strong disabled={busy} onPress={onConfirm} /> : null}
        {step ? <TextButton text="Work out again" disabled={busy} onPress={onWorkOutAgain} /> : null}
        {confirmed.length > 0 ? <TextButton text="Re-plan" onPress={() => setReplanOpen(open => !open)} /> : null}
      </View>
      {replanOpen && confirmed.length > 0 ? (
        <View style={styles.menu}>
          {confirmed.map(s => (
            <TextButton
              key={stepKey(s)}
              text={`Re-plan ${stepName(doc, s)}`}
              disabled={busy}
              onPress={() => {
                setReplanOpen(false);
                onReplan(s);
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { marginBottom: 8 },
  status: { fontSize: 17, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  menu: { paddingLeft: 12 },
});
