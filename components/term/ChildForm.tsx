import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FormField } from '@/components/auth/FormField';
import { BLUE } from '@/components/auth/styles';
import { normaliseTag } from '@/lib/family/validation';
import type { Child, TermPlanDoc } from '@/lib/term/types';
import { childProblems } from '@/lib/term/validation';

type Props = {
  child: Child;
  doc: TermPlanDoc;
  memberTags: readonly string[];
  /** True once stored; the form stays open otherwise. */
  onSave: (child: Child) => Promise<boolean>;
  onCancel: () => void;
};

/** A child's name and tag. The tag can't clash with another child's or a family member's. */
export function ChildForm({ child, doc, memberTags, onSave, onCancel }: Props) {
  const [name, setName] = useState(child.name);
  const [tag, setTag] = useState(child.tag);
  const [problems, setProblems] = useState<{ name?: string; tag?: string }>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const next: Child = { ...child, name: name.trim(), tag: normaliseTag(tag) ?? '' };
    const found = childProblems(next, doc, memberTags);
    setProblems(found);
    if (found.name || found.tag) return;
    setBusy(true);
    await onSave(next);
    setBusy(false);
  };

  return (
    <View style={styles.form}>
      <FormField label="Child's name" kind="name" value={name} onChangeText={setName} error={problems.name} />
      <FormField label="Tag" kind="tag" value={tag} onChangeText={setTag} error={problems.tag} />
      <View style={styles.buttons}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onCancel} hitSlop={8}>
          <Text style={styles.link}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Save child" disabled={busy} onPress={() => void save()} hitSlop={8}>
          <Text style={[styles.link, styles.strong]}>Save child</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { paddingVertical: 8 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 24 },
  link: { color: BLUE, fontSize: 16 },
  strong: { fontWeight: '700' },
});
