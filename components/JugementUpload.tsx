// components/JugementUpload.tsx
// Écran Dualia : upload d'un jugement/convention de divorce, orchestration
// du pipeline complet (PDF -> texte -> extraction clauses), en amont de
// l'écran de validation clause par clause (/validation-cadre).
//
// Ce composant ne fait AUCUNE écriture dans le cadre familial pendant
// l'extraction elle-même : il affiche le résultat brut, et ne crée le
// CadreFamilial (statut 'a_verifier') qu'au moment où l'utilisateur choisit
// explicitement de passer à la vérification.
//
// Le résultat est présenté sous forme de "capsules" thématiques distinctes
// (garde / pension / réévaluation / divers) car ce sont des sujets
// juridiquement et fonctionnellement indépendants les uns des autres.
//
// Sélection de fichier : voir lib/pickerFichierPDF.native.ts et
// lib/pickerFichierPDF.web.ts — la résolution par extension de fichier
// (faite par Metro au moment du build) garantit que expo-document-picker
// n'est jamais présent dans le bundle web, qui utilise à la place un
// <input type="file"> HTML natif. L'import direct d'expo-document-picker
// dans ce fichier cassait le bundle web entier ("Cannot use 'import.meta'
// outside a module") — c'est ce qui a été corrigé ici.

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Platform,
  Alert,
} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { useRouter } from 'expo-router';
import { useStore } from '../store/useStore';
import { formatMontant } from '../lib/comptes';
import { entetesBackend } from '../lib/appelBackend';
import { TRADUCTIONS } from '../constants/i18n';
import { choisirFichierPDF } from '../lib/pickerFichierPDF';
import { gardeDepuisExtraction, datesSpecialesDepuisExtraction } from '../lib/gardeJugement';
import type { CadreFamilial, ReglePartage } from '../types';
import { BACKEND_URL } from '../constants/environnement';
import { messageErreurBackend } from '../lib/erreursBackend';
import InformationIA from './InformationIA';
import { demanderConsentementIA } from '../lib/consentementIA';


const COLORS = {
  ivoire: '#F8F6F2',
  vertProfond: '#1C2B25',
  vert: '#2D6A4F',
  terracotta: '#B5927C',
  or: '#C9A84C',
  ardoise: '#6B7F7A',
  bleuAcier: '#4A6B8A',
};

type CapsuleProps = {
  titre: string;
  couleur: string;
  children: React.ReactNode;
};

function Capsule({ titre, couleur, children }: CapsuleProps) {
  return (
    <View style={[styles.capsule, { borderLeftColor: couleur }]}>
      <Text style={[styles.capsuleTitre, { color: couleur }]}>{titre}</Text>
      {children}
    </View>
  );
}

function LigneChamp({ label, valeur }: { label: string; valeur: string | null | undefined }) {
  if (!valeur) return null;
  return (
    <View style={styles.ligneChamp}>
      <Text style={styles.labelChamp}>{label}</Text>
      <Text style={styles.valeurChamp}>{valeur}</Text>
    </View>
  );
}

// Bandeau neutre et repliable pour les points de vigilance (OCR + incohérences).
function BandeauVerification({ items, texteLabel }: { items: string[]; texteLabel: (n: number) => string }) {
  const [ouvert, setOuvert] = useState(false);
  if (!items || items.length === 0) return null;

  return (
    <TouchableOpacity style={styles.bandeauVerif} onPress={() => setOuvert(!ouvert)} activeOpacity={0.7}>
      <Text style={styles.bandeauVerifTexte}>
        {ouvert ? '▾' : '▸'} {texteLabel(items.length)}
      </Text>
      {ouvert && (
        <View style={{ marginTop: 8 }}>
          {items.map((a, i) => (
            <Text key={i} style={styles.bandeauVerifDetail}>· {a}</Text>
          ))}
        </View>
      )}
    </TouchableOpacity>
  );
}

// Traduit le résultat brut de l'extraction en CadreFamilial. Ne crée une
// règle de répartition (ReglePartage) QUE pour les frais extrascolaires,
// et uniquement avec confiance "basse" quand le pourcentage n'est pas
// explicitement écrit dans le document : Dualia ne doit jamais présenter
// un chiffre inventé comme s'il venait de la convention.
//
// Le mode de garde et les dates spéciales passaient jusqu'ici par cette
// fonction sans y entrer : la capsule ci-dessous les affichait à l'écran,
// puis le cadre familial partait sans eux vers la base. Conséquence en
// bout de chaîne, `if (cadre.garde)` était toujours faux dans le store,
// donc aucun calendrier de garde n'était jamais généré depuis un
// jugement, et l'écran de validation n'avait rien à montrer. Le mapping
// vit dans lib/gardeJugement.ts, avec ses tests.
/** Nature de la pièce, déduite du SEUL mot par lequel le document se nomme.
 *  « Jugement », « ordonnance », « arrêt » désignent une décision rendue par
 *  une juridiction ; tout le reste — y compris une convention homologuée,
 *  dont l'homologation ne change pas la nature de l'acte — reste une
 *  convention. En cas de doute on ne monte pas en autorité. */
function natureDocument(typeDocument: unknown): 'jugement' | 'convention' {
  const texte = String(typeDocument ?? '').toLowerCase();
  return /jugement|ordonnance|arr[êe]t|sentencia|senten[çc]a|judgment|judgement/.test(texte)
    ? 'jugement'
    : 'convention';
}

/** Nom donné à la pièce dans le coffre-fort. Le libellé verbatim du document
 *  quand il en porte un — un avocat reconnaît « Jugement du juge aux affaires
 *  familiales » et pas « document_scan_0012.pdf ». Le sélecteur de fichier de
 *  Dualia ne rend que l'URI, jamais le nom d'origine : ce libellé est donc la
 *  seule désignation utile dont on dispose. Tronqué, parce que la colonne
 *  n'est pas faite pour une phrase. */
function nomPieceJugement(resultat: any, dateDuJour: string): string {
  const brut = String(resultat?.type_document ?? '').trim();
  const base = brut.length > 0 && brut.length <= 90 ? brut : 'Décision de justice';
  const date = String(resultat?.date_jugement ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${base} — ${date}` : `${base} — ${dateDuJour}`;
}

/** Note attachée à la pièce : la juridiction, verbatim, et rien d'inventé.
 *  `tribunal` est relevé par le backend mais n'est persisté par aucune colonne
 *  de `cadre_familial` ; la note du document est le seul endroit où cette
 *  information survit à un rechargement. */
function notePieceJugement(resultat: any): string | undefined {
  const tribunal = String(resultat?.tribunal ?? '').trim();
  const type = String(resultat?.type_document ?? '').trim();
  const morceaux = [type, tribunal].filter((m) => m.length > 0 && m.length <= 160);
  return morceaux.length > 0 ? morceaux.join(' — ') : undefined;
}

function construireCadreFamilial(resultat: any): CadreFamilial {
  const fraisExtra = resultat?.frais_extrascolaires;
  const pension = resultat?.pension_alimentaire;

  const aUnAccordDePrincipe =
    fraisExtra &&
    (fraisExtra.participation_pere_convenue === true ||
      (fraisExtra.postes_mentionnes && fraisExtra.postes_mentionnes.length > 0) ||
      fraisExtra.condition);

  const regles: ReglePartage[] = [];

  if (aUnAccordDePrincipe) {
    regles.push({
      id: `regle-${Date.now()}-activites`,
      categorie: 'activitesExtra',
      // 50/50 est une répartition standard par défaut, PAS un chiffre lu
      // dans le document — d'où confiance "basse" et l'absence de
      // clauseSource.reference. L'utilisateur doit la valider ou la modifier.
      partA: 50,
      partB: 50,
      clauseSource: {
        // texte_source = citation verbatim exigée par le backend (règle 4 du prompt) —
        // préférée à "condition"/"postes_mentionnes", qui sont des champs structurés,
        // pas la citation exacte du document. Confirmé le 08/09/2026.
        extrait: fraisExtra.texte_source || fraisExtra.condition || (fraisExtra.postes_mentionnes || []).join(', ') || undefined,
      },
      conditions: {
        accordPrealable: fraisExtra.participation_pere_convenue === true ? true : undefined,
      },
      detection: { confiance: 'basse', source: 'ia' },
      validation: { statut: 'a_verifier' },
    });
  }

  const periodiciteMap: Record<string, 'mensuelle' | 'trimestrielle' | 'autre'> = {
    mensuelle: 'mensuelle',
    mensuel: 'mensuelle',
    trimestrielle: 'trimestrielle',
    trimestriel: 'trimestrielle',
  };

  return {
    regles,
    pension:
      pension && pension.montant_initial_eur
        ? {
            montant: pension.montant_initial_eur,
            periodicite: periodiciteMap[String(pension.periodicite || '').toLowerCase()] ?? 'autre',
            // Exigence AIPD (risque "Modification non désirée", 08/09/2026) : la pension ne
            // doit jamais s'afficher sans sa source, au même titre que les règles de partage
            // ci-dessous. Champ confirmé le 08/09/2026 via api/extract-jugement.js :
            // pension_alimentaire.texte_source (citation verbatim exigée par le prompt système,
            // règle 4). Pas de "reference"/"page" distincts dans le schéma actuel du backend.
            clauseSource: pension.texte_source ? { extrait: pension.texte_source } : undefined,
          }
        : undefined,
    garde: gardeDepuisExtraction(resultat?.garde),
    datesSpeciales: datesSpecialesDepuisExtraction(resultat),
    documentSource: {
      id: `doc-${Date.now()}`,
      // La nature était codée en dur à 'convention' : un jugement du juge aux
      // affaires familiales était donc enregistré comme une convention entre
      // parents. Devant un magistrat la différence n'est pas de vocabulaire —
      // une convention se négocie, un jugement s'impose.
      //
      // Le backend relève déjà `type_document` VERBATIM, tel que le document
      // se nomme lui-même (« Jugement du juge aux affaires familiales »,
      // « Ordonnance de non-conciliation », « Convention de divorce par
      // consentement mutuel »). On s'appuie sur ce mot, et sur rien d'autre :
      // en l'absence de mot reconnu on retombe sur 'convention', qui ne
      // prétend à aucune autorité judiciaire.
      type: natureDocument(resultat?.type_document),
      date: resultat?.date_jugement || undefined,
    },
    statut: 'a_verifier',
  };
}

type JugementUploadProps = {
  /** Appelé une fois le cadre familial synchronisé, juste avant la navigation
   * vers /validation-cadre — permet à l'écran appelant (ex. la modal dans
   * documents.tsx) de se fermer proprement. Optionnel : le composant reste
   * utilisable seul, sans parent modal. */
  onTermine?: () => void;
};


// Alertes de fin de parcours, dans les quatre langues de l'app.
const LIBELLES_ERREURS: Record<'fr' | 'pt' | 'es' | 'en', { pieceNonArchiveeTitre: string; pieceNonArchivee: string; echecCadreTitre: string; echecCadre: string; erreurGenerique: string }> = {
  fr: {
    pieceNonArchiveeTitre: 'Pièce non archivée',
    pieceNonArchivee: "Les clauses sont enregistrées, mais le PDF n'a pas pu être déposé dans le coffre-fort. Vous pouvez l'ajouter à la main depuis Documents.",
    echecCadreTitre: "Échec de l'enregistrement",
    echecCadre: "Impossible d'enregistrer le cadre familial pour l'instant. Vérifiez votre connexion et réessayez.",
    erreurGenerique: 'Une erreur est survenue.',
  },
  pt: {
    pieceNonArchiveeTitre: 'Documento não arquivado',
    pieceNonArchivee: 'As cláusulas foram guardadas, mas o PDF não pôde ser colocado no cofre. Pode adicioná-lo manualmente a partir de Documentos.',
    echecCadreTitre: 'Falha ao guardar',
    echecCadre: 'Não é possível guardar o enquadramento familiar neste momento. Verifique a sua ligação e tente novamente.',
    erreurGenerique: 'Ocorreu um erro.',
  },
  es: {
    pieceNonArchiveeTitre: 'Documento no archivado',
    pieceNonArchivee: 'Las cláusulas se han guardado, pero el PDF no se ha podido depositar en la caja fuerte. Puedes añadirlo a mano desde Documentos.',
    echecCadreTitre: 'Error al guardar',
    echecCadre: 'No se puede guardar el marco familiar por ahora. Comprueba tu conexión y vuelve a intentarlo.',
    erreurGenerique: 'Se ha producido un error.',
  },
  en: {
    pieceNonArchiveeTitre: 'Document not archived',
    pieceNonArchivee: 'The clauses were saved, but the PDF could not be stored in the vault. You can add it manually from Documents.',
    echecCadreTitre: 'Could not save',
    echecCadre: 'The family framework cannot be saved right now. Check your connection and try again.',
    erreurGenerique: 'Something went wrong.',
  },
};

export default function JugementUpload({ onTermine }: JugementUploadProps) {
  const router = useRouter();
  const synchroniserCadreFamilial = useStore((s) => s.synchroniserCadreFamilial);
  const ajouterDocument = useStore((s) => s.ajouterDocument);
  const parentActif = useStore((s) => s.parentActif);
  const langue = useStore((s) => s.langue);
  const devise = useStore((s) => s.devise);
  const t = TRADUCTIONS[langue].decisions;

  const [statut, setStatut] = useState('idle'); // idle | extraction_texte | extraction_clauses | termine | erreur
  const [erreur, setErreur] = useState<string | null>(null);
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const [resultat, setResultat] = useState<any>(null);
  const [synchronisationEnCours, setSynchronisationEnCours] = useState(false);

  // Le PDF lui-même, gardé le temps de la session d'import.
  //
  // Il était lu, envoyé au backend pour extraction, puis JETÉ : la pièce
  // source n'existait nulle part. Ni dans le coffre-fort, ni dans les
  // décisions. Seules les clauses survivaient, dans `cadre_familial`. « Et le
  // jugement, il est où ? » est la première question d'un avocat, et la
  // réponse était : il n'y est plus.
  //
  // Variable d'état de composant, donc jamais écrite dans le stockage local —
  // un PDF de plusieurs méga-octets n'a rien à faire dans `persist`.
  const [pdfConserve, setPdfConserve] = useState<string | null>(null);

  const reinitialiser = () => {
    setStatut('idle');
    setErreur(null);
    setAvertissement(null);
    setResultat(null);
    setPdfConserve(null);
  };

  const lirePdfEnBase64 = async (asset: { uri: string }): Promise<string> => {
    if (Platform.OS === 'web') {
      const response = await fetch(asset.uri);
      const blob = await response.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = reader.result as string;
          resolve(result.split(',')[1]);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }
    return await FileSystem.readAsStringAsync(asset.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
  };

  const choisirEtTraiterPdf = async () => {
    reinitialiser();
    // DUA-162 : le texte du jugement part chez Anthropic pour la pré-lecture.
    // Accord demandé avant le choix du fichier ; sans lui, rien n'est envoyé.
    if (!(await demanderConsentementIA(langue))) return;

    const pick = await choisirFichierPDF();
    if (!pick) return;

    try {
      const pdfBase64 = await lirePdfEnBase64(pick);
      setPdfConserve(pdfBase64);

      // Étape 1 : PDF -> texte
      setStatut('extraction_texte');
      const texteResponse = await fetch(`${BACKEND_URL}/api/extract-pdf-text`, {
        method: 'POST',
        headers: await entetesBackend(),
        body: JSON.stringify({ pdfBase64 }),
      });
      const texteData = await texteResponse.json();

      if (!texteResponse.ok) {
        // Le backend rend soit une phrase, soit un code (espace_familial_requis,
        // plafond_journalier_atteint...) : on le traduit avant de l'afficher.
        throw new Error(messageErreurBackend(texteData.error, langue) || 'Échec extraction texte');
      }

      if (texteData.avertissement) {
        setAvertissement(texteData.avertissement);
      }

      // Étape 2 : texte -> clauses structurées
      setStatut('extraction_clauses');
      const clausesResponse = await fetch(`${BACKEND_URL}/api/extract-jugement`, {
        method: 'POST',
        headers: await entetesBackend(),
        body: JSON.stringify({ documentText: texteData.text }),
      });
      const clausesData = await clausesResponse.json();

      if (!clausesResponse.ok) {
        throw new Error(messageErreurBackend(clausesData.error, langue) || 'Échec extraction clauses');
      }

      setResultat(clausesData.extraction);
      setStatut('termine');
    } catch (err: any) {
      console.error('Erreur pipeline jugement:', err);
      setErreur(err.message);
      setStatut('erreur');
    }
  };

  /** Dépose le PDF dans le coffre-fort familial.
   *
   *  Rend le motif de l'échec, ou null si la pièce est bien archivée — on ne
   *  rend pas un booléen parce que « pas de PDF à archiver » et « le serveur
   *  a refusé » ne méritent pas le même message.
   *
   *  Appelé APRÈS la synchronisation du cadre, et son échec ne bloque donc
   *  pas la vérification : les clauses sont déjà enregistrées. Mais il est
   *  dit, parce qu'un cadre sans sa pièce est un cadre qu'aucun tiers ne
   *  pourra vérifier. */
  const archiverPiece = async (): Promise<string | null> => {
    if (!pdfConserve) return 'absent';

    const aujourdHui = new Date().toISOString();
    const nom = nomPieceJugement(resultat, aujourdHui.slice(0, 10));

    // Un parent qui réimporte son jugement ne doit pas remplir son coffre-fort
    // de copies. Le nom porte la date de la décision : deux imports de la même
    // pièce produisent donc le même nom, et le second est inutile.
    const dejaPresent = useStore
      .getState()
      .documents.some((d) => d.nom === nom && !!d.fichierUrl);
    if (dejaPresent) return null;

    const dateJugement = String(resultat?.date_jugement ?? '').slice(0, 10);
    try {
      await ajouterDocument(
        {
          id: `doc-${Date.now()}`,
          nom,
          categorie: 'juridique',
          auteurId: parentActif,
          date: /^\d{4}-\d{2}-\d{2}$/.test(dateJugement) ? dateJugement : aujourdHui,
          // JAMAIS true. Dualia n'horodate rien de façon qualifiée tant
          // qu'aucun contrat avec un prestataire de confiance n'est effectif.
          // Un badge « Certifié » sur la pièce maîtresse du dossier coûterait
          // la crédibilité de tout le reste.
          certifie: false,
          note: notePieceJugement(resultat),
          portee: 'famille',
          enfantIds: [],
        },
        { base64: pdfConserve, contentType: 'application/pdf' }
      );
      return null;
    } catch (e: any) {
      console.error('[Dualia] Pièce du jugement non archivée :', e);
      return e?.message ?? 'inconnu';
    }
  };

  const passerALaValidation = async () => {
    const cadre = construireCadreFamilial(resultat);
    setSynchronisationEnCours(true);
    try {
      await synchroniserCadreFamilial(cadre);

      const echecPiece = await archiverPiece();
      if (echecPiece && echecPiece !== 'absent') {
        const message = LIBELLES_ERREURS[langue].pieceNonArchivee + '\n\n' + echecPiece;
        if (Platform.OS === 'web') {
          window.alert(message);
        } else {
          Alert.alert(LIBELLES_ERREURS[langue].pieceNonArchiveeTitre, message);
        }
      }

      onTermine?.();
      router.push('/validation-cadre' as any);
    } catch (e: any) {
      const message = e?.message ?? LIBELLES_ERREURS[langue].erreurGenerique;
      if (Platform.OS === 'web') {
        window.alert(LIBELLES_ERREURS[langue].echecCadre + '\n\n' + message);
      } else {
        Alert.alert(LIBELLES_ERREURS[langue].echecCadreTitre, message);
      }
    } finally {
      setSynchronisationEnCours(false);
    }
  };

  const garde = resultat?.garde;
  // Ce que Dualia a réellement retenu du bloc garde — pas le brut affiché
  // au-dessus. La parité des week-ends en particulier est une lecture, et
  // elle doit être montrée avec la phrase qui l'a permise : c'est elle qui
  // décidera chez qui l'enfant dort douze semaines de suite.
  const gardeRetenue = React.useMemo(() => gardeDepuisExtraction(resultat?.garde), [resultat]);
  const datesSpeciales = React.useMemo(() => datesSpecialesDepuisExtraction(resultat), [resultat]);
  const pension = resultat?.pension_alimentaire;
  const indexation = pension?.indexation;
  const fraisExtra = resultat?.frais_extrascolaires;

  const aDuDivers =
    fraisExtra &&
    (fraisExtra.participation_pere_convenue !== null ||
      (fraisExtra.postes_mentionnes && fraisExtra.postes_mentionnes.length > 0) ||
      fraisExtra.condition);

  // Fusionne l'avertissement OCR global et les avertissements d'extraction
  // dans une seule liste, pour un seul bandeau au lieu de deux blocs séparés.
  const tousLesAvertissements: string[] = [
    ...(avertissement ? [avertissement] : []),
    ...(resultat?.avertissements ?? []),
  ];

  // Nombre réel de règles de répartition qui seront créées — jamais un
  // chiffre inventé ("12 règles") tant que l'extraction ne fournit pas
  // véritablement de pourcentages structurés.
  const nbReglesDetectees = aDuDivers ? 1 : 0;

  return (
    <View style={styles.container}>
      <Text style={styles.titre}>{t.jugementImportTitre}</Text>
      <Text style={styles.sousTitre}>{t.jugementImportSousTitre}</Text>
      {/* Le document part vers une IA : le dire avant (DUA-099). */}
      <InformationIA contexte="jugement" />

      {statut === 'idle' && (
        <TouchableOpacity style={styles.bouton} onPress={choisirEtTraiterPdf}>
          <Text style={styles.boutonTexte}>{t.choisirPdf}</Text>
        </TouchableOpacity>
      )}

      {(statut === 'extraction_texte' || statut === 'extraction_clauses') && (
        <View style={styles.chargement}>
          <ActivityIndicator size="large" color={COLORS.vert} />
          <Text style={styles.chargementTexte}>
            {statut === 'extraction_texte' ? t.lectureDocument : t.analyseClauses}
          </Text>
        </View>
      )}

      {statut === 'erreur' && (
        <View style={styles.encart}>
          <Text style={styles.encartErreur}>{erreur}</Text>
          <TouchableOpacity style={styles.boutonSecondaire} onPress={reinitialiser}>
            <Text style={styles.boutonSecondaireTexte}>{t.reessayer}</Text>
          </TouchableOpacity>
        </View>
      )}

      {statut === 'termine' && resultat && (
        <View style={styles.resultat}>
          <Text style={styles.sectionTitre}>{t.typeDocumentDetecte}</Text>
          <Text style={styles.texte}>{resultat.type_document}</Text>
          <LigneChamp label={t.tribunal} valeur={resultat.tribunal} />
          <LigneChamp label={t.dateJugement} valeur={resultat.date_jugement} />

          {/* CAPSULE 1 — Mode de garde */}
          {garde && (
            <Capsule titre={t.modeGarde} couleur={COLORS.vert}>
              <LigneChamp label={t.autoriteParentale} valeur={garde.autorite_parentale} />
              <LigneChamp label={t.residencePrincipale} valeur={garde.residence_principale} />
              <LigneChamp
                label={t.droitVisiteHebergement}
                valeur={garde.droit_visite_hebergement?.description_libre}
              />
              <LigneChamp
                label={t.transportAChargeDe}
                valeur={garde.droit_visite_hebergement?.transport_a_charge_de}
              />
              <LigneChamp label={t.clausesVoyage} valeur={garde.clauses_voyage} />
              <LigneChamp label={t.vacancesScolaires} valeur={gardeRetenue?.vacancesScolaires} />
              <LigneChamp label={t.confianceExtraction} valeur={garde.confiance} />
              {/* Le rythme de garde n'est pas déduit ici : il est confirmé
                  par le parent à l'écran suivant, en regard de la clause.
                  Voir l'en-tête de lib/gardeJugement.ts. */}
              <Text style={styles.citationSource}>{t.rythmeAConfirmer}</Text>
            </Capsule>
          )}

          {/* CAPSULE 1 bis — Dates spéciales. Le parent est conservé tel que
              le jugement le désigne (« chez le père ») : le rattachement à
              l'un des deux comptes se fait plus tard, à la validation, où
              Dualia sait qui est le père. */}
          {datesSpeciales && datesSpeciales.length > 0 && (
            <Capsule titre={t.datesSpeciales} couleur={COLORS.terracotta}>
              {datesSpeciales.map((d, i) => (
                <LigneChamp
                  key={i}
                  label={d.occasion}
                  valeur={
                    d.parentGenre === 'pere'
                      ? t.chezLePere
                      : d.parentGenre === 'mere'
                      ? t.chezLaMere
                      : d.texteSource ?? '—'
                  }
                />
              ))}
            </Capsule>
          )}

          {/* CAPSULE 2 — Pension alimentaire (montant) */}
          {pension && (
            <Capsule titre={t.pensionAlimentaire} couleur={COLORS.terracotta}>
              <LigneChamp
                label={t.montant}
                valeur={
                  pension.montant_initial_eur
                    ? `${formatMontant(Number(pension.montant_initial_eur), langue, devise)} / ${t.periodicite.toLowerCase()}${
                        pension.par_enfant_ou_global === 'par_enfant' ? t.totalTousEnfants : ''
                      }`
                    : null
                }
              />
              <LigneChamp label={t.nombreEnfantsConcernes} valeur={String(pension.nombre_enfants_concernes ?? '')} />
              <LigneChamp label={t.periodicite} valeur={pension.periodicite} />
              <LigneChamp label={t.dureeObligation} valeur={pension.duree_obligation} />
              <LigneChamp label={t.confianceExtraction} valeur={pension.confiance} />
            </Capsule>
          )}

          {/* CAPSULE 3 — Réévaluation de la pension (indexation) */}
          {indexation && indexation.presente && (
            <Capsule titre={t.reevaluationPension} couleur={COLORS.bleuAcier}>
              <LigneChamp label={t.indiceReference} valeur={indexation.indice_reference} />
              <LigneChamp label={t.dateRevisionAnnuelle} valeur={indexation.date_revision_annuelle} />
              <LigneChamp label={t.formuleTexteSource} valeur={indexation.formule_texte_source} />
              <Text style={styles.noteCapsule}>{t.noteIndexation}</Text>
            </Capsule>
          )}

          {/* CAPSULE 4 — Divers (frais extrascolaires, etc.) */}
          {aDuDivers && (
            <Capsule titre={t.divers} couleur={COLORS.or}>
              <LigneChamp
                label={t.participationFraisExtra}
                valeur={
                  fraisExtra.participation_pere_convenue === true
                    ? t.oui
                    : fraisExtra.participation_pere_convenue === false
                    ? t.non
                    : null
                }
              />
              <LigneChamp
                label={t.postesConcernes}
                valeur={fraisExtra.postes_mentionnes?.length ? fraisExtra.postes_mentionnes.join(', ') : null}
              />
              <LigneChamp label={t.condition} valeur={fraisExtra.condition} />
            </Capsule>
          )}

          {/* Bandeau de vigilance : repliable, discret, placé après les capsules
              pour ne pas prendre le pas sur l'information principale. */}
          <BandeauVerification items={tousLesAvertissements} texteLabel={t.pointsAVerifier} />

          {/* Résumé honnête avant de passer à la vérification : jamais un
              nombre de règles inventé. */}
          <View style={styles.resumeAvantValidation}>
            <Text style={styles.resumeAvantValidationTexte}>
              {nbReglesDetectees > 0 ? t.resumeReglesTrouvees(nbReglesDetectees) : t.resumeAucuneRegle}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.bouton}
            onPress={passerALaValidation}
            disabled={synchronisationEnCours}
          >
            {synchronisationEnCours ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.boutonTexte}>{t.verifierCadre}</Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.ivoire,
  },
  titre: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.vertProfond,
    marginBottom: 8,
  },
  sousTitre: {
    fontSize: 14,
    color: COLORS.ardoise,
    marginBottom: 24,
    lineHeight: 20,
  },
  bouton: {
    backgroundColor: COLORS.vert,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 8,
  },
  boutonTexte: {
    color: COLORS.ivoire,
    fontWeight: '600',
    fontSize: 15,
  },
  boutonSecondaire: {
    marginTop: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  boutonSecondaireTexte: {
    color: COLORS.vert,
    fontWeight: '600',
  },
  chargement: {
    alignItems: 'center',
    marginTop: 40,
  },
  chargementTexte: {
    marginTop: 12,
    color: COLORS.ardoise,
  },
  encart: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 16,
    marginTop: 16,
  },
  encartErreur: {
    color: '#B3261E',
  },
  bandeauVerif: {
    backgroundColor: '#F3F1EC',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginTop: 20,
  },
  bandeauVerifTexte: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ardoise,
  },
  bandeauVerifDetail: {
    fontSize: 12,
    color: COLORS.ardoise,
    lineHeight: 18,
    marginBottom: 4,
  },
  resultat: {
    marginTop: 16,
  },
  sectionTitre: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.vertProfond,
    marginTop: 16,
    marginBottom: 4,
  },
  texte: {
    fontSize: 14,
    color: COLORS.vertProfond,
    lineHeight: 20,
  },
  capsule: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginTop: 16,
    borderLeftWidth: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 1,
  },
  capsuleTitre: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 10,
  },
  ligneChamp: {
    marginBottom: 8,
  },
  labelChamp: {
    fontSize: 12,
    color: COLORS.ardoise,
    fontWeight: '600',
    marginBottom: 2,
  },
  valeurChamp: {
    fontSize: 14,
    color: COLORS.vertProfond,
    lineHeight: 19,
  },
  citationSource: {
    fontSize: 12,
    color: COLORS.ardoise,
    fontStyle: 'italic',
    lineHeight: 17,
    marginTop: -2,
    marginBottom: 8,
  },
  noteCapsule: {
    fontSize: 12,
    color: COLORS.ardoise,
    fontStyle: 'italic',
    marginTop: 4,
  },
  resumeAvantValidation: {
    marginTop: 20,
    padding: 14,
    borderRadius: 10,
    backgroundColor: '#EEF1F0',
  },
  resumeAvantValidationTexte: {
    fontSize: 13,
    color: COLORS.vertProfond,
    lineHeight: 19,
  },
});
