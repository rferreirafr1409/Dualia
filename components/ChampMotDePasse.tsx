// Un champ mot de passe que l'on peut relire.
//
// La regle demande 10 caracteres, un chiffre et un symbole : tapee a
// l'aveugle sur un telephone, une faute de frappe est probable, et invisible.
// L'oeil affiche ce qui est saisi. `nouveau` distingue la creation d'un mot de
// passe de la saisie d'un mot de passe existant, pour que le trousseau du
// telephone propose le bon geste.
import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, TextInputProps, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS } from '../constants/theme';
import { TRADUCTIONS } from '../constants/i18n';
import { useStore } from '../store/useStore';

type Props = Omit<TextInputProps, 'secureTextEntry'> & { nouveau?: boolean };

export default function ChampMotDePasse({ nouveau = false, style, ...props }: Props) {
  const langue = useStore((s) => s.langue);
  const t = TRADUCTIONS[langue].motDePasse;
  const [visible, setVisible] = useState(false);
  return (
    <View>
      <TextInput
        {...props}
        style={[style, styles.champ]}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoComplete={nouveau ? 'new-password' : 'current-password'}
        textContentType={nouveau ? 'newPassword' : 'password'}
      />
      <Pressable
        style={styles.oeil}
        onPress={() => setVisible((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={visible ? t.masquer : t.afficher}
      >
        <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} color={COLORS.ardoise} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  champ: { paddingRight: 48 },
  oeil: {
    position: 'absolute', right: 0, top: 0, bottom: 0, width: 48,
    alignItems: 'center', justifyContent: 'center',
  },
});
