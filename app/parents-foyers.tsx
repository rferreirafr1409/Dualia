// app/parents-foyers.tsx
//
// Deux listes simples : Parents (identité) et Foyers (contexte de vie des
// enfants). Clic sur une carte → fiche détaillée en modal. Pas de gros
// formulaire à l'arrivée — le premier écran reste immédiatement
// compréhensible.

import { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Modal, TextInput, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useStore } from '../store/useStore';
import { COLORS, SPACING, FONTS, RADIUS } from '../constants/theme';
import { FondModale } from '../components/EcranFormulaire';
import { TRADUCTIONS } from '../constants/i18n';
import type { Foyer, ParentRole } from '../types';
import { retour } from '../lib/navigation';
import { DEVISES, type Devise } from '../lib/comptes';
import { alerter, confirmer } from '../lib/dialogue';
import DemandesEnAttente from '../components/DemandesEnAttente';

export default function ParentsFoyersScreen() {
  const router = useRouter();
  const parents = useStore((s) => s.parents);
  const foyers = useStore((s) => s.foyers);
  const enfants = useStore((s) => s.enfants);
  const configFoyers = useStore((s) => s.configFoyers);
  const modifierFoyer = useStore((s) => s.modifierFoyer);
  const associerEnfantAuFoyer = useStore((s) => s.associerEnfantAuFoyer);
  const retirerEnfantDuFoyer = useStore((s) => s.retirerEnfantDuFoyer);
  const definirResidencePrincipale = useStore((s) => s.definirResidencePrincipale);
  const langue = useStore((s) => s.langue);
  const parentActif = useStore((s) => s.parentActif);
  const modifierMonPrenom = useStore((s) => s.modifierMonPrenom);
  const t = TRADUCTIONS[langue].parentsFoyers;

  // Modification de son propre prenom. Sans cet ecran, un parent inscrit
  // sans prenom restait « Parent 1 » partout, jusque dans « Bonjour Parent ».
  const [prenomOuvert, setPrenomOuvert] = useState(false);
  const [formPrenom, setFormPrenom] = useState('');
  const [sauvegardePrenom, setSauvegardePrenom] = useState(false);
  const [refusPrenom, setRefusPrenom] = useState(false);

  const ouvrirPrenom = () => {
    setRefusPrenom(false);
    setFormPrenom(parents[parentActif]?.nom ?? '');
    setPrenomOuvert(true);
  };

  const enregistrerPrenom = async () => {
    if (!formPrenom.trim()) return;
    setSauvegardePrenom(true);
    setRefusPrenom(false);
    try {
      const ok = await modifierMonPrenom(formPrenom);
      if (!ok) {
        setRefusPrenom(true);
        return;
      }
      setPrenomOuvert(false);
    } finally {
      setSauvegardePrenom(false);
    }
  };

  const devise = useStore((s) => s.devise);
  const changerDevise = useStore((s) => s.changerDevise);
  const montantsSaisis = useStore((s) => s.depenses.length > 0 || !!s.cadreFamilial);
  const [deviseEnCours, setDeviseEnCours] = useState(false);

  // Changer la devise touche les deux parents et tous les montants : on le dit
  // avant, sauf si l'espace n'en contient encore aucun.
  const choisirDevise = async (choix: Devise) => {
    if (choix === devise || deviseEnCours) return;
    if (montantsSaisis) {
      const oui = await confirmer(
        t.deviseConfirmerTitre, t.deviseConfirmer(t.devises[choix]), t.deviseChanger, t.deviseAnnuler
      );
      if (!oui) return;
    }
    setDeviseEnCours(true);
    try {
      if (!(await changerDevise(choix))) alerter(t.sectionDevise, t.deviseRefus);
    } finally {
      setDeviseEnCours(false);
    }
  };

  const [foyerOuvert, setFoyerOuvert] = useState<Foyer | null>(null);
  const [formNom, setFormNom] = useState('');
  const [formAdresse, setFormAdresse] = useState('');
  const [formVille, setFormVille] = useState('');
  const [formAdresseVisible, setFormAdresseVisible] = useState(false);
  const [sauvegarde, setSauvegarde] = useState(false);
  const [refus, setRefus] = useState(false);

  // Le foyer ouvert m'appartient-il ? C'est le serveur qui l'a dit, via le
  // drapeau modifiable. L'ecran s'y conforme pour ne pas proposer une
  // modification que la base refusera.
  const monFoyer = foyerOuvert?.modifiable === true;

  // Les foyers placeholder ("Second foyer") ne s'affichent que s'ils sont
  // déjà réclamés — sinon ils n'existent que côté technique, en attente
  // que le second parent rejoigne via le lien d'invitation.
  const foyersVisibles = foyers.filter((f) => !f.estPlaceholder);

  const ouvrirFoyer = (foyer: Foyer) => {
    setRefus(false);
    setFoyerOuvert(foyer);
    setFormNom(foyer.nom);
    setFormAdresse(foyer.adresse ?? '');
    setFormVille(foyer.ville ?? '');
    setFormAdresseVisible(foyer.adresseVisible);
  };

  const enregistrerFoyer = async () => {
    if (!foyerOuvert) return;
    setSauvegarde(true);
    setRefus(false);
    try {
      const enregistre = await modifierFoyer(foyerOuvert.id, {
        nom: formNom.trim() || foyerOuvert.nom,
        adresse: formAdresse.trim() || undefined,
        ville: formVille.trim() || undefined,
        adresseVisible: formAdresseVisible,
      });
      // Refus de la base : on garde la fenetre ouverte et on le dit. La
      // fermer donnerait a voir un enregistrement qui n'a pas eu lieu.
      if (!enregistre) {
        setRefus(true);
        return;
      }
      setFoyerOuvert(null);
    } finally {
      setSauvegarde(false);
    }
  };

  const toggleEnfantDansFoyer = (enfantId: string) => {
    if (!foyerOuvert) return;
    const dejaDedans = foyerOuvert.enfantIds.includes(enfantId);
    const residenceActuelle = foyerOuvert.enfantIdsResidencePrincipale ?? [];
    if (dejaDedans) {
      retirerEnfantDuFoyer(foyerOuvert.id, enfantId);
      setFoyerOuvert({
        ...foyerOuvert,
        enfantIds: foyerOuvert.enfantIds.filter((id) => id !== enfantId),
        enfantIdsResidencePrincipale: residenceActuelle.filter((id) => id !== enfantId),
      });
    } else {
      associerEnfantAuFoyer(foyerOuvert.id, enfantId);
      setFoyerOuvert({
        ...foyerOuvert,
        enfantIds: [...foyerOuvert.enfantIds, enfantId],
        enfantIdsResidencePrincipale: residenceActuelle,
      });
    }
  };

  const toggleResidencePrincipale = (enfantId: string, valeur: boolean) => {
    if (!foyerOuvert) return;
    definirResidencePrincipale(foyerOuvert.id, enfantId, valeur);
    const residenceActuelle = foyerOuvert.enfantIdsResidencePrincipale ?? [];
    setFoyerOuvert({
      ...foyerOuvert,
      enfantIdsResidencePrincipale: valeur
        ? [...residenceActuelle.filter((id) => id !== enfantId), enfantId]
        : residenceActuelle.filter((id) => id !== enfantId),
    });
  };

  const prenomsEnfants = (enfantIds: string[]) =>
    enfantIds
      .map((id) => enfants.find((e) => e.id === id)?.prenom)
      .filter(Boolean)
      .join(' · ');

  // Enfants réellement rattachés au foyer ouvert, pour la section résidence.
  const enfantsDuFoyerOuvert = foyerOuvert
    ? enfants.filter((e) => foyerOuvert.enfantIds.includes(e.id))
    : [];

  return (
    <SafeAreaView style={styles.conteneur} edges={['bottom']}>
      <View style={styles.header}>
        <Pressable onPress={() => retour(router, '/(tabs)/famille')} style={styles.retourBtn} hitSlop={8}>
          <Ionicons name="chevron-back" size={22} color={COLORS.vertProfond} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitre}>{t.titre}</Text>
          <Text style={styles.headerSous}>{t.sousTitre}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Les demandes d'acces d'un co-parent n'apparaissaient que sur
            l'accueil. C'est pourtant ici qu'on vient voir qui est dans
            l'espace. Ne rend rien quand il n'y a rien. */}
        <DemandesEnAttente />
        <Text style={styles.sectionLabel}>{t.sectionParents}</Text>
        {(['A', 'B'] as ParentRole[]).map((role) => {
          const p = parents[role];
          if (!p) return null;
          const moi = role === parentActif;
          return (
            <Pressable
              key={role}
              style={styles.parentCard}
              onPress={moi ? ouvrirPrenom : undefined}
              disabled={!moi}
              accessibilityRole={moi ? 'button' : undefined}
              accessibilityLabel={moi ? t.modifierPrenom : undefined}
            >
              <View style={[styles.avatar, { backgroundColor: p.couleur }]}>
                <Text style={styles.avatarTxt}>{(p.nom ?? '?').charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.parentNom}>{p.nom}</Text>
                <Text style={styles.parentStatut}>
                  {p.uuid ? t.compteActif : t.pasInvite}
                </Text>
              </View>
              {/* Le crayon ne s'affiche que sur sa propre fiche : la base
                  n'accepte que celle-la. */}
              {moi ? <Ionicons name="pencil-outline" size={18} color={COLORS.ardoise} /> : null}
            </Pressable>
          );
        })}

        <Text style={styles.sectionLabel}>{t.sectionFoyers}</Text>
        {foyersVisibles.length === 0 ? (
          <View style={styles.videCard}>
            <Text style={styles.videTxt}>{t.aucunFoyer}</Text>
            <Pressable style={styles.videCta} onPress={() => router.push('/configurer-foyer' as any)}>
              <Text style={styles.videCtaTxt}>{t.configurerFoyers}</Text>
            </Pressable>
          </View>
        ) : (
          foyersVisibles.map((foyer) => (
            <Pressable key={foyer.id} style={styles.foyerCard} onPress={() => ouvrirFoyer(foyer)}>
              <View style={[styles.foyerPuce, { backgroundColor: foyer.couleur || COLORS.vert }]} />
              <View style={{ flex: 1 }}>
                <View style={styles.foyerTitreLigne}>
                  <Text style={styles.foyerNom}>{foyer.nom}</Text>
                  {/* Le cadenas dit tout de suite ce qui se passera au clic. */}
                  {!foyer.modifiable ? (
                    <Ionicons name="lock-closed-outline" size={13} color={COLORS.ardoise} />
                  ) : null}
                </View>
                {foyer.ville ? <Text style={styles.foyerVille}>{foyer.ville}</Text> : null}
                {foyer.enfantIds.length > 0 ? (
                  <Text style={styles.foyerEnfants}>{prenomsEnfants(foyer.enfantIds)}</Text>
                ) : null}
                {(foyer.enfantIdsResidencePrincipale ?? []).length > 0 ? (
                  <Text style={styles.foyerResidence}>
                    {t.residencePrincipale(prenomsEnfants(foyer.enfantIdsResidencePrincipale ?? []))}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.ardoise} />
            </Pressable>
          ))
        )}

        <Text style={styles.sectionLabel}>{t.sectionDevise}</Text>
        <View style={styles.pillRow}>
          {DEVISES.map((d) => (
            <Pressable
              key={d}
              onPress={() => choisirDevise(d)}
              disabled={deviseEnCours}
              style={[styles.pill, d === devise && styles.pillActive]}
              accessibilityRole="radio"
              aria-checked={d === devise}
            >
              <Text style={[styles.pillText, d === devise && styles.pillTextActive]}>{t.devises[d]}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.deviseAide}>{t.deviseAide}</Text>
      </ScrollView>

      <Modal visible={!!foyerOuvert} animationType="slide" transparent onRequestClose={() => setFoyerOuvert(null)}>
        <FondModale style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
              <Text style={styles.modalTitre}>
                {monFoyer ? t.modifierFoyer : foyerOuvert?.nom}
              </Text>

              {/* Foyer de l'autre parent : on annonce la regle avant les
                  champs, pour que le gris des zones de saisie ne passe pas
                  pour une panne. */}
              {!monFoyer ? (
                <Text style={styles.lectureSeuleNote}>{t.lectureSeule}</Text>
              ) : null}

              <Text style={styles.fieldLabel}>{t.nomFoyer}</Text>
              <TextInput
                style={[styles.input, !monFoyer && styles.inputVerrouille]}
                value={formNom}
                onChangeText={setFormNom}
                editable={monFoyer}
                placeholder={t.nomFoyerPlaceholder}
                placeholderTextColor={COLORS.ardoise}
              />

              <Text style={styles.fieldLabel}>{t.adresse}</Text>
              {monFoyer || foyerOuvert?.adresse ? (
                <TextInput
                  style={[styles.input, !monFoyer && styles.inputVerrouille]}
                  value={formAdresse}
                  onChangeText={setFormAdresse}
                  editable={monFoyer}
                  placeholder={t.adressePlaceholder}
                  placeholderTextColor={COLORS.ardoise}
                />
              ) : (
                /* La rue n'est pas arrivee du serveur : elle n'est pas
                   partagee. On le dit, au lieu d'afficher un champ vide qui
                   laisserait croire qu'aucune adresse n'est renseignee. */
                <Text style={styles.adresseMasquee}>
                  {foyerOuvert?.adresseVisible ? t.aucuneAdresse : t.adresseMasquee}
                </Text>
              )}

              <Text style={styles.fieldLabel}>{t.ville}</Text>
              <TextInput
                style={[styles.input, !monFoyer && styles.inputVerrouille]}
                value={formVille}
                onChangeText={setFormVille}
                editable={monFoyer}
                placeholder={t.villePlaceholder}
                placeholderTextColor={COLORS.ardoise}
              />

              {/* Le reglage n'a de sens que sur son propre foyer. */}
              {monFoyer ? (
                <View style={styles.switchLigne}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.switchLabel}>{t.partagerRue}</Text>
                    <Text style={styles.switchDesc}>{t.partagerRueDesc}</Text>
                  </View>
                  <Switch value={formAdresseVisible} onValueChange={setFormAdresseVisible} />
                </View>
              ) : null}

              {enfants.length > 0 ? (
                <>
                  <Text style={styles.fieldLabel}>{t.enfantsDuFoyer}</Text>
                  <View style={styles.pillRow}>
                    {enfants.map((e) => {
                      const dedans = foyerOuvert?.enfantIds.includes(e.id);
                      return (
                        <Pressable
                          key={e.id}
                          onPress={() => toggleEnfantDansFoyer(e.id)}
                          style={[styles.pill, dedans && styles.pillActive]}
                        >
                          <Text style={[styles.pillText, dedans && styles.pillTextActive]}>{e.prenom}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {/* Résidence principale : la question ne se pose qu'en deux foyers.
                  En foyer commun il n'y a qu'un domicile, rien à trancher. */}
              {configFoyers === 'deux_foyers' && enfantsDuFoyerOuvert.length > 0 ? (
                <>
                  <Text style={styles.fieldLabel}>{t.residencePrincipaleTitre}</Text>
                  <Text style={styles.residenceAide}>{t.residenceAide}</Text>
                  {enfantsDuFoyerOuvert.map((e) => (
                    <View key={e.id} style={styles.residenceLigne}>
                      <Text style={styles.residenceNom}>{e.prenom}</Text>
                      <Switch
                        value={(foyerOuvert?.enfantIdsResidencePrincipale ?? []).includes(e.id)}
                        onValueChange={(v) => toggleResidencePrincipale(e.id, v)}
                      />
                    </View>
                  ))}
                </>
              ) : null}

              {refus ? (
                <Text style={styles.refusTxt}>{t.refus}</Text>
              ) : null}

              <View style={styles.modalActions}>
                <Pressable style={styles.btnAnnuler} onPress={() => setFoyerOuvert(null)}>
                  <Text style={styles.btnAnnulerTxt}>{t.fermer}</Text>
                </Pressable>
                {/* Pas de bouton Enregistrer sur le foyer de l'autre : rien
                    a enregistrer, et le proposer serait mentir. */}
                {monFoyer ? (
                  <Pressable style={styles.btnValider} onPress={enregistrerFoyer} disabled={sauvegarde}>
                    <Text style={styles.btnValiderTxt}>{sauvegarde ? '...' : t.enregistrer}</Text>
                  </Pressable>
                ) : null}
              </View>
            </ScrollView>
          </View>
        </FondModale>
      </Modal>

      <Modal visible={prenomOuvert} animationType="slide" transparent onRequestClose={() => setPrenomOuvert(false)}>
        <FondModale style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitre}>{t.modifierPrenom}</Text>
            <Text style={styles.fieldLabel}>{t.prenom}</Text>
            <TextInput
              style={styles.input}
              value={formPrenom}
              onChangeText={setFormPrenom}
              placeholder={t.prenomPlaceholder}
              placeholderTextColor={COLORS.ardoise}
              autoFocus
              autoCapitalize="words"
              maxLength={40}
              returnKeyType="done"
              onSubmitEditing={enregistrerPrenom}
            />
            <Text style={styles.lectureSeuleNote}>{t.prenomAide}</Text>
            {refusPrenom ? <Text style={styles.refusTxt}>{t.refusPrenom}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable style={styles.btnAnnuler} onPress={() => setPrenomOuvert(false)}>
                <Text style={styles.btnAnnulerTxt}>{t.fermer}</Text>
              </Pressable>
              <Pressable
                style={[styles.btnValider, !formPrenom.trim() && { opacity: 0.5 }]}
                onPress={enregistrerPrenom}
                disabled={sauvegardePrenom || !formPrenom.trim()}
              >
                <Text style={styles.btnValiderTxt}>{sauvegardePrenom ? '...' : t.enregistrer}</Text>
              </Pressable>
            </View>
          </View>
        </FondModale>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  conteneur: { flex: 1, backgroundColor: COLORS.ivoire },
  foyerTitreLigne: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  inputVerrouille: { backgroundColor: COLORS.ivoire, color: COLORS.ardoise },
  lectureSeuleNote: {
    fontFamily: FONTS.body, fontSize: 12, color: COLORS.ardoise,
    lineHeight: 17, marginBottom: SPACING.md,
  },
  adresseMasquee: {
    fontFamily: FONTS.body, fontSize: 13, color: COLORS.ardoise,
    fontStyle: 'italic', marginBottom: SPACING.sm,
  },
  refusTxt: {
    fontFamily: FONTS.body, fontSize: 12, color: COLORS.erreur,
    lineHeight: 17, marginTop: SPACING.sm,
  },
  header: {
    flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm,
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.md, paddingBottom: SPACING.md,
  },
  retourBtn: { padding: SPACING.xs, marginTop: 2 },
  headerTitre: { fontFamily: FONTS.display, fontSize: 20, color: COLORS.vertProfond },
  headerSous: { fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ardoise, marginTop: 2 },

  content: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xxxl },
  sectionLabel: {
    fontFamily: FONTS.bodySemibold, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase',
    color: COLORS.ardoise, marginTop: SPACING.lg, marginBottom: SPACING.sm,
  },
  videTxt: { fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ardoise, marginBottom: SPACING.sm },
  videCard: {
    backgroundColor: COLORS.blanc, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.bordure,
    borderStyle: 'dashed', padding: SPACING.xl, alignItems: 'center',
  },
  videCta: { marginTop: SPACING.sm, backgroundColor: COLORS.vert, borderRadius: RADIUS.md, paddingHorizontal: SPACING.lg, paddingVertical: 10 },
  videCtaTxt: { fontFamily: FONTS.bodySemibold, fontSize: 13.5, color: COLORS.blanc },

  parentCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    backgroundColor: COLORS.blanc, borderRadius: RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.bordure,
  },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontFamily: FONTS.bodyBold, fontSize: 16, color: COLORS.blanc },
  parentNom: { fontFamily: FONTS.bodySemibold, fontSize: 15, color: COLORS.texte },
  parentStatut: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.ardoise, marginTop: 2 },

  foyerCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    backgroundColor: COLORS.blanc, borderRadius: RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.bordure,
  },
  foyerPuce: { width: 12, height: 12, borderRadius: 6 },
  foyerNom: { fontFamily: FONTS.bodySemibold, fontSize: 15, color: COLORS.texte },
  foyerVille: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.ardoise, marginTop: 2 },
  foyerEnfants: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.vert, marginTop: 2 },
  foyerResidence: { fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.ardoise, marginTop: 2 },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(28,43,37,0.5)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: COLORS.ivoire, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
    padding: SPACING.xl, paddingBottom: SPACING.xxxl, maxHeight: '85%',
  },
  modalTitre: { fontFamily: FONTS.display, fontSize: 19, color: COLORS.vertProfond },
  fieldLabel: { fontFamily: FONTS.bodySemibold, fontSize: 12, color: COLORS.ardoise, marginTop: SPACING.lg, marginBottom: 6 },
  input: {
    backgroundColor: COLORS.blanc, borderWidth: 1, borderColor: COLORS.bordure, borderRadius: RADIUS.md,
    paddingHorizontal: 12, paddingVertical: 10, fontFamily: FONTS.body, fontSize: 14, color: COLORS.vertProfond,
  },
  switchLigne: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md, marginTop: SPACING.lg },
  switchLabel: { fontFamily: FONTS.bodySemibold, fontSize: 13.5, color: COLORS.vertProfond },
  switchDesc: { fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.ardoise, marginTop: 3, lineHeight: 16 },

  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  pill: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADIUS.full,
    backgroundColor: COLORS.blanc, borderWidth: 1, borderColor: COLORS.bordure,
  },
  pillActive: { backgroundColor: COLORS.vertProfond, borderColor: COLORS.vertProfond },
  pillText: { fontFamily: FONTS.bodySemibold, fontSize: 12.5, color: COLORS.ardoise },
  pillTextActive: { color: COLORS.ivoire },

  deviseAide: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.ardoise, lineHeight: 17, marginTop: SPACING.sm },
  residenceAide: { fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.ardoise, lineHeight: 16, marginBottom: SPACING.sm },
  residenceLigne: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: COLORS.blanc, borderWidth: 1, borderColor: COLORS.bordure, borderRadius: RADIUS.md,
    paddingHorizontal: 12, paddingVertical: 8, marginBottom: SPACING.sm,
  },
  residenceNom: { fontFamily: FONTS.bodySemibold, fontSize: 13.5, color: COLORS.vertProfond },

  modalActions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.xl },
  btnAnnuler: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.bordure },
  btnAnnulerTxt: { fontFamily: FONTS.bodySemibold, fontSize: 13.5, color: COLORS.ardoise },
  btnValider: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: RADIUS.md, backgroundColor: COLORS.vert },
  btnValiderTxt: { fontFamily: FONTS.bodySemibold, fontSize: 13.5, color: COLORS.blanc },
});
