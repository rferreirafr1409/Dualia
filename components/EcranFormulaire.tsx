// Un formulaire dont le bouton reste atteignable quand le clavier est ouvert.
//
// Les ecrans de compte (creation, connexion, invitation, mot de passe)
// posaient leurs champs dans une simple View centree. Sur telephone, le
// clavier recouvrait le bas de l'ecran — la case des conditions et « Creer mon
// espace » — et rien ne permettait de faire defiler ni de fermer le clavier en
// touchant a cote : un nouvel inscrit restait bloque sur son mot de passe.
import React, { ReactNode } from 'react';
import {
  KeyboardAvoidingView, Platform, ScrollView, StyleProp, StyleSheet, ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../constants/theme';

// Ecran plein : defile, et se ferme en touchant hors d'un champ ou en faisant
// glisser la page.
//
// iOS : le ScrollView reserve lui-meme la place du clavier et amene le champ
// actif a l'ecran. Android est bord a bord, la fenetre ne se reduit plus pour
// le clavier : KeyboardAvoidingView s'en charge, decale de la marge haute
// posee par app/_layout.tsx.
//
// Pas de 'on-drag' sur le web : il s'y declenche a chaque defilement, y
// compris celui du navigateur vers le champ, et fermerait le clavier aussitot.
export function EcranFormulaire({
  children, contentContainerStyle, style,
}: { children: ReactNode; contentContainerStyle?: StyleProp<ViewStyle>; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      style={[styles.ecran, style]}
      behavior={Platform.OS === 'android' ? 'padding' : undefined}
      keyboardVerticalOffset={insets.top}
    >
      <ScrollView
        style={styles.defilement}
        contentContainerStyle={contentContainerStyle}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// Fond d'une fenetre qui monte du bas : la carte remonte au-dessus du clavier
// au lieu d'etre recouverte.
export function FondModale({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <KeyboardAvoidingView style={style} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  ecran: { flex: 1, backgroundColor: COLORS.ivoire },
  defilement: { flex: 1 },
});

export default EcranFormulaire;
