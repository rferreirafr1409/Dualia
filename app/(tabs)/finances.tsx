import React, { useState, useMemo, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, Modal, TextInput, Alert, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Platform } from 'react-native';
let ImagePicker: typeof import('expo-image-picker') | null = null;
if (Platform.OS !== 'web') {
  ImagePicker = require('expo-image-picker');
}

function alertCompat(titre: string, message?: string) {
  if (Platform.OS === 'web') {
    window.alert(message ? titre + '\n\n' + message : titre);
  } else {
    Alert.alert(titre, message);
  }
}
import Ionicons from '@expo/vector-icons/Ionicons';
import * as FileSystem from 'expo-file-system/legacy';
import { useRouter } from 'expo-router';
import { useStore } from '../../store/useStore';
import { entetesBackend } from '../../lib/appelBackend';
import { COLORS, FONTS, SPACING, RADIUS } from '../../constants/theme';
import { FondModale } from '../../components/EcranFormulaire';
import { Depense, CategorieDepense, ParentRole, CategorieRegle, ReglePartage } from '../../types';
import DatePickerField from '../../components/DatePickerField';
import { TRADUCTIONS } from '../../constants/i18n';
import ErrorBoundary from '../../components/ErrorBoundary';
import { choisirFichierDocument } from '../../lib/pickerFichierDocument';
import { TAILLE_MAX_BASE64, estUneImage, normaliserType, typeImageStocke } from '../../lib/typesFichier';
import { ouvrirFichierStocke } from '../../lib/ouvrirFichierStocke';
import { jourLocal, aujourdHuiLocal, depuisJourLocal, ajouterAnnees } from '../../lib/dates';
import {
  centimes, repartir, calculerSolde, reconcilierLignes, grouperLignes,
  parserMontant, lignesDetailPourGroupe,
} from '../../lib/comptes';
import {
  libellesConditions, listerConditions, aDesConditions, basePartageable, depassePlafond,
} from '../../lib/conditionsCadre';
import { formatMontant as formatMontantBrut } from '../../lib/comptes';
import { BACKEND_URL } from '../../constants/environnement';
import { lireErreurBackend } from '../../lib/erreursBackend';
import { decouperTicket } from '../../lib/tuilesTicket';
import InformationIA from '../../components/InformationIA';
import { demanderConsentementIA } from '../../lib/consentementIA';
import { preparerTicketMobile } from '../../lib/tuilesTicketMobile';
import ChampTexte from '../../components/ChampTexte';

const URL_SCAN_TICKET = `${BACKEND_URL}/api/scan-ticket`;

// Libellés de la carte « Pension », définis ici plutôt que dans le gros objet
// de traductions de ce fichier : la carte est une addition, et la garder
// autonome évite d'avoir à toucher quatre blocs de langue pour deux phrases.
const LIBELLES_PENSION = {
  fr: {
    titre: 'Pension et revalorisation',
    titreSimple: 'Pension',
    sousTitre: (m: string) => `${m} — calculer l’indexation`,
  },
  es: {
    titre: 'Pensión y actualización',
    titreSimple: 'Pensión',
    sousTitre: (m: string) => `${m} — calcular la actualización`,
  },
  pt: {
    titre: 'Pensão e atualização',
    titreSimple: 'Pensão',
    sousTitre: (m: string) => `${m} — calcular a atualização`,
  },
  en: {
    titre: 'Child support and indexation',
    titreSimple: 'Child support',
    sousTitre: (m: string) => `${m} — work out the indexation`,
  },
} as const;

// Taille max (en pixels, côté le plus long) et qualité JPEG appliquées avant
// l'envoi d'une photo au serveur. Sans ça, une photo Android haute résolution
// (souvent plusieurs Mo une fois en base64) peut dépasser la limite de taille
// des fonctions serverless Vercel (~4,5 Mo), arriver tronquée côté serveur,
// et faire échouer la lecture détaillée du ticket (un seul article détecté
// au lieu du détail ligne par ligne). La version native compressait déjà
// (quality: 0.6) ; le chemin web ne le faisait pas — corrigé ici.
const PHOTO_MAX_DIMENSION = 1600;
const PHOTO_JPEG_QUALITY = 0.7;

// Durée de conservation d'un justificatif, en années. Passé ce délai, Dualia
// le signale aux parents : la suppression reste leur décision, jamais un
// effacement silencieux. Un justificatif qui disparaît tout seul la veille
// d'une discussion sur qui a payé quoi serait le pire des services.
const CONSERVATION_ANNEES = 1;

// Les dates de calendrier passent toutes par lib/dates : jourLocal pour
// écrire, depuisJourLocal pour relire. La colonne depenses.date est de type
// `date` côté Postgres — un toISOString() y perdait un jour dans tout fuseau
// positif (une dépense saisie le 1er juin à Paris arrivait au 31 mai).
function dateExpirationJustificatif(): string {
  return ajouterAnnees(aujourdHuiLocal(), CONSERVATION_ANNEES);
}

type PieceJointeEnAttente = { base64: string; contentType: string; nom: string };

type LibellesJustificatif = {
  joindre: string;
  justificatif: string;
  ouvrir: string;
  supprimer: string;
  annuler: string;
  retentionTitre: (n: number) => string;
  retentionSousTitre: string;
  retentionModalTitre: string;
  retentionExplication: string;
  conserveJusquau: (date: string) => string;
  echeanceAtteinte: string;
  confirmerSuppression: (nom: string) => string;
  typeNonSupporte: string;
  tropVolumineux: string;
  heicNonSupporte: string;
  fichierIllisible: string;
  soldeEquilibre: string;
  soldeDoit: (debiteur: string, crediteur: string) => string;
  chargeTotaleExplication: string;
  cadreSansRegle: string;
  montantIncoherent: string;
  ajustementLecture: string;
  ecartLecture: (total: string, lignes: string) => string;
  remiseRepartie: string;
  montantIllisible: string;
  cadreParCategorie: string;
  cadreFamilialPart: (a: number, b: number) => string;
};

const LIBELLES: Record<string, LibellesJustificatif> = {
  fr: {
    joindre: 'Joindre un justificatif',
    justificatif: 'Justificatif',
    ouvrir: 'Ouvrir',
    supprimer: 'Supprimer',
    annuler: 'Annuler',
    retentionTitre: (n) => (n === 1 ? '1 justificatif à examiner' : `${n} justificatifs à examiner`),
    retentionSousTitre: "Un an de conservation atteint",
    retentionModalTitre: 'Conservation des justificatifs',
    retentionExplication:
      "Dualia conserve chaque justificatif un an à compter de son dépôt. Passé ce délai, il vous le signale : la suppression reste votre décision, et celle de l'autre parent.",
    conserveJusquau: (date) => `Conservé jusqu'au ${date}`,
    echeanceAtteinte: 'Échéance atteinte',
    confirmerSuppression: (nom) => `Supprimer définitivement « ${nom} » ? Cette action est irréversible.`,
    typeNonSupporte: 'Format non accepté. PDF, Word, Excel, texte, JPG, PNG.',
    tropVolumineux: 'Fichier trop volumineux : 10 Mo maximum.',
    heicNonSupporte:
      "Cette photo est au format HEIC, que la plupart des ordinateurs n'ouvrent pas. Sur iPhone : Réglages › Appareil photo › Formats › « Plus compatible ».",
    fichierIllisible: 'Fichier illisible.',
    soldeEquilibre: 'Comptes équilibrés',
    soldeDoit: (debiteur, crediteur) => `${debiteur} doit à ${crediteur}`,
    chargeTotaleExplication:
      "Vous prenez cette dépense entièrement à votre charge : rien ne sera dû par l'autre parent.",
    cadreSansRegle: 'Aucune règle pour cette catégorie — partage 50/50',
    montantIncoherent: 'Le total lu sur le ticket est nul ou négatif. Corrigez les lignes avant d’enregistrer.',
    ajustementLecture: 'Ajustement (écart de lecture)',
    ecartLecture: (total, lignes) => `Le ticket indique ${total}, les lignes lues totalisent ${lignes}. La différence est ajoutée en « Autre » pour que le montant enregistré soit celui du ticket.`,
    remiseRepartie: 'Remise répartie',
    montantIllisible: 'Montant illisible. Écrivez-le avec deux décimales, par exemple 1234,56 ou 12,50.',
    cadreParCategorie: 'Selon le cadre familial (par catégorie)',
    cadreFamilialPart: (a, b) => `Cadre familial : ${a}/${b}`,
  },
  pt: {
    joindre: 'Anexar comprovativo',
    justificatif: 'Comprovativo',
    ouvrir: 'Abrir',
    supprimer: 'Eliminar',
    annuler: 'Cancelar',
    retentionTitre: (n) => (n === 1 ? '1 comprovativo a rever' : `${n} comprovativos a rever`),
    retentionSousTitre: 'Um ano de conservação atingido',
    retentionModalTitre: 'Conservação dos comprovativos',
    retentionExplication:
      'A Dualia conserva cada comprovativo durante um ano a partir do depósito. Findo esse prazo, avisa-o: a eliminação continua a ser a sua decisão, e a do outro progenitor.',
    conserveJusquau: (date) => `Conservado até ${date}`,
    echeanceAtteinte: 'Prazo atingido',
    confirmerSuppression: (nom) => `Eliminar definitivamente «${nom}»? Esta ação é irreversível.`,
    typeNonSupporte: 'Formato não aceite. PDF, Word, Excel, texto, JPG, PNG.',
    tropVolumineux: 'Ficheiro demasiado grande: 10 MB no máximo.',
    heicNonSupporte:
      'Esta foto está no formato HEIC, que a maioria dos computadores não abre. No iPhone: Definições › Câmara › Formatos › «Mais compatível».',
    fichierIllisible: 'Ficheiro ilegível.',
    soldeEquilibre: 'Contas equilibradas',
    soldeDoit: (debiteur, crediteur) => `${debiteur} deve a ${crediteur}`,
    chargeTotaleExplication:
      'Assume esta despesa na totalidade: o outro progenitor não deverá nada.',
    cadreSansRegle: 'Sem regra para esta categoria — divisão 50/50',
    montantIncoherent: 'O total lido no recibo é nulo ou negativo. Corrija as linhas antes de guardar.',
    ajustementLecture: 'Ajuste (diferença de leitura)',
    ecartLecture: (total, lignes) => `O recibo indica ${total}, as linhas lidas somam ${lignes}. A diferença é adicionada em «Outro» para que o valor registado seja o do recibo.`,
    remiseRepartie: 'Desconto distribuído',
    montantIllisible: 'Montante ilegível. Escreva-o com duas decimais, por exemplo 1234,56 ou 12,50.',
    cadreParCategorie: 'Segundo o quadro familiar (por categoria)',
    cadreFamilialPart: (a, b) => `Quadro familiar: ${a}/${b}`,
  },
  es: {
    joindre: 'Adjuntar justificante',
    justificatif: 'Justificante',
    ouvrir: 'Abrir',
    supprimer: 'Eliminar',
    annuler: 'Cancelar',
    retentionTitre: (n) => (n === 1 ? '1 justificante por revisar' : `${n} justificantes por revisar`),
    retentionSousTitre: 'Un año de conservación alcanzado',
    retentionModalTitre: 'Conservación de los justificantes',
    retentionExplication:
      'Dualia conserva cada justificante un año desde su depósito. Pasado ese plazo, te avisa: la eliminación sigue siendo tu decisión, y la del otro progenitor.',
    conserveJusquau: (date) => `Conservado hasta el ${date}`,
    echeanceAtteinte: 'Plazo alcanzado',
    confirmerSuppression: (nom) => `¿Eliminar definitivamente «${nom}»? Esta acción es irreversible.`,
    typeNonSupporte: 'Formato no aceptado. PDF, Word, Excel, texto, JPG, PNG.',
    tropVolumineux: 'Archivo demasiado grande: 10 MB como máximo.',
    heicNonSupporte:
      'Esta foto está en formato HEIC, que la mayoría de los ordenadores no abre. En iPhone: Ajustes › Cámara › Formatos › «Más compatible».',
    fichierIllisible: 'Archivo ilegible.',
    soldeEquilibre: 'Cuentas equilibradas',
    soldeDoit: (debiteur, crediteur) => `${debiteur} debe a ${crediteur}`,
    chargeTotaleExplication:
      'Asumes este gasto por completo: el otro progenitor no deberá nada.',
    cadreSansRegle: 'Sin regla para esta categoría — reparto 50/50',
    montantIncoherent: 'El total leído en el ticket es nulo o negativo. Corrige las líneas antes de guardar.',
    ajustementLecture: 'Ajuste (diferencia de lectura)',
    ecartLecture: (total, lignes) => `El ticket indica ${total}, las líneas leídas suman ${lignes}. La diferencia se añade en «Otro» para que el importe registrado sea el del ticket.`,
    remiseRepartie: 'Descuento repartido',
    montantIllisible: 'Importe ilegible. Escríbelo con dos decimales, por ejemplo 1234,56 o 12,50.',
    cadreParCategorie: 'Según el marco familiar (por categoría)',
    cadreFamilialPart: (a, b) => `Marco familiar: ${a}/${b}`,
  },
  en: {
    joindre: 'Attach a receipt',
    justificatif: 'Receipt',
    ouvrir: 'Open',
    supprimer: 'Delete',
    annuler: 'Cancel',
    retentionTitre: (n) => (n === 1 ? '1 receipt to review' : `${n} receipts to review`),
    retentionSousTitre: 'One year of storage reached',
    retentionModalTitre: 'Receipt retention',
    retentionExplication:
      'Dualia keeps each receipt for one year from the day it was added. After that it tells you: deleting it stays your decision, and the other parent’s.',
    conserveJusquau: (date) => `Kept until ${date}`,
    echeanceAtteinte: 'Retention reached',
    confirmerSuppression: (nom) => `Permanently delete “${nom}”? This cannot be undone.`,
    typeNonSupporte: 'Format not accepted. PDF, Word, Excel, text, JPG, PNG.',
    tropVolumineux: 'File too large: 10 MB maximum.',
    heicNonSupporte:
      'This photo is in HEIC format, which most computers cannot open. On iPhone: Settings › Camera › Formats › "Most Compatible".',
    fichierIllisible: 'Unreadable file.',
    soldeEquilibre: 'Accounts settled',
    soldeDoit: (debiteur, crediteur) => `${debiteur} owes ${crediteur}`,
    chargeTotaleExplication:
      'You are taking this expense on entirely: the other parent will owe nothing.',
    cadreSansRegle: 'No rule for this category — split 50/50',
    montantIncoherent: 'The total read from the receipt is zero or negative. Fix the lines before saving.',
    ajustementLecture: 'Adjustment (reading discrepancy)',
    ecartLecture: (total, lignes) => `The receipt shows ${total}, the lines read add up to ${lignes}. The difference is added under “Other” so the recorded amount matches the receipt.`,
    remiseRepartie: 'Discount applied',
    montantIllisible: 'Amount unreadable. Write it with two decimals, for example 1234.56 or 12.50.',
    cadreParCategorie: 'Per your family framework (by category)',
    cadreFamilialPart: (a, b) => `Family framework: ${a}/${b}`,
  },
};

// Correspondance entre les catégories de dépense (11 valeurs, granulaires)
// et les catégories de règle du cadre familial (4 valeurs, issues de la
// convention). Seules santé/école/activités ont un équivalent direct : les
// autres catégories (quotidien, alimentaire...) restent des dépenses
// courantes sans règle de répartition automatique, cohérent avec ce qu'on
// a défini pour le module Finances.
const CATEGORIE_VERS_REGLE: Partial<Record<CategorieDepense, CategorieRegle>> = {
  sante: 'fraisMedicaux',
  ecole: 'fraisScolaires',
  activites: 'activitesExtra',
};

const LABELS_CATEGORIE_REGLE: Record<'fr' | 'pt' | 'es' | 'en', Record<CategorieRegle, string>> = {
  fr: { fraisMedicaux: 'frais médicaux', fraisScolaires: 'frais scolaires', activitesExtra: 'activités extrascolaires', autre: 'autre' },
  pt: { fraisMedicaux: 'despesas de saúde', fraisScolaires: 'despesas escolares', activitesExtra: 'atividades extracurriculares', autre: 'outro' },
  es: { fraisMedicaux: 'gastos médicos', fraisScolaires: 'gastos escolares', activitesExtra: 'actividades extraescolares', autre: 'otro' },
  en: { fraisMedicaux: 'medical costs', fraisScolaires: 'school costs', activitesExtra: 'extracurricular activities', autre: 'other' },
};

function compresserImageWeb(dataUrl: string): Promise<{ dataUrl: string; base64: string; mediaType: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > PHOTO_MAX_DIMENSION || height > PHOTO_MAX_DIMENSION) {
        if (width >= height) {
          height = Math.round((height * PHOTO_MAX_DIMENSION) / width);
          width = PHOTO_MAX_DIMENSION;
        } else {
          width = Math.round((width * PHOTO_MAX_DIMENSION) / height);
          height = PHOTO_MAX_DIMENSION;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('canvas_unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const compresse = canvas.toDataURL('image/jpeg', PHOTO_JPEG_QUALITY);
      const base64 = compresse.split(',')[1];
      resolve({ dataUrl: compresse, base64, mediaType: 'image/jpeg' });
    };
    img.onerror = () => reject(new Error('image_load_failed'));
    img.src = dataUrl;
  });
}

const fetchAvecRetry = async (url: string, options: RequestInit, tentatives = 2): Promise<Response> => {
  for (let i = 0; i < tentatives; i++) {
    try {
      const response = await fetch(url, options);
      if (response.ok || i === tentatives - 1) return response;
      if ([502, 503, 504].includes(response.status)) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      return response;
    } catch (e) {
      if (i === tentatives - 1) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error('scan_failed');
};

const CATEGORIES: { key: CategorieDepense; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'sante', icon: 'medkit-outline' },
  { key: 'ecole', icon: 'school-outline' },
  { key: 'activites', icon: 'football-outline' },
  { key: 'quotidien', icon: 'basket-outline' },
  { key: 'vacances', icon: 'airplane-outline' },
  { key: 'alimentaire', icon: 'nutrition-outline' },
  { key: 'beaute', icon: 'sparkles-outline' },
  { key: 'vetements', icon: 'shirt-outline' },
  { key: 'transport', icon: 'car-outline' },
  { key: 'maison', icon: 'home-outline' },
  { key: 'autre', icon: 'ellipsis-horizontal-outline' },
];

function localeDeLangue(langue: 'fr' | 'pt' | 'es' | 'en') {
  return langue === 'pt' ? 'pt-PT' : langue === 'es' ? 'es-ES' : langue === 'en' ? 'en-GB' : 'fr-FR';
}

// depuisJourLocal et non new Date() : new Date('2026-06-15') vaut minuit UTC,
// donc le 14 juin pour un parent en fuseau négatif. La même dépense ne doit
// pas porter deux dates selon l'endroit où l'on ouvre Dualia.
function formatDateCourt(jour: string, langue: 'fr' | 'pt' | 'es' | 'en') {
  if (!jour) return '';
  const d = depuisJourLocal(jour);
  if (Number.isNaN(d.getTime())) return jour;
  return d.toLocaleDateString(localeDeLangue(langue), { day: 'numeric', month: 'short' });
}

function formatDateLong(jour: string, langue: 'fr' | 'pt' | 'es' | 'en') {
  if (!jour) return '';
  const d = depuisJourLocal(jour);
  // Une valeur illisible est rendue telle quelle : « Invalid Date » dans une
  // liste de dépenses n'aide personne.
  if (Number.isNaN(d.getTime())) return jour;
  return d.toLocaleDateString(localeDeLangue(langue), { day: 'numeric', month: 'long', year: 'numeric' });
}

function FinancesScreenInner() {
  const depenses = useStore((s) => s.depenses);
  const parents = useStore((s) => s.parents);
  const parentActif = useStore((s) => s.parentActif);
  const enfants = useStore((s) => s.enfants);
  const ajouterDepense = useStore((s) => s.ajouterDepense);
  const reglerDepense = useStore((s) => s.reglerDepense);
  const televerserPieceJointe = useStore((s) => s.televerserPieceJointe);
  const supprimerJustificatif = useStore((s) => s.supprimerJustificatif);
  const langue = useStore((s) => s.langue);
  const devise = useStore((s) => s.devise);
  const cadreFamilial = useStore((s) => s.cadreFamilial);
  const router = useRouter();
  const t = TRADUCTIONS[langue].finances;
  const l = LIBELLES[langue] ?? LIBELLES.fr;

  const [modalVisible, setModalVisible] = useState(false);
  const [scanLoading, setScanLoading] = useState(false);

  const [formMontant, setFormMontant] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formCommercant, setFormCommercant] = useState('');
  const [formCategorie, setFormCategorie] = useState<CategorieDepense>('quotidien');
  const [formDate, setFormDate] = useState<Date | null>(new Date());
  // DUA-148 : enfant concerne par la depense (null = toute la famille).
  const [formEnfantId, setFormEnfantId] = useState<string | null>(null);
  const [formPhotoUri, setFormPhotoUri] = useState<string | undefined>(undefined);
  const [formPartage, setFormPartage] = useState<'50/50' | 'total' | 'regle'>('50/50');
  const [whyOpen, setWhyOpen] = useState(false);
  const [scanLignes, setScanLignes] = useState<{ libelle: string; montant: number; categorie: string }[]>([]);
  const [scanRecapVisible, setScanRecapVisible] = useState(false);
  const [scanCommercant, setScanCommercant] = useState('');
  const webCameraInputRef = useRef<any>(null);
  const webGalleryInputRef = useRef<any>(null);
  const [detailDepense, setDetailDepense] = useState<Depense | null>(null);
  const [scanDate, setScanDate] = useState<Date | null>(null);

  // Justificatif en attente d'envoi. Il est téléversé une seule fois, à
  // l'enregistrement : un ticket scanné puis abandonné ne doit rien laisser
  // derrière lui dans le bucket.
  const [formJustificatif, setFormJustificatif] = useState<PieceJointeEnAttente | null>(null);
  // Conditions du jugement. Le remboursement est le seul chiffre que Dualia
  // calcule lui-même ; l'accord préalable est une déclaration du parent.
  const [formRemboursement, setFormRemboursement] = useState('');
  const [formAccordObtenu, setFormAccordObtenu] = useState<boolean | null>(null);
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const [retentionVisible, setRetentionVisible] = useState(false);

  const messagePourErreur = (err: any): string | undefined => {
    switch (err?.message) {
      case 'fichier_heic':
        return l.heicNonSupporte;
      case 'type_non_supporte':
        return l.typeNonSupporte;
      case 'fichier_trop_volumineux':
        return l.tropVolumineux;
      case 'fichier_illisible':
        return l.fichierIllisible;
      default:
        return err?.message;
    }
  };

  // Ne retrouve une règle que si le cadre familial dans son ensemble a été
  // validé par l'utilisateur (statut 'valide'), et que la règle elle-même a
  // le statut 'validee' — jamais une règle encore 'a_verifier' ou 'rejetee'.
  const trouverRegleValidee = (categorie: CategorieDepense): ReglePartage | undefined => {
    if (!cadreFamilial || cadreFamilial.statut !== 'valide') return undefined;
    const categorieRegle = CATEGORIE_VERS_REGLE[categorie];
    if (!categorieRegle) return undefined;
    return cadreFamilial.regles.find(
      (r) => r.categorie === categorieRegle && r.validation.statut === 'validee'
    );
  };

  const regleActive = trouverRegleValidee(formCategorie);

  // Conditions attachées à la règle retenue. Elles ne sont jamais masquées :
  // valider ou appliquer une règle dont on ne voit pas les conditions, ce n'est
  // pas valider. Voir lib/conditionsCadre pour la règle de conduite complète.
  // Un parent français doit lire « 1 234,56 € », pas « 1234.56 € ».
  const formatMontant = (n: number) => formatMontantBrut(n, langue, devise);
  const lc = libellesConditions(langue);
  // Les conditions du jugement portent sur la CATÉGORIE de dépense, pas sur le
  // mode de partage choisi. Les rattacher au mode « cadre familial » les
  // faisait disparaître d'un seul appui sur « 50/50 » : le parent perdait
  // l'avertissement d'accord préalable et l'exigence de justificatif, qui sont
  // des obligations du jugement quelle que soit la répartition retenue. Le
  // remboursement se déduit lui aussi dans tous les modes — c'est ce qui reste
  // à la charge de la famille qui se partage, pas la facture brute.
  const conditionsActives = regleActive?.conditions;
  const lignesConditions = useMemo(
    () => listerConditions(conditionsActives, langue, formatMontant),
    [conditionsActives, langue, devise]
  );
  // Conditions portées par les catégories présentes dans un ticket scanné.
  // Le chemin scan appliquait la règle du cadre familial sans jamais montrer
  // ni appliquer ses conditions : la même dépense pouvait être enregistrée
  // différemment selon qu'on l'avait saisie à la main ou photographiée.
  const conditionsDuTicket = useMemo(() => {
    const categories = new Set(scanLignes.map((x) => x.categorie || 'autre'));
    const lignes: string[] = [];
    let accordRequis = false;
    let remboursementRequis = false;
    categories.forEach((cat) => {
      const c = trouverRegleValidee(cat as CategorieDepense)?.conditions;
      if (!c) return;
      if (c.accordPrealable === true) accordRequis = true;
      if (c.remboursementAssuranceDeduit === true) remboursementRequis = true;
      listerConditions(c, langue, formatMontant).forEach((ligne) => {
        if (!lignes.includes(ligne)) lignes.push(ligne);
      });
    });
    return { lignes, accordRequis, remboursementRequis };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanLignes, cadreFamilial, langue]);

  const montantSaisi = parserMontant(formMontant);
  const montantValide = !Number.isNaN(montantSaisi) && montantSaisi > 0 ? montantSaisi : 0;
  const remboursementSaisi = formRemboursement.trim() ? parserMontant(formRemboursement) : 0;
  // Aperçu seulement : aucun rognage silencieux ici non plus. Un remboursement
  // supérieur au montant est refusé à l'enregistrement, pas ramené au montant.
  const remboursementValide =
    conditionsActives?.remboursementAssuranceDeduit === true &&
    !Number.isNaN(remboursementSaisi) &&
    remboursementSaisi > 0 &&
    remboursementSaisi <= montantValide
      ? remboursementSaisi
      : 0;
  const baseDePartage = basePartageable(montantValide, remboursementValide);
  const plafondFranchi = depassePlafond(montantValide, conditionsActives);
  const accordAttendu = conditionsActives?.accordPrealable === true;
  const justificatifAttendu =
    conditionsActives?.justificatifObligatoire === true && !formJustificatif;

  // Justificatifs dont l'année de conservation est écoulée. Comparaison de
  // chaînes ISO (AAAA-MM-JJ) : ordonnées lexicalement, elles se comparent
  // sans fuseau horaire ni heure, donc sans décalage d'un jour.
  const justificatifsEchus = useMemo(() => {
    const aujourdHui = aujourdHuiLocal();
    return depenses.filter(
      (d) => d.justificatifUrl && d.justificatifExpireLe && d.justificatifExpireLe <= aujourdHui
    );
  }, [depenses]);

  // Solde "qui doit à qui" : uniquement sur les dépenses non réglées (une
  // fois marquée "réglée", une dépense ne doit plus peser sur le solde),
  // et net exact des parts de chaque dépense (pas un écart par rapport à
  // une moyenne globale) — pour représenter un mouvement d'argent précis,
  // pas une estimation.
  // Solde « qui doit à qui » : voir lib/comptes. Positif => B doit à A.
  // Seules les dépenses non réglées pèsent sur le solde.
  const soldes = useMemo(() => calculerSolde(depenses), [depenses]);

  // Qui doit à qui, lu uniquement sur le signe du solde.
  //
  // L'affichage précédent nommait les parents à partir de parentActif : le
  // parent A voyait « B doit à A », et le parent B, pour le MÊME solde, voyait
  // « A doit à B ». Les deux parents lisaient donc chacun que l'autre lui
  // devait de l'argent. Sur le seul écran de Dualia qui parle d'argent, c'était
  // la garantie d'un conflit fondé sur un bug d'affichage.
  const libelleSolde = useMemo(() => {
    if (Math.abs(soldes.solde) < 0.005) return l.soldeEquilibre;
    const debiteur = soldes.solde > 0 ? 'B' : 'A';
    const crediteur = soldes.solde > 0 ? 'A' : 'B';
    return l.soldeDoit(parents[debiteur]?.nom ?? debiteur, parents[crediteur]?.nom ?? crediteur);
  }, [soldes.solde, parents, l]);

  const resetForm = () => {
    setFormMontant('');
    setFormDescription('');
    setFormCommercant('');
    setFormCategorie('quotidien');
    setFormDate(new Date());
    setFormEnfantId(null);
    setFormPhotoUri(undefined);
    setFormPartage('50/50');
    setWhyOpen(false);
    setFormJustificatif(null);
    setFormRemboursement('');
    setFormAccordObtenu(null);
  };

  // Les réponses aux conditions appartiennent à la catégorie pour laquelle
  // elles ont été données. Sans cette remise à zéro, « J'ai son accord » coché
  // pour le sport restait coché après un basculement vers la santé : Dualia
  // enregistrait une déclaration que le parent n'avait pas faite.
  const oublierReponsesConditions = () => {
    setFormRemboursement('');
    setFormAccordObtenu(null);
  };

  // Quand la catégorie change, on propose automatiquement la règle du cadre
  // familial si elle existe et a été validée — mais l'utilisateur reste
  // libre de revenir sur 50/50 ou "j'avance tout" ensuite. Rien n'est imposé.
  const selectionnerCategorie = (cat: CategorieDepense) => {
    setFormCategorie(cat);
    const regle = trouverRegleValidee(cat);
    setFormPartage(regle ? 'regle' : '50/50');
    setWhyOpen(false);
    oublierReponsesConditions();
  };

  const ouvrirModal = () => {
    resetForm();
    setModalVisible(true);
  };

  const lancerScan = async (depuisCamera: boolean) => {
    // DUA-162 : la photo part chez Anthropic pour la lecture du ticket. On
    // demande l'accord avant ; sans lui, le parent saisit la dépense à la main.
    if (!(await demanderConsentementIA(langue))) return;
    if (Platform.OS === 'web') {
      if (depuisCamera) { webCameraInputRef.current?.click(); } else { webGalleryInputRef.current?.click(); }
      return;
    }
    if (!ImagePicker) {
      alertCompat(t.scanEchec, "Le scan photo est disponible uniquement sur l'application mobile.");
      return;
    }
    const permission = depuisCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      alertCompat(t.permissionRefusee, t.permissionRefuseeMsg);
      return;
    }

    const result = depuisCamera
      ? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.6 })
      : await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.6 });

    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    setFormPhotoUri(asset.uri);

    // La photo du ticket devient le justificatif de la dépense. Auparavant
    // elle servait à l'IA puis disparaissait : le parent croyait avoir gardé
    // sa preuve, et il ne restait qu'un montant.
    if (asset.base64 && asset.base64.length <= TAILLE_MAX_BASE64) {
      setFormJustificatif({
        base64: asset.base64,
        contentType: typeImageStocke(asset.mimeType),
        nom: (asset as any).fileName || `ticket-${Date.now()}.jpg`,
      });
    } else if (asset.base64) {
      // La lecture du ticket par l'IA reste possible ; seule la conservation
      // du fichier est abandonnée, et on le dit.
      alertCompat(t.erreur, l.tropVolumineux);
    }
    setScanLoading(true);

    try {
      // La photo d'origine (jusqu'a 48 mpx sur iPhone) depassait la taille
      // acceptee par le serveur : elle est reduite et, si le ticket est long,
      // decoupee en morceaux avant l'envoi (DUA-153). Si la preparation
      // echoue, on envoie la photo telle quelle comme avant.
      let corps: string;
      try {
        const tuiles = await preparerTicketMobile(asset.uri);
        corps = JSON.stringify({ images: tuiles.map((tu) => ({ data: tu.base64, mediaType: tu.mediaType })) });
      } catch (e) {
        console.error('[Dualia] Préparation du ticket impossible, photo entière envoyée :', e);
        corps = JSON.stringify({ image: asset.base64, mediaType: 'image/jpeg' });
      }
      const response = await fetchAvecRetry(URL_SCAN_TICKET, {
        method: 'POST',
        headers: await entetesBackend(),
        body: corps,
      });

      if (!response.ok) {
        // Un refus de la garde (compte sans espace familial, plafond du jour)
        // a une raison que le parent peut comprendre : on la lui donne au
        // lieu du « scan impossible » generique (DUA-088).
        const motif = await lireErreurBackend(response, langue);
        if (motif) {
          alertCompat(t.scanEchec, motif);
          return;
        }
        throw new Error('scan_failed');
      }

      const data = await response.json();

      if (data.montant) setFormMontant(String(data.montant));
      if (data.commercant) setFormCommercant(data.commercant);
      if (data.description) setFormDescription(data.description);
      if (data.date) setFormDate(depuisJourLocal(data.date));

    if (Array.isArray(data.lignes) && data.lignes.length > 1) {
      setScanLignes(reconcilierLignes(data.lignes, data.montant, l.ajustementLecture));
      setScanCommercant(data.commercant || '');
      setScanDate(data.date ? depuisJourLocal(data.date) : new Date());
      setModalVisible(false);      setScanRecapVisible(true);
    }

      if (!(Array.isArray(data.lignes) && data.lignes.length > 1)) {
        // Rien de lu : le dire, au lieu d'annoncer un pré-remplissage qui
        // n'a pas eu lieu (DUA-153).
        if (!data.montant && !data.commercant) alertCompat(t.scanEchec, t.scanRienLu);
        else alertCompat(t.scanReussi, t.scanReussiMsg);
      }
    } catch (e) {
      console.error('[Dualia] Échec du scan de ticket :', e);
      alertCompat(t.scanEchec, t.scanEchecMsg);
    } finally {
      setScanLoading(false);
    }
  };

  const traiterFichierWeb = (event: any, depuisCamera: boolean) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const nomFichier = file.name || `ticket-${Date.now()}.jpg`;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrlOriginal = reader.result as string;
      setScanLoading(true);
      try {
        // Compression systématique avant envoi : uniformise le format en
        // JPEG et réduit la taille, quelle que soit la résolution d'origine
        // de la photo (les photos Android peuvent être très volumineuses).
        const { dataUrl, base64, mediaType } = await compresserImageWeb(dataUrlOriginal);
        setFormPhotoUri(dataUrl);
        setFormJustificatif({ base64, contentType: mediaType, nom: nomFichier });

        // Le modèle ne lit pas la photo compressée : un ticket de 50 cm y
        // fait 5 px par caractère. On lui envoie le ticket seul, découpé en
        // morceaux lisibles depuis la photo d'origine (lib/tuilesTicket.ts,
        // DUA-142). La photo compressée reste le justificatif archivé.
        let tuiles: { base64: string; mediaType: string }[];
        try {
          tuiles = await decouperTicket(dataUrlOriginal);
        } catch (e) {
          console.error('[Dualia] Découpage du ticket impossible, photo entière envoyée :', e);
          tuiles = [{ base64, mediaType }];
        }

        const response = await fetchAvecRetry(URL_SCAN_TICKET, {
          method: 'POST',
          headers: await entetesBackend(),
          body: JSON.stringify({ images: tuiles.map((tu) => ({ data: tu.base64, mediaType: tu.mediaType })) }),
        });
        if (!response.ok) {
          const motif = await lireErreurBackend(response, langue);
          if (motif) {
            alertCompat(t.scanEchec, motif);
            return;
          }
          throw new Error('scan_failed');
        }
        const data = await response.json();
        if (data.montant) setFormMontant(String(data.montant));
        if (data.commercant) setFormCommercant(data.commercant);
        if (data.description) setFormDescription(data.description);
        if (data.date) setFormDate(depuisJourLocal(data.date));
        if (Array.isArray(data.lignes) && data.lignes.length > 1) {
          setScanLignes(reconcilierLignes(data.lignes, data.montant, l.ajustementLecture));
          setScanCommercant(data.commercant || '');
          setScanDate(data.date ? depuisJourLocal(data.date) : new Date());
          setModalVisible(false);          setScanRecapVisible(true);
        }
        if (!(Array.isArray(data.lignes) && data.lignes.length > 1)) {
          if (!data.montant && !data.commercant) alertCompat(t.scanEchec, t.scanRienLu);
          else alertCompat(t.scanReussi, t.scanReussiMsg);
        }
      } catch (e) {
        alertCompat(t.scanEchec, t.scanEchecMsg);
      } finally {
        setScanLoading(false);
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const lireFichierEnBase64 = async (uri: string): Promise<string> => {
    if (Platform.OS === 'web') {
      const reponse = await fetch(uri);
      const blob = await reponse.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }
    return await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  };

  // Troisième chemin, distinct des deux boutons de scan : ici on ne lit rien,
  // on rattache une facture telle quelle (PDF d'un orthodontiste, relevé de
  // la cantine...). Le scan devine un montant ; le justificatif prouve.
  const choisirJustificatif = async () => {
    try {
      const pick = await choisirFichierDocument();
      if (!pick) return;
      const contentType = normaliserType(pick.mimeType, pick.name);
      const base64 = pick.uri.startsWith('data:')
        ? pick.uri.split(',')[1]
        : await lireFichierEnBase64(pick.uri);
      setFormJustificatif({ base64, contentType, nom: pick.name });
    } catch (err: any) {
      console.error('[Dualia] Échec sélection du justificatif :', err);
      alertCompat(t.erreur, messagePourErreur(err));
    }
  };

  const ouvrirJustificatif = async (dep: Depense) => {
    if (!dep.justificatifUrl) return;
    try {
      await ouvrirFichierStocke(dep.justificatifUrl);
    } catch (err: any) {
      console.error('[Dualia] Échec ouverture du justificatif :', err);
      alertCompat(t.erreur, err?.message);
    }
  };

  const demanderSuppressionJustificatif = (dep: Depense) => {
    const chemin = dep.justificatifUrl;
    if (!chemin) return;
    const message = l.confirmerSuppression(dep.justificatifNom || dep.description);
    const confirmer = () => {
      // On passe le chemin, pas l'identifiant : detailDepense est un
      // instantané, et une dépense tout juste créée voit son id local
      // remplacé par celui de Supabase dès la fin de la synchronisation.
      supprimerJustificatif(chemin);
      setDetailDepense((actuel) =>
        actuel && actuel.justificatifUrl === chemin
          ? {
              ...actuel,
              justificatifUrl: undefined,
              justificatifNom: undefined,
              justificatifType: undefined,
              justificatifExpireLe: undefined,
            }
          : actuel
      );
    };
    if (Platform.OS === 'web') {
      if (window.confirm(message)) confirmer();
      return;
    }
    Alert.alert(l.supprimer, message, [
      { text: l.annuler, style: 'cancel' },
      { text: l.supprimer, style: 'destructive', onPress: confirmer },
    ]);
  };

  const soumettre = async () => {
    if (envoiEnCours) return;

    // parserMontant, et non parseFloat : « 1 234,56 » collé depuis une facture
    // valait 1,00 € avec l'ancienne lecture. Arrondi au centime au passage.
    const montant = parserMontant(formMontant);
    if (Number.isNaN(montant)) {
      // « 1,234 » vaut 1,234 € ou 1 234 € selon le pays : parserMontant refuse
      // de choisir, et on dit au parent comment lever l'ambiguïté plutôt que
      // d'enregistrer un montant mille fois trop grand ou trop petit.
      alertCompat(t.erreur, l.montantIllisible);
      return;
    }
    if (!montant || montant <= 0) {
      alertCompat(t.erreur, t.erreurMontant);
      return;
    }
    if (!formDate) {
      alertCompat(t.erreur, t.erreurDate);
      return;
    }

    // Base de partage : le montant, moins le remboursement quand la règle du
    // jugement le prévoit. partA + partB valent la BASE, pas le montant payé —
    // le détail de la dépense montre les trois chiffres.
    const conditions = regleActive?.conditions;
    const remboursementDemande = conditions?.remboursementAssuranceDeduit === true;

    let remboursement = 0;
    if (remboursementDemande && formRemboursement.trim()) {
      const rembSaisi = parserMontant(formRemboursement);
      if (Number.isNaN(rembSaisi)) {
        // Message propre au champ : dire « montant illisible » quand c'est le
        // remboursement qui pose problème envoie le parent corriger la
        // mauvaise ligne.
        alertCompat(t.erreur, lc.remboursementIllisible);
        return;
      }
      if (rembSaisi < 0) {
        alertCompat(t.erreur, lc.remboursementIllisible);
        return;
      }
      if (rembSaisi > montant) {
        // Refusé, jamais rogné : ramener 6 000 € à 600 € en silence ferait
        // tomber la dette de l'autre parent à zéro sur une facture de 600 €,
        // avec un écran qui affiche encore 6 000.
        alertCompat(t.erreur, lc.remboursementSuperieur);
        return;
      }
      remboursement = rembSaisi;
    }

    // L'accord préalable est une obligation du jugement : on demande la
    // réponse plutôt que d'en inventer une. L'ancienne version écrivait
    // « pas d'accord » pour un parent qui n'avait rien répondu — une
    // déclaration défavorable qu'il n'avait jamais faite, montrée à son
    // ex-conjoint.
    if (conditions?.accordPrealable === true && formAccordObtenu === null) {
      alertCompat(t.erreur, lc.accordSansReponse);
      return;
    }

    const base = basePartageable(montant, remboursement);

    let partA: number;
    let partB: number;
    if (formPartage === 'regle' && regleActive) {
      ({ partA, partB } = repartir(base, regleActive.partA));
    } else if (formPartage === 'total') {
      // Charge totale : celui qui paie assume l'intégralité, l'autre ne doit
      // rien. Les deux parts totalisent donc bien le montant.
      partA = parentActif === 'A' ? base : 0;
      partB = parentActif === 'B' ? base : 0;
    } else {
      // 50/50, et retombée du mode « cadre familial » quand aucune règle
      // validée ne couvre la catégorie — même règle que le récapitulatif de
      // ticket. Un else muet aurait fait basculer ce cas en charge totale.
      ({ partA, partB } = repartir(base, 50));
    }

    setEnvoiEnCours(true);
    try {
      const piece = formJustificatif ? await televerserPieceJointe(formJustificatif) : null;
      const enfantChoisi = formEnfantId ? enfants.find((e) => e.id === formEnfantId) : undefined;

      const nouvelle: Depense = {
        id: `dep-${Date.now()}`,
        categorie: formCategorie,
        montant,
        description: formDescription || t.depenseSansTitre,
        auteurId: parentActif,
        date: jourLocal(formDate),
        rembourse: false,
        partA,
        partB,
        photoUri: formPhotoUri,
        commercant: formCommercant || undefined,
        enfant: enfantChoisi?.prenom,
        enfantId: enfantChoisi?.id,
        justificatifUrl: piece?.chemin,
        justificatifNom: piece?.nom,
        justificatifType: piece?.type,
        justificatifExpireLe: piece ? dateExpirationJustificatif() : undefined,
        remboursementRecu: remboursement > 0 ? remboursement : undefined,
        accordPrealableConfirme:
          conditions?.accordPrealable === true ? formAccordObtenu === true : undefined,
      };

      await ajouterDepense(nouvelle);
      setModalVisible(false);
    } catch (err: any) {
      console.error('[Dualia] Échec enregistrement de la dépense :', err);
      alertCompat(t.erreur, messagePourErreur(err));
    } finally {
      setEnvoiEnCours(false);
    }
  };

  const soumettreLignesCategorisees = async () => {
    if (envoiEnCours) return;
    const groupes = grouperLignes(scanLignes);
    const entrees = Object.entries(groupes);
    if (entrees.length === 0) {
      alertCompat(t.erreur, l.montantIncoherent);
      return;
    }

    // Même exigence que la saisie manuelle : on demande la réponse plutôt que
    // d'en inventer une.
    if (conditionsDuTicket.accordRequis && formAccordObtenu === null) {
      alertCompat(t.erreur, lc.accordSansReponse);
      return;
    }

    const dateFinale = scanDate || new Date();
    const commercantFinal = scanCommercant || undefined;
    const enfantChoisiScan = formEnfantId ? enfants.find((e) => e.id === formEnfantId) : undefined;

    setEnvoiEnCours(true);
    try {
      // Un seul envoi du ticket, partagé par toutes les dépenses issues de ce
      // récapitulatif : trois copies du même fichier seraient trois fois le
      // même document à supprimer un an plus tard.
      const piece = formJustificatif ? await televerserPieceJointe(formJustificatif) : null;
      const expireLe = piece ? dateExpirationJustificatif() : undefined;

      // En sequence et attendues : un echec d'insertion doit etre vu ici, pas
      // seulement dans la console (DUA-085).
      for (const [index, [cat, montantCat]] of entrees.entries()) {
        // Si le mode "selon votre cadre familial" est actif globalement et
        // qu'une règle validée existe pour CETTE catégorie précise, on
        // l'applique ; sinon on retombe sur 50/50 pour ce groupe-là plutôt
        // que d'inventer une répartition. Le récapitulatif affiche cette
        // retombée explicitement, pour qu'elle ne soit pas une surprise.
        const regleGroupe = formPartage === 'regle' ? trouverRegleValidee(cat as CategorieDepense) : undefined;
        let partA: number;
        let partB: number;
        if (regleGroupe) {
          ({ partA, partB } = repartir(montantCat, regleGroupe.partA));
        } else if (formPartage === 'total') {
          partA = parentActif === 'A' ? montantCat : 0;
          partB = parentActif === 'B' ? montantCat : 0;
        } else {
          ({ partA, partB } = repartir(montantCat, 50));
        }
        const nouvelle: Depense = {
          id: `dep-${Date.now()}-${index}`,
          categorie: cat as CategorieDepense,
          montant: montantCat,
          description: commercantFinal ? (commercantFinal + ' - ' + (t.categories[cat as keyof typeof t.categories] ?? cat)) : t.depenseSansTitre,
          auteurId: parentActif,
          date: jourLocal(dateFinale),
          rembourse: false,
          partA,
          partB,
          commercant: commercantFinal,
          enfant: enfantChoisiScan?.prenom,
          enfantId: enfantChoisiScan?.id,
          lignesDetail: lignesDetailPourGroupe(scanLignes, cat, montantCat, l.remiseRepartie),
          justificatifUrl: piece?.chemin,
          justificatifNom: piece?.nom,
          justificatifType: piece?.type,
          justificatifExpireLe: expireLe,
          // Le remboursement n'est pas demandé ici : au moment où l'on
          // photographie un ticket, on ne le connaît pas encore. La dépense est
          // donc enregistrée sur son montant brut, et le récapitulatif le dit.
          accordPrealableConfirme:
            trouverRegleValidee(cat as CategorieDepense)?.conditions?.accordPrealable === true
              ? formAccordObtenu === true
              : undefined,
        };
        await ajouterDepense(nouvelle);
      }

      setScanRecapVisible(false);
      setModalVisible(false);
      setScanLignes([]);
      setFormJustificatif(null);
      oublierReponsesConditions();
    } catch (err: any) {
      console.error('[Dualia] Échec enregistrement du récapitulatif :', err);
      alertCompat(t.erreur, messagePourErreur(err));
    } finally {
      setEnvoiEnCours(false);
    }
  };

  const parentNom = (id: ParentRole) => parents[id]?.nom ?? id;

  const renderPieceJointeForm = () =>
    formJustificatif ? (
      <View style={styles.pieceJointe}>
        <Ionicons
          name={estUneImage(formJustificatif.contentType) ? 'image-outline' : 'document-attach-outline'}
          size={17}
          color={COLORS.vert}
        />
        <Text style={styles.pieceJointeNom} numberOfLines={1}>{formJustificatif.nom}</Text>
        <Pressable onPress={() => setFormJustificatif(null)} hitSlop={10}>
          <Ionicons name="close-circle" size={18} color={COLORS.ardoise} />
        </Pressable>
      </View>
    ) : (
      <Pressable style={styles.joindreBtn} onPress={choisirJustificatif} disabled={scanLoading}>
        <Ionicons name="attach-outline" size={18} color={COLORS.vert} />
        <Text style={styles.joindreBtnTexte}>{l.joindre}</Text>
      </Pressable>
    );

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        {/* Action principale en haut à droite, comme Documents et Journal.
            Aucun bouton flottant : la bulle de retour BETA se positionne par
            rapport à la fenêtre, un bouton d'écran par rapport à sa zone de
            contenu — les superposer en bas à droite est inévitable. */}
        <View style={styles.header}>
          <Text style={styles.title}>{t.titre}</Text>
          <Pressable style={styles.ajouterBtn} onPress={ouvrirModal}>
            <Ionicons name="add" size={17} color={COLORS.blanc} />
            <Text style={styles.ajouterBtnTexte} numberOfLines={1}>{t.ajouterDepense}</Text>
          </Pressable>
        </View>

        <View style={styles.soldeCard}>
          <Text style={styles.soldeLabel}>{t.totalDepenses}</Text>
          <Text style={styles.soldeMontant}>{formatMontant(soldes.totalDepenses)}</Text>
          <View style={styles.soldeSeparateur} />
          <Text style={styles.soldeLabel}>{libelleSolde}</Text>
          {Math.abs(soldes.solde) >= 0.005 ? (
            <Text style={styles.soldeMontantSecondaire}>{formatMontant(Math.abs(soldes.solde))}</Text>
          ) : null}
        </View>

        {/* Rappel de conservation. N'apparaît que s'il y a quelque chose à
            décider : une carte permanente serait un bandeau de plus. */}
        {justificatifsEchus.length > 0 && (
          <Pressable style={styles.retentionCard} onPress={() => setRetentionVisible(true)}>
            <Ionicons name="time-outline" size={20} color={COLORS.or} />
            <View style={{ flex: 1 }}>
              <Text style={styles.retentionTitre}>{l.retentionTitre(justificatifsEchus.length)}</Text>
              <Text style={styles.retentionSousTitre}>{l.retentionSousTitre}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.ardoise} />
          </Pressable>
        )}

        {/* Le cadre familial n'est pas une dépense : il passe avant le titre
            de section, sinon il apparaît listé sous « Dépenses récentes ». */}
        {cadreFamilial && (
          <Pressable style={styles.cadreCard} onPress={() => router.push('/validation-cadre' as any)}>
            <View style={styles.cadreCardGauche}>
              <Ionicons
                name={cadreFamilial.statut === 'valide' ? 'shield-checkmark' : 'alert-circle-outline'}
                size={20}
                color={cadreFamilial.statut === 'valide' ? COLORS.vert : COLORS.or}
              />
              <View>
                <Text style={styles.cadreCardTitre}>{t.cadreCardTitre}</Text>
                <Text style={styles.cadreCardSousTitre}>
                  {cadreFamilial.statut === 'valide'
                    ? t.cadreValide
                    : t.cadreVerifiees(cadreFamilial.regles.filter((r) => r.validation.statut !== 'a_verifier').length, cadreFamilial.regles.length)}
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.ardoise} />
          </Pressable>
        )}

        {/* La pension et sa revalorisation.
            L'écran existait, complet, mais il était déclaré avec href: null
            dans (tabs)/_layout.tsx et AUCUN écran ne pointait vers lui : il
            n'était atteignable que par son adresse. Le calcul de
            revalorisation — celui qui lit l'indice du jugement et refuse de
            calculer quand les bases INSEE diffèrent — n'a donc jamais été vu
            par personne.
            Sa place est ici : c'est l'écran de l'argent, et la pension est le
            plus gros montant de la vie d'un parent séparé. Plutôt qu'un
            onglet de plus, une carte sous celle du cadre familial, affichée
            seulement quand il y a une pension à montrer. */}
        {cadreFamilial?.statut === 'valide' && cadreFamilial.pension?.montant ? (
          <Pressable style={styles.cadreCard} onPress={() => router.push('/caf' as any)}>
            <View style={styles.cadreCardGauche}>
              <Ionicons name="trending-up-outline" size={20} color={COLORS.terracotta} />
              <View>
                <Text style={styles.cadreCardTitre}>{devise === 'EUR' ? LIBELLES_PENSION[langue].titre : LIBELLES_PENSION[langue].titreSimple}</Text>
                <Text style={styles.cadreCardSousTitre}>
                  {/* La revalorisation INSEE n'existe qu'en euros. */}
                  {devise === 'EUR'
                    ? LIBELLES_PENSION[langue].sousTitre(formatMontant(cadreFamilial.pension.montant))
                    : formatMontant(cadreFamilial.pension.montant)}
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.ardoise} />
          </Pressable>
        ) : null}

        <Text style={styles.sectionTitre}>{t.depensesRecentes}</Text>

        {depenses.length === 0 && (
          <Text style={styles.videTexte}>{t.aucuneDepense}</Text>
        )}

        {depenses.map((dep) => {
          const cat = CATEGORIES.find((c) => c.key === dep.categorie);
          return (
            <Pressable key={dep.id} onPress={() => setDetailDepense(dep)} style={styles.depenseCard}>
              <View style={styles.depenseIcone}>
                <Ionicons name={cat?.icon ?? 'wallet-outline'} size={20} color={COLORS.vert} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.depenseTitre}>{dep.description}</Text>
                <Text style={styles.depenseSousTitre}>
                  {parentNom(dep.auteurId)} · {formatDateCourt(dep.date, langue)}
                  {dep.commercant ? ` · ${dep.commercant}` : ''}
                  {dep.enfant ? ` · ${dep.enfant}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.depenseMontant}>{formatMontant(dep.montant)}</Text>
                {dep.rembourse ? (
                  <Text style={styles.badgeRegle}>{t.regle}</Text>
                ) : (
                  <Pressable onPress={(e: any) => { e.stopPropagation?.(); reglerDepense(dep.id); }}>
                    <Text style={styles.badgeEnAttente}>{t.marquerRegle}</Text>
                  </Pressable>
                )}
                {dep.justificatifUrl ? (
                  <Ionicons name="attach-outline" size={14} color={COLORS.ardoise} style={{ marginTop: 4 }} />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={() => setModalVisible(false)}>
        <FondModale style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitre}>{t.nouvelleDepense}</Text>
                <Pressable onPress={() => setModalVisible(false)}>
                  <Ionicons name="close" size={24} color={COLORS.vertProfond} />
                </Pressable>
              </View>

              {/* Deux rangées volontairement distinctes : en haut, lire le
                  ticket pour pré-remplir le formulaire ; en dessous, joindre
                  une pièce sans rien lire. Mélanger les trois boutons ferait
                  croire que la facture PDF va aussi être analysée. */}
              <View style={styles.scanRow}>
                <Pressable style={styles.scanBtn} onPress={() => lancerScan(true)} disabled={scanLoading}>
                  <Ionicons name="camera-outline" size={18} color={COLORS.vert} />
                  <Text style={styles.scanBtnTexte}>{t.scannerTicket}</Text>
                </Pressable>
                <Pressable style={styles.scanBtn} onPress={() => lancerScan(false)} disabled={scanLoading}>
                  <Ionicons name="image-outline" size={18} color={COLORS.vert} />
                  <Text style={styles.scanBtnTexte}>{t.choisirPhoto}</Text>
                </Pressable>
              </View>
              {/* Le ticket part vers une IA : le dire avant (DUA-099). */}
              <InformationIA contexte="ticket" />

              {renderPieceJointeForm()}

              {Platform.OS === 'web' ? React.createElement('input', {
                ref: webCameraInputRef, type: 'file', accept: 'image/*', capture: 'environment',
                style: { display: 'none' }, onChange: (e: any) => traiterFichierWeb(e, true),
              }) : null}
              {Platform.OS === 'web' ? React.createElement('input', {
                ref: webGalleryInputRef, type: 'file', accept: 'image/*',
                style: { display: 'none' }, onChange: (e: any) => traiterFichierWeb(e, false),
              }) : null}

              {scanLoading && (
                <View style={styles.scanLoading}>
                  <ActivityIndicator color={COLORS.vert} />
                  <Text style={styles.scanLoadingTexte}>{t.scanEnCours}</Text>
                </View>
              )}

              <Text style={styles.label}>{t.montant}</Text>
              <ChampTexte
                style={styles.input}
                value={formMontant}
                onChangeText={setFormMontant}
                placeholder="0.00"
                keyboardType="decimal-pad"
                placeholderTextColor={COLORS.ardoise}
              />

              <Text style={styles.label}>{t.description}</Text>
              <ChampTexte
                style={styles.input}
                value={formDescription}
                onChangeText={setFormDescription}
                placeholder={t.descriptionPlaceholder}
                placeholderTextColor={COLORS.ardoise}
              />

              <Text style={styles.label}>{t.commercant}</Text>
              <ChampTexte
                style={styles.input}
                value={formCommercant}
                onChangeText={setFormCommercant}
                placeholder={t.commercantPlaceholder}
                placeholderTextColor={COLORS.ardoise}
              />

              <DatePickerField label={t.date} value={formDate} onChange={setFormDate} />

              {/* DUA-148 : pour quel enfant ? (retour testeur). Masque tant
                  qu'aucun enfant n'est declare : rien a choisir. */}
              {enfants.length > 0 ? (
                <>
                  <Text style={styles.label}>{t.enfantConcerne}</Text>
                  <View style={styles.categorieRow}>
                    <Pressable
                      style={[styles.categorieChip, formEnfantId === null && styles.categorieChipActive]}
                      onPress={() => setFormEnfantId(null)}
                    >
                      <Ionicons name="people-outline" size={16} color={formEnfantId === null ? COLORS.blanc : COLORS.vertProfond} />
                      <Text style={[styles.categorieChipTexte, formEnfantId === null && styles.categorieChipTexteActive]}>
                        {t.tousLesEnfants}
                      </Text>
                    </Pressable>
                    {enfants.map((e) => (
                      <Pressable
                        key={e.id}
                        style={[styles.categorieChip, formEnfantId === e.id && styles.categorieChipActive]}
                        onPress={() => setFormEnfantId(e.id)}
                      >
                        <Text style={[styles.categorieChipTexte, formEnfantId === e.id && styles.categorieChipTexteActive]}>
                          {e.prenom}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}

              <Text style={styles.label}>{t.categorie}</Text>
              <View style={styles.categorieRow}>
                {CATEGORIES.map((c) => (
                  <Pressable
                    key={c.key}
                    style={[styles.categorieChip, formCategorie === c.key && styles.categorieChipActive]}
                    onPress={() => selectionnerCategorie(c.key)}
                  >
                    <Ionicons
                      name={c.icon}
                      size={16}
                      color={formCategorie === c.key ? COLORS.blanc : COLORS.vertProfond}
                    />
                    <Text style={[styles.categorieChipTexte, formCategorie === c.key && styles.categorieChipTexteActive]}>
                      {t.categories[c.key]}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.label}>{t.repartition}</Text>
              <View style={styles.categorieRow}>
                {regleActive ? (
                  <Pressable
                    style={[styles.categorieChip, formPartage === 'regle' && styles.categorieChipActive]}
                    onPress={() => setFormPartage('regle')}
                  >
                    <Text style={[styles.categorieChipTexte, formPartage === 'regle' && styles.categorieChipTexteActive]}>
                      Selon votre cadre familial ({regleActive.partA}/{regleActive.partB})
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  style={[styles.categorieChip, formPartage === '50/50' && styles.categorieChipActive]}
                  onPress={() => setFormPartage('50/50')}
                >
                  <Text style={[styles.categorieChipTexte, formPartage === '50/50' && styles.categorieChipTexteActive]}>
                    {t.partage5050}
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.categorieChip, formPartage === 'total' && styles.categorieChipActive]}
                  onPress={() => setFormPartage('total')}
                >
                  <Text style={[styles.categorieChipTexte, formPartage === 'total' && styles.categorieChipTexteActive]}>
                    {t.jePaieTout}
                  </Text>
                </Pressable>
              </View>

              {/* Dit noir sur blanc ce que fait ce choix : aucune créance ne
                  sera créée. Le libellé seul ne suffit pas à lever le doute
                  entre « j'avance » et « je prends à ma charge ». */}
              {formPartage === 'total' ? (
                <Text style={styles.partageNote}>{l.chargeTotaleExplication}</Text>
              ) : null}

              {/* Conditions du jugement. Elles sont affichées dès que la règle
                  est retenue, avant tout calcul : le parent doit les lire au
                  moment où il choisit, pas les découvrir après coup. */}
              {aDesConditions(conditionsActives) ? (
                <View style={styles.conditionsBox}>
                  <Text style={styles.conditionsTitre}>{lc.titre}</Text>
                  {lignesConditions.map((ligne, i) => (
                    <View key={i} style={styles.conditionLigne}>
                      <Ionicons name="ellipse" size={5} color={COLORS.or} style={{ marginTop: 6 }} />
                      <Text style={styles.conditionTexte}>{ligne}</Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {/* Remboursement : la seule condition que Dualia calcule. La
                  répartition porte sur ce qui reste à la charge de la famille,
                  et la base est affichée pour que le chiffre soit vérifiable. */}
              {conditionsActives?.remboursementAssuranceDeduit === true ? (
                <>
                  <Text style={styles.label}>{lc.remboursementLabel}</Text>
                  <ChampTexte
                    style={styles.input}
                    value={formRemboursement}
                    onChangeText={setFormRemboursement}
                    placeholder={langue === 'en' ? '0.00' : '0,00'}
                    placeholderTextColor={COLORS.ardoise}
                    keyboardType="decimal-pad"
                  />
                  <Text style={styles.partageNote}>{lc.remboursementAide}</Text>
                  {montantValide > 0 ? (
                    <Text style={styles.basePartage}>{lc.basePartagee(formatMontant(baseDePartage))}</Text>
                  ) : null}
                </>
              ) : null}

              {/* Plafond : Dualia ne tranche pas. Il ne sait pas si « 400 € »
                  vaut par dépense, par an ou par enfant — l'appliquer d'office
                  donnerait à une supposition l'autorité d'un chiffre affiché. */}
              {plafondFranchi && conditionsActives?.plafondMontant ? (
                <View style={styles.avertissementBox}>
                  <Ionicons name="alert-circle-outline" size={17} color={COLORS.or} />
                  <Text style={styles.avertissementTexte}>
                    {lc.plafondDepasse(formatMontant(conditionsActives.plafondMontant))}
                  </Text>
                </View>
              ) : null}

              {/* Accord préalable : une déclaration du parent, enregistrée
                  telle quelle. « Pas encore » n'empêche rien — mais l'autre
                  parent le verra, ce qui vaut mieux qu'un blocage. */}
              {accordAttendu ? (
                <View style={styles.accordBox}>
                  <Text style={styles.accordQuestion}>{lc.accordQuestion}</Text>
                  <View style={styles.categorieRow}>
                    <Pressable
                      style={[styles.categorieChip, formAccordObtenu === true && styles.categorieChipActive]}
                      onPress={() => setFormAccordObtenu(true)}
                    >
                      <Text style={[styles.categorieChipTexte, formAccordObtenu === true && styles.categorieChipTexteActive]}>
                        {lc.accordOui}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.categorieChip, formAccordObtenu === false && styles.categorieChipActive]}
                      onPress={() => setFormAccordObtenu(false)}
                    >
                      <Text style={[styles.categorieChipTexte, formAccordObtenu === false && styles.categorieChipTexteActive]}>
                        {lc.accordNon}
                      </Text>
                    </Pressable>
                  </View>
                  {formAccordObtenu === false ? (
                    <Text style={styles.partageNote}>{lc.accordNonNote}</Text>
                  ) : null}
                </View>
              ) : null}

              {justificatifAttendu ? (
                <View style={styles.avertissementBox}>
                  <Ionicons name="document-attach-outline" size={17} color={COLORS.or} />
                  <Text style={styles.avertissementTexte}>{lc.justificatifManquant}</Text>
                </View>
              ) : null}

              {formPartage === 'regle' && regleActive ? (
                <>
                  <Pressable style={styles.whyToggle} onPress={() => setWhyOpen(!whyOpen)}>
                    <Text style={styles.whyToggleTexte}>{t.pourquoiRepartition}</Text>
                    <Ionicons name={whyOpen ? 'chevron-up' : 'chevron-down'} size={14} color={COLORS.vert} />
                  </Pressable>
                  {whyOpen && (
                    <View style={styles.whyBox}>
                      <Text style={styles.whyBoxLigne}>
                        {t.whyCategorie} : {LABELS_CATEGORIE_REGLE[langue][regleActive.categorie]}
                      </Text>
                      {regleActive.clauseSource?.reference && (
                        <Text style={styles.whyBoxLigne}>{t.whySource} : {regleActive.clauseSource.reference}</Text>
                      )}
                      {regleActive.clauseSource?.extrait && (
                        <Text style={styles.whyBoxExtrait}>« {regleActive.clauseSource.extrait} »</Text>
                      )}
                      <Text style={styles.whyBoxNote}>
                        {t.repartitionNote}
                      </Text>
                    </View>
                  )}
                </>
              ) : null}

              <Pressable
                style={[styles.submitBtn, envoiEnCours && styles.submitBtnDisabled]}
                onPress={soumettre}
                disabled={envoiEnCours}
              >
                {envoiEnCours ? (
                  <ActivityIndicator color={COLORS.blanc} />
                ) : (
                  <Text style={styles.submitBtnTexte}>{t.enregistrer}</Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </FondModale>
      </Modal>

      <Modal visible={scanRecapVisible} animationType="slide" transparent onRequestClose={() => setScanRecapVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitre}>{t.recapTitre}</Text>
                <Pressable onPress={() => setScanRecapVisible(false)}>
                  <Ionicons name="close" size={24} color={COLORS.vertProfond} />
                </Pressable>
              </View>

              {scanCommercant ? (
                <Text style={styles.recapCommercant}>{scanCommercant}</Text>
              ) : null}

              {(() => {
                // Mêmes regroupements que ceux qui seront enregistrés : le
                // récapitulatif est une promesse, il doit afficher exactement
                // ce que soumettreLignesCategorisees va écrire.
                const groupes = grouperLignes(scanLignes);
                const total = centimes(Object.values(groupes).reduce((a, b) => a + b, 0));
                return (
                  <>
                    {Object.entries(groupes).map(([cat, montantCat]) => {
                      const catDef = CATEGORIES.find((c) => c.key === cat);
                      // La règle n'est annoncée que si elle sera réellement
                      // appliquée. Avant, la ligne « Cadre familial : 60/40 »
                      // s'affichait même en mode 50/50 ou charge totale : le
                      // parent validait une répartition, et une autre était
                      // enregistrée.
                      const regleGroupe =
                        formPartage === 'regle' ? trouverRegleValidee(cat as CategorieDepense) : undefined;
                      const sansRegle = formPartage === 'regle' && !regleGroupe;
                      return (
                        <View key={cat} style={styles.recapLigne}>
                          <View style={styles.recapLigneGauche}>
                            <Ionicons name={catDef?.icon ?? 'ellipsis-horizontal-outline'} size={18} color={COLORS.vert} />
                            <View>
                              <Text style={styles.recapLigneTexte}>{t.categories[cat as keyof typeof t.categories] ?? cat}</Text>
                              {regleGroupe ? (
                                <Text style={styles.recapLigneRegle}>
                                  {l.cadreFamilialPart(regleGroupe.partA, 100 - regleGroupe.partA)}
                                </Text>
                              ) : null}
                              {sansRegle ? (
                                <Text style={styles.recapLigneRegle}>{l.cadreSansRegle}</Text>
                              ) : null}
                            </View>
                          </View>
                          <Text style={styles.recapLigneMontant}>{formatMontant(montantCat)}</Text>
                        </View>
                      );
                    })}
                    <View style={styles.recapTotalRow}>
                      <Text style={styles.recapTotalLabel}>{t.recapTotal}</Text>
                      <Text style={styles.recapTotalMontant}>{formatMontant(total)}</Text>
                    </View>
                    {/* DUA-083 : quand la lecture n'a pas retrouve toutes les
                        lignes, l'ecart est ajoute en « Autre » (reconcilierLignes)
                        et on le dit, au lieu de laisser croire que les lignes
                        font le total. */}
                    {(() => {
                      const ajustement = scanLignes.find((lg) => lg.libelle === l.ajustementLecture);
                      if (!ajustement) return null;
                      const sommeLignes = centimes(total - ajustement.montant);
                      return (
                        <Text style={styles.recapEcart}>
                          {l.ecartLecture(formatMontant(total), formatMontant(sommeLignes))}
                        </Text>
                      );
                    })()}
                  </>
                );
              })()}

              {formJustificatif ? (
                <View style={[styles.pieceJointe, { marginTop: SPACING.md }]}>
                  <Ionicons
                    name={estUneImage(formJustificatif.contentType) ? 'image-outline' : 'document-attach-outline'}
                    size={17}
                    color={COLORS.vert}
                  />
                  <Text style={styles.pieceJointeNom} numberOfLines={1}>{formJustificatif.nom}</Text>
                </View>
              ) : null}

              <Text style={styles.label}>{t.repartition}</Text>
              <View style={styles.categorieRow}>
                <Pressable
                  style={[styles.categorieChip, formPartage === 'regle' && styles.categorieChipActive]}
                  onPress={() => setFormPartage('regle')}
                >
                  <Text style={[styles.categorieChipTexte, formPartage === 'regle' && styles.categorieChipTexteActive]}>
                    {l.cadreParCategorie}
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.categorieChip, formPartage === '50/50' && styles.categorieChipActive]}
                  onPress={() => setFormPartage('50/50')}
                >
                  <Text style={[styles.categorieChipTexte, formPartage === '50/50' && styles.categorieChipTexteActive]}>
                    {t.partage5050}
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.categorieChip, formPartage === 'total' && styles.categorieChipActive]}
                  onPress={() => setFormPartage('total')}
                >
                  <Text style={[styles.categorieChipTexte, formPartage === 'total' && styles.categorieChipTexteActive]}>
                    {t.jePaieTout}
                  </Text>
                </Pressable>
              </View>

              {formPartage === 'total' ? (
                <Text style={styles.partageNote}>{l.chargeTotaleExplication}</Text>
              ) : null}

              {conditionsDuTicket.lignes.length > 0 ? (
                <View style={styles.conditionsBox}>
                  <Text style={styles.conditionsTitre}>{lc.titre}</Text>
                  {conditionsDuTicket.lignes.map((ligne, i) => (
                    <View key={i} style={styles.conditionLigne}>
                      <Ionicons name="ellipse" size={5} color={COLORS.or} style={{ marginTop: 6 }} />
                      <Text style={styles.conditionTexte}>{ligne}</Text>
                    </View>
                  ))}
                  {conditionsDuTicket.remboursementRequis ? (
                    <Text style={styles.partageNote}>{lc.remboursementAide}</Text>
                  ) : null}
                </View>
              ) : null}

              {conditionsDuTicket.accordRequis ? (
                <View style={styles.accordBox}>
                  <Text style={styles.accordQuestion}>{lc.accordQuestion}</Text>
                  <View style={styles.categorieRow}>
                    <Pressable
                      style={[styles.categorieChip, formAccordObtenu === true && styles.categorieChipActive]}
                      onPress={() => setFormAccordObtenu(true)}
                    >
                      <Text style={[styles.categorieChipTexte, formAccordObtenu === true && styles.categorieChipTexteActive]}>
                        {lc.accordOui}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.categorieChip, formAccordObtenu === false && styles.categorieChipActive]}
                      onPress={() => setFormAccordObtenu(false)}
                    >
                      <Text style={[styles.categorieChipTexte, formAccordObtenu === false && styles.categorieChipTexteActive]}>
                        {lc.accordNon}
                      </Text>
                    </Pressable>
                  </View>
                  {formAccordObtenu === false ? (
                    <Text style={styles.partageNote}>{lc.accordNonNote}</Text>
                  ) : null}
                </View>
              ) : null}

              <Pressable
                style={[styles.submitBtn, envoiEnCours && styles.submitBtnDisabled]}
                onPress={soumettreLignesCategorisees}
                disabled={envoiEnCours}
              >
                {envoiEnCours ? (
                  <ActivityIndicator color={COLORS.blanc} />
                ) : (
                  <Text style={styles.submitBtnTexte}>{t.recapEnregistrer}</Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={!!detailDepense} animationType="slide" transparent onRequestClose={() => setDetailDepense(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitre}>{detailDepense?.description}</Text>
                <Pressable onPress={() => setDetailDepense(null)}>
                  <Ionicons name="close" size={24} color={COLORS.vertProfond} />
                </Pressable>
              </View>

              {/* Infos de base, toujours affichées, même sans détail ligne par ligne */}
              <View style={styles.recapLigne}>
                <Text style={styles.recapLigneTexte}>
                  {detailDepense?.remboursementRecu ? lc.montantPaye : t.montant}
                </Text>
                <Text style={styles.recapLigneMontant}>{detailDepense ? formatMontant(detailDepense.montant) : ''}</Text>
              </View>

              {/* Quand un remboursement a été déduit, les trois chiffres sont
                  montrés : payé, remboursé, base réellement partagée. Afficher
                  la seule part sans sa base rendrait le calcul invérifiable. */}
              {detailDepense?.remboursementRecu ? (
                <>
                  <View style={styles.detailConditionLigne}>
                    <Text style={styles.detailConditionLabel}>{lc.rembourse}</Text>
                    <Text style={styles.detailConditionValeur}>
                      − {formatMontant(detailDepense.remboursementRecu)}
                    </Text>
                  </View>
                  <View style={styles.detailConditionLigne}>
                    <Text style={styles.detailConditionLabel}>{lc.baseLabel}</Text>
                    <Text style={styles.detailConditionValeur}>
                      {formatMontant(basePartageable(detailDepense.montant, detailDepense.remboursementRecu))}
                    </Text>
                  </View>
                </>
              ) : null}

              {/* Les parts de chacun : ce sont les seuls chiffres qui pèsent
                  réellement sur le solde, et ils n'étaient affichés nulle part.
                  Montrer une base sans les parts laisse le calcul aussi
                  invérifiable que l'inverse. */}
              {detailDepense && (detailDepense.partA != null || detailDepense.partB != null) ? (
                <>
                  <View style={styles.detailConditionLigne}>
                    <Text style={styles.detailConditionLabel}>{lc.partDe(parentNom('A'))}</Text>
                    <Text style={styles.detailConditionValeur}>
                      {formatMontant(detailDepense.partA ?? detailDepense.montant / 2)}
                    </Text>
                  </View>
                  <View style={styles.detailConditionLigne}>
                    <Text style={styles.detailConditionLabel}>{lc.partDe(parentNom('B'))}</Text>
                    <Text style={styles.detailConditionValeur}>
                      {formatMontant(detailDepense.partB ?? detailDepense.montant / 2)}
                    </Text>
                  </View>
                </>
              ) : null}

              {detailDepense?.accordPrealableConfirme === false ? (
                <View style={styles.avertissementBox}>
                  <Ionicons name="alert-circle-outline" size={17} color={COLORS.or} />
                  <Text style={styles.avertissementTexte}>{lc.accordNonNote}</Text>
                </View>
              ) : null}
              <View style={styles.recapLigne}>
                <Text style={styles.recapLigneTexte}>{t.date}</Text>
                <Text style={styles.recapLigneMontant}>{detailDepense ? formatDateLong(detailDepense.date, langue) : ''}</Text>
              </View>
              {detailDepense?.commercant ? (
                <View style={styles.recapLigne}>
                  <Text style={styles.recapLigneTexte}>{t.commercant}</Text>
                  <Text style={styles.recapLigneMontant}>{detailDepense.commercant}</Text>
                </View>
              ) : null}
              {detailDepense?.enfant ? (
                <View style={styles.recapLigne}>
                  <Text style={styles.recapLigneTexte}>{t.enfantConcerne}</Text>
                  <Text style={styles.recapLigneMontant}>{detailDepense.enfant}</Text>
                </View>
              ) : null}
              <View style={styles.recapLigne}>
                <Text style={styles.recapLigneTexte}>{t.categorie}</Text>
                <Text style={styles.recapLigneMontant}>
                  {detailDepense ? (t.categories[detailDepense.categorie as keyof typeof t.categories] ?? detailDepense.categorie) : ''}
                </Text>
              </View>
              <View style={styles.recapLigne}>
                <Text style={styles.recapLigneTexte}>{detailDepense ? parentNom(detailDepense.auteurId) : ''}</Text>
                <Text style={styles.recapLigneMontant}>{detailDepense?.rembourse ? t.regle : t.marquerRegle}</Text>
              </View>

              {/* Justificatif : ouverture par URL signée d'une heure, et
                  suppression à la demande, sans attendre l'échéance. */}
              {detailDepense?.justificatifUrl ? (
                <>
                  <Text style={[styles.label, { marginTop: SPACING.md }]}>{l.justificatif}</Text>
                  <View style={styles.justificatifLigne}>
                    <Ionicons
                      name={estUneImage(detailDepense.justificatifType ?? '') ? 'image-outline' : 'document-attach-outline'}
                      size={18}
                      color={COLORS.vert}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.justificatifNom} numberOfLines={1}>
                        {detailDepense.justificatifNom || l.justificatif}
                      </Text>
                      {detailDepense.justificatifExpireLe ? (
                        <Text style={styles.justificatifMeta}>
                          {detailDepense.justificatifExpireLe <= aujourdHuiLocal()
                            ? l.echeanceAtteinte
                            : l.conserveJusquau(formatDateLong(detailDepense.justificatifExpireLe, langue))}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <View style={styles.justificatifActions}>
                    <Pressable style={styles.justificatifBtn} onPress={() => detailDepense && ouvrirJustificatif(detailDepense)}>
                      <Ionicons name="open-outline" size={16} color={COLORS.vert} />
                      <Text style={styles.justificatifBtnTexte}>{l.ouvrir}</Text>
                    </Pressable>
                    <Pressable
                      style={styles.justificatifBtn}
                      onPress={() => detailDepense && demanderSuppressionJustificatif(detailDepense)}
                    >
                      <Ionicons name="trash-outline" size={16} color={COLORS.terracotta} />
                      <Text style={[styles.justificatifBtnTexte, { color: COLORS.terracotta }]}>{l.supprimer}</Text>
                    </Pressable>
                  </View>
                </>
              ) : null}

              {/* Détail ligne par ligne, uniquement s'il existe (ticket scanné multi-articles) */}
              {detailDepense?.lignesDetail && detailDepense.lignesDetail.length > 0 ? (
                <>
                  <Text style={[styles.label, { marginTop: SPACING.md }]}>{t.recapTitre}</Text>
                  {detailDepense.lignesDetail.map((ligne, index) => (
                    <View key={index} style={styles.recapLigne}>
                      <Text style={styles.recapLigneTexte}>{ligne.libelle}</Text>
                      <Text style={styles.recapLigneMontant}>{formatMontant(ligne.montant)}</Text>
                    </View>
                  ))}
                </>
              ) : null}

              <View style={styles.recapTotalRow}>
                {/* Nommé « Payé » dès qu'un remboursement a été déduit :
                    réafficher « Total 600 € » juste après « Base partagée
                    400 € » donne deux totaux contradictoires. */}
                <Text style={styles.recapTotalLabel}>
                  {detailDepense?.remboursementRecu ? lc.montantPaye : t.recapTotal}
                </Text>
                <Text style={styles.recapTotalMontant}>{detailDepense ? formatMontant(detailDepense.montant) : ''}</Text>
              </View>

              {detailDepense && !detailDepense.rembourse ? (
                <Pressable
                  style={styles.submitBtn}
                  onPress={() => {
                    reglerDepense(detailDepense.id);
                    setDetailDepense(null);
                  }}
                >
                  <Text style={styles.submitBtnTexte}>{t.marquerRegle}</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Rappel de conservation : la liste de ce qui a dépassé un an, et rien
          d'autre. Chaque suppression est confirmée séparément — un « tout
          supprimer » sans retour en arrière sur des preuves de paiement
          serait un piège. */}
      <Modal visible={retentionVisible} animationType="slide" transparent onRequestClose={() => setRetentionVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitre}>{l.retentionModalTitre}</Text>
                <Pressable onPress={() => setRetentionVisible(false)}>
                  <Ionicons name="close" size={24} color={COLORS.vertProfond} />
                </Pressable>
              </View>

              <Text style={styles.retentionExplication}>{l.retentionExplication}</Text>

              {justificatifsEchus.map((dep) => (
                <View key={dep.id} style={styles.justificatifLigne}>
                  <Ionicons
                    name={estUneImage(dep.justificatifType ?? '') ? 'image-outline' : 'document-attach-outline'}
                    size={18}
                    color={COLORS.ardoise}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.justificatifNom} numberOfLines={1}>
                      {dep.justificatifNom || dep.description}
                    </Text>
                    <Text style={styles.justificatifMeta}>
                      {formatMontant(dep.montant)} · {formatDateLong(dep.date, langue)}
                    </Text>
                  </View>
                  <Pressable onPress={() => ouvrirJustificatif(dep)} hitSlop={8} style={{ padding: 4 }}>
                    <Ionicons name="open-outline" size={18} color={COLORS.vert} />
                  </Pressable>
                  <Pressable onPress={() => demanderSuppressionJustificatif(dep)} hitSlop={8} style={{ padding: 4 }}>
                    <Ionicons name="trash-outline" size={18} color={COLORS.terracotta} />
                  </Pressable>
                </View>
              ))}

              {justificatifsEchus.length === 0 ? (
                <Text style={styles.videTexte}>—</Text>
              ) : null}

              <View style={{ height: SPACING.lg }} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.ivoire },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm,
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.md, paddingBottom: SPACING.sm,
  },
  title: { fontFamily: FONTS.display, fontSize: 26, color: COLORS.vertProfond, flexShrink: 1 },
  ajouterBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0,
    backgroundColor: COLORS.vert, borderRadius: RADIUS.full,
    paddingVertical: 9, paddingHorizontal: 14,
  },
  ajouterBtnTexte: { fontFamily: FONTS.bodySemibold, fontSize: 13, color: COLORS.blanc },
  soldeCard: {
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.vertProfond, borderRadius: RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg,
  },
  soldeLabel: { fontFamily: FONTS.body, fontSize: 12.5, color: 'rgba(255,255,255,0.7)', textTransform: 'uppercase' },
  soldeMontant: { fontFamily: FONTS.display, fontSize: 30, color: COLORS.blanc, marginTop: 2, marginBottom: SPACING.sm },
  soldeSeparateur: { height: 1, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: SPACING.sm },
  soldeMontantSecondaire: { fontFamily: FONTS.displaySemibold, fontSize: 20, color: COLORS.or, marginTop: 2 },
  retentionCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.blanc, borderRadius: RADIUS.md, padding: SPACING.md,
    marginHorizontal: SPACING.lg, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.or,
  },
  retentionTitre: { fontFamily: FONTS.bodySemibold, fontSize: 14, color: COLORS.vertProfond },
  retentionSousTitre: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.ardoise, marginTop: 2 },
  retentionExplication: {
    fontFamily: FONTS.body, fontSize: 13, lineHeight: 19, color: COLORS.ardoise, marginBottom: SPACING.md,
  },
  cadreCard: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: COLORS.blanc, borderRadius: RADIUS.md, padding: SPACING.md,
    marginHorizontal: SPACING.lg, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.bordure,
  },
  cadreCardGauche: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  cadreCardTitre: { fontFamily: FONTS.bodySemibold, fontSize: 14, color: COLORS.vertProfond },
  cadreCardSousTitre: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.ardoise, marginTop: 2 },
  sectionTitre: {
    fontFamily: FONTS.bodySemibold, fontSize: 13, color: COLORS.ardoise, textTransform: 'uppercase',
    marginHorizontal: SPACING.lg, marginBottom: SPACING.sm,
  },
  videTexte: { fontFamily: FONTS.body, fontSize: 14, color: COLORS.ardoise, marginHorizontal: SPACING.lg },
  depenseCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.blanc, borderRadius: RADIUS.md,
    padding: SPACING.md, marginHorizontal: SPACING.lg, marginBottom: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.bordure,
  },
  depenseIcone: {
    width: 38, height: 38, borderRadius: 12, backgroundColor: COLORS.ivoire,
    alignItems: 'center', justifyContent: 'center', marginRight: SPACING.sm,
  },
  depenseTitre: { fontFamily: FONTS.bodySemibold, fontSize: 14.5, color: COLORS.vertProfond },
  depenseSousTitre: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.ardoise, marginTop: 2 },
  depenseMontant: { fontFamily: FONTS.displaySemibold, fontSize: 15.5, color: COLORS.vertProfond },
  badgeRegle: {
    fontFamily: FONTS.bodySemibold, fontSize: 10.5, color: COLORS.vert, marginTop: 3, textTransform: 'uppercase',
  },
  badgeEnAttente: {
    fontFamily: FONTS.bodySemibold, fontSize: 10.5, color: COLORS.terracotta, marginTop: 3, textTransform: 'uppercase',
    textDecorationLine: 'underline',
  },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(28,43,37,0.5)', justifyContent: 'flex-end' },
  modalContent: {
    backgroundColor: COLORS.blanc, borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg,
    padding: SPACING.lg, maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.md,
  },
  modalTitre: { fontFamily: FONTS.displaySemibold, fontSize: 19, color: COLORS.vertProfond, flexShrink: 1 },
  scanRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.sm },
  scanBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderWidth: 1.5, borderColor: COLORS.vert, borderRadius: RADIUS.md, paddingVertical: 12,
  },
  scanBtnTexte: { fontFamily: FONTS.bodySemibold, fontSize: 13, color: COLORS.vert },
  joindreBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderWidth: 1.5, borderColor: COLORS.vert, borderStyle: 'dashed',
    borderRadius: RADIUS.md, paddingVertical: 12, marginBottom: SPACING.md,
  },
  joindreBtnTexte: { fontFamily: FONTS.bodySemibold, fontSize: 13, color: COLORS.vert },
  pieceJointe: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    backgroundColor: '#E8F3ED', borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md, paddingVertical: 12, marginBottom: SPACING.md,
  },
  pieceJointeNom: { flex: 1, fontFamily: FONTS.bodySemibold, fontSize: 13, color: COLORS.vertProfond },
  justificatifLigne: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#EEE',
  },
  justificatifNom: { fontFamily: FONTS.bodySemibold, fontSize: 13.5, color: COLORS.vertProfond },
  justificatifMeta: { fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.ardoise, marginTop: 2 },
  justificatifActions: { flexDirection: 'row', gap: SPACING.lg, marginTop: SPACING.sm },
  justificatifBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 6 },
  justificatifBtnTexte: { fontFamily: FONTS.bodySemibold, fontSize: 12.5, color: COLORS.vert },
  scanLoading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: SPACING.md },
  scanLoadingTexte: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.ardoise },
  label: { fontFamily: FONTS.bodySemibold, fontSize: 12.5, color: COLORS.vertProfond, marginBottom: 6, marginTop: SPACING.sm },
  input: {
    borderWidth: 1, borderColor: COLORS.bordure, borderRadius: RADIUS.md, paddingHorizontal: SPACING.sm,
    paddingVertical: 10, fontFamily: FONTS.body, fontSize: 14.5, color: COLORS.vertProfond,
  },
  categorieRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  categorieChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: COLORS.bordure,
    borderRadius: RADIUS.md, paddingVertical: 8, paddingHorizontal: 12,
  },
  categorieChipActive: { backgroundColor: COLORS.vert, borderColor: COLORS.vert },
  categorieChipTexte: { fontFamily: FONTS.bodySemibold, fontSize: 12.5, color: COLORS.vertProfond },
  categorieChipTexteActive: { color: COLORS.blanc },
  whyToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: SPACING.sm },
  whyToggleTexte: { fontFamily: FONTS.bodySemibold, fontSize: 12.5, color: COLORS.vert },
  whyBox: { backgroundColor: '#F3F1EC', borderRadius: 8, padding: 12, marginTop: 8 },
  whyBoxLigne: { fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.vertProfond, marginBottom: 4 },
  whyBoxExtrait: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.ardoise, fontStyle: 'italic', marginTop: 2, marginBottom: 6, lineHeight: 17 },
  whyBoxNote: { fontFamily: FONTS.body, fontSize: 11, color: COLORS.ardoise, lineHeight: 16 },
  conditionsBox: {
    backgroundColor: 'rgba(197,160,89,0.08)',
    borderLeftWidth: 2,
    borderLeftColor: COLORS.or,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginTop: SPACING.sm,
    gap: 4,
  },
  conditionsTitre: {
    fontFamily: FONTS.bodySemibold,
    fontSize: 11.5,
    color: COLORS.vertProfond,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  conditionLigne: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  conditionTexte: { flex: 1, fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.vertProfond, lineHeight: 17 },
  basePartage: {
    fontFamily: FONTS.displaySemibold,
    fontSize: 14,
    color: COLORS.vert,
    marginTop: SPACING.xs,
  },
  avertissementBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(197,160,89,0.12)',
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    marginTop: SPACING.sm,
  },
  avertissementTexte: { flex: 1, fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.vertProfond, lineHeight: 17 },
  accordBox: { marginTop: SPACING.sm, gap: SPACING.xs },
  accordQuestion: { fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.vertProfond, lineHeight: 17 },
  detailConditionLigne: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 5,
  },
  detailConditionLabel: { fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ardoise },
  detailConditionValeur: { fontFamily: FONTS.bodySemibold, fontSize: 12.5, color: COLORS.vertProfond },
  partageNote: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    color: COLORS.ardoise,
    lineHeight: 16,
    marginTop: SPACING.xs,
    marginBottom: SPACING.xs,
  },
  submitBtn: {
    backgroundColor: COLORS.vert, borderRadius: RADIUS.md, paddingVertical: 14,
    alignItems: 'center', marginTop: SPACING.lg, marginBottom: SPACING.md,
  },
  submitBtnDisabled: { opacity: 0.5 },
  recapCommercant: { fontFamily: FONTS.displaySemibold, fontSize: 16, color: COLORS.vertProfond, marginBottom: 12 },
  recapLigne: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#EEE' },
  recapLigneGauche: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  recapLigneTexte: { fontFamily: FONTS.body, fontSize: 14, color: COLORS.vertProfond },
  recapLigneRegle: { fontFamily: FONTS.body, fontSize: 10.5, color: COLORS.vert, marginTop: 1 },
  recapLigneMontant: { fontFamily: FONTS.bodySemibold, fontSize: 14, color: COLORS.vertProfond },
  recapTotalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12, marginTop: 8, borderTopWidth: 1.5, borderTopColor: COLORS.vertProfond },
  recapEcart: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.ardoise, lineHeight: 17, marginTop: SPACING.sm },
  recapTotalLabel: { fontFamily: FONTS.displaySemibold, fontSize: 15, color: COLORS.vertProfond },
  recapTotalMontant: { fontFamily: FONTS.displaySemibold, fontSize: 15, color: COLORS.vert },
  submitBtnTexte: { fontFamily: FONTS.bodySemibold, fontSize: 15, color: COLORS.blanc },
});

export default function FinancesScreen() {
  return (
    <ErrorBoundary>
      <FinancesScreenInner />
    </ErrorBoundary>
  );
}
