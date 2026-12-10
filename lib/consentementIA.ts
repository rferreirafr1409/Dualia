// lib/consentementIA.ts
//
// Accord explicite avant tout envoi de donnees a l'IA (DUA-162).
//
// Apple (regle 5.1.2(i), novembre 2025) exige une permission explicite avant
// de partager des donnees personnelles avec une IA tierce, ici Anthropic.
// Jusqu'ici Dualia informait seulement (bandeau « J'ai compris », note sous
// le scan) : la messagerie envoyait les messages a l'analyse avant meme que
// le bandeau soit touche, et rien ne permettait de refuser.
//
// Regles :
//   - l'accord est donne une fois par parent, date dans
//     parents.consentement_ia_at (comme le consentement sante) ;
//   - sans accord, aucun appel aux fonctions IA : la messagerie, les depenses
//     et l'import du jugement fonctionnent sans aide automatique ;
//   - un message n'est analyse que si son AUTEUR a lui aussi accepte : on
//     n'envoie pas les mots du co-parent a un tiers sans son accord ;
//   - l'accord se retire a tout moment dans Famille > Mon compte.

import { useEffect, useState } from 'react';
import { supabase } from '../constants/supabase';
import { confirmer, alerter } from './dialogue';

type Langue = 'fr' | 'pt' | 'es' | 'en';

export const TEXTES_CONSENTEMENT_IA: Record<Langue, {
  titre: string;
  corps: string;
  accepter: string;
  refuser: string;
  refusTitre: string;
  refusCorps: string;
}> = {
  fr: {
    titre: "Utiliser l'aide de l'intelligence artificielle ?",
    corps:
      "Pour proposer une formulation plus apaisée, repérer les rendez-vous dans les messages, lire un ticket de caisse ou pré-lire un jugement, Dualia envoie le texte ou l'image concernés à Anthropic, un prestataire d'intelligence artificielle.\n\n" +
      "Ces données ne servent pas à entraîner un modèle et ne sont jamais vendues. Les messages de votre co-parent ne sont analysés que s'il a lui aussi accepté.\n\n" +
      "Vous pouvez refuser : Dualia fonctionne sans ces aides. Vous pourrez changer d'avis dans Famille › Mon compte.",
    accepter: "J'accepte",
    refuser: 'Refuser',
    refusTitre: 'Aide de l’IA désactivée',
    refusCorps: "Aucune donnée n'est envoyée à l'IA. Vous pouvez tout saisir vous-même, et activer l'aide plus tard dans Famille › Mon compte.",
  },
  pt: {
    titre: 'Usar a ajuda da inteligência artificial?',
    corps:
      'Para sugerir um tom mais calmo, identificar compromissos nas mensagens, ler um talão ou pré-ler uma sentença, o Dualia envia o texto ou a imagem em causa à Anthropic, um prestador de inteligência artificial.\n\n' +
      'Estes dados não servem para treinar um modelo e nunca são vendidos. As mensagens do outro progenitor só são analisadas se ele também tiver aceite.\n\n' +
      'Pode recusar: o Dualia funciona sem estas ajudas. Pode mudar de ideias em Família › A minha conta.',
    accepter: 'Aceito',
    refuser: 'Recusar',
    refusTitre: 'Ajuda da IA desativada',
    refusCorps: 'Nenhum dado é enviado à IA. Pode preencher tudo manualmente e ativar a ajuda mais tarde em Família › A minha conta.',
  },
  es: {
    titre: '¿Usar la ayuda de la inteligencia artificial?',
    corps:
      'Para proponer un tono más calmado, detectar citas en los mensajes, leer un ticket o hacer una prelectura de una sentencia, Dualia envía el texto o la imagen correspondientes a Anthropic, un proveedor de inteligencia artificial.\n\n' +
      'Estos datos no se usan para entrenar un modelo y nunca se venden. Los mensajes del otro progenitor solo se analizan si él también ha aceptado.\n\n' +
      'Puedes rechazarlo: Dualia funciona sin estas ayudas. Podrás cambiar de opinión en Familia › Mi cuenta.',
    accepter: 'Acepto',
    refuser: 'Rechazar',
    refusTitre: 'Ayuda de la IA desactivada',
    refusCorps: 'No se envía ningún dato a la IA. Puedes introducirlo todo tú mismo y activar la ayuda más tarde en Familia › Mi cuenta.',
  },
  en: {
    titre: 'Use artificial intelligence assistance?',
    corps:
      'To suggest a calmer wording, spot appointments in messages, read a receipt or pre-read a court order, Dualia sends the text or image concerned to Anthropic, an artificial intelligence provider.\n\n' +
      "This data is not used to train a model and is never sold. Your co-parent's messages are only analysed if they have also agreed.\n\n" +
      'You can decline: Dualia works without this assistance. You can change your mind in Family › My account.',
    accepter: 'I agree',
    refuser: 'Decline',
    refusTitre: 'AI assistance turned off',
    refusCorps: 'No data is sent to the AI. You can enter everything yourself and turn assistance on later in Family › My account.',
  },
};

// --- Etat partage entre les ecrans --------------------------------------
// null = pas encore lu en base. Les ecrans s'abonnent pour se mettre a jour
// des que l'accord change (bouton de Mon compte, dialogue d'un autre ecran).

let accordMoi: boolean | null = null;
const abonnes = new Set<(v: boolean | null) => void>();

function publier(v: boolean | null) {
  accordMoi = v;
  abonnes.forEach((f) => f(v));
}

/** A appeler a la deconnexion : l'accord est celui d'un compte, pas d'un appareil. */
export function oublierConsentementIA() {
  publier(null);
}

export async function lireConsentementIA(): Promise<boolean> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return false;
  const { data, error } = await supabase
    .from('parents')
    .select('consentement_ia_at')
    .eq('user_id', uid)
    .limit(1)
    .maybeSingle();
  // En cas d'erreur (colonne absente, reseau) : pas d'accord. Mieux vaut une
  // aide en moins qu'un envoi sans permission.
  const ok = !error && !!data?.consentement_ia_at;
  publier(ok);
  return ok;
}

/**
 * Accords des parents d'une famille, par id de fiche parent (parents.id).
 * Sert a ne pas analyser les messages d'un co-parent qui n'a pas accepte.
 */
export async function lireConsentementsFamille(familleId: string): Promise<Record<string, boolean>> {
  const { data, error } = await supabase
    .from('parents')
    .select('id, consentement_ia_at')
    .eq('famille_id', familleId);
  if (error || !data) return {};
  const r: Record<string, boolean> = {};
  data.forEach((p: any) => { r[p.id] = !!p.consentement_ia_at; });
  return r;
}

export async function enregistrerConsentementIA(accepte: boolean): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error('session_requise');
  const { error } = await supabase
    .from('parents')
    .update({ consentement_ia_at: accepte ? new Date().toISOString() : null })
    .eq('user_id', uid);
  if (error) throw error;
  publier(accepte);
}

function poserLaQuestion(langue: Langue): Promise<boolean> {
  const t = TEXTES_CONSENTEMENT_IA[langue] ?? TEXTES_CONSENTEMENT_IA.fr;
  // Un dialogue systeme plutot qu'une modale : il s'affiche aussi par-dessus
  // la fenetre « Nouvelle depense », ou une seconde modale RN resterait
  // cachee sur iOS. Fermer sans choisir vaut refus.
  return confirmer(t.titre, t.corps, t.accepter, t.refuser);
}

/**
 * A appeler juste avant une fonction IA declenchee par le parent (scan de
 * ticket, import du jugement, activation dans la messagerie). Renvoie true
 * si l'envoi est permis ; sinon pose la question, enregistre la reponse, et
 * renvoie le choix.
 */
export async function demanderConsentementIA(langue: Langue): Promise<boolean> {
  const deja = accordMoi ?? (await lireConsentementIA());
  if (deja) return true;
  const accepte = await poserLaQuestion(langue);
  if (!accepte) {
    const t = TEXTES_CONSENTEMENT_IA[langue] ?? TEXTES_CONSENTEMENT_IA.fr;
    alerter(t.refusTitre, t.refusCorps);
    return false;
  }
  try {
    await enregistrerConsentementIA(true);
    return true;
  } catch (e) {
    // Accord non enregistre : on n'envoie rien, on le redemandera.
    console.error('[Dualia] Accord IA non enregistré :', e);
    return false;
  }
}

/** Accord du parent connecte, tenu a jour. null tant qu'il n'est pas lu. */
export function useConsentementIA(): boolean | null {
  const [v, setV] = useState<boolean | null>(accordMoi);
  useEffect(() => {
    abonnes.add(setV);
    if (accordMoi === null) lireConsentementIA().catch(() => {});
    else setV(accordMoi);
    return () => { abonnes.delete(setV); };
  }, []);
  return v;
}
