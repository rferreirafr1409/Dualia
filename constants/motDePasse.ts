// constants/motDePasse.ts
//
// Règle unique de validation du mot de passe, partagée par tous les écrans
// qui en demandent un (création d'espace, invitation, réinitialisation).
//
// Elle doit rester alignée sur la configuration Supabase :
//   Authentication → Sign In / Providers → Email
//     · Minimum password length          : 10
//     · Password requirements            : lettres, chiffres et symboles
//     · Prevent use of leaked passwords  : activé
//
// Sans cet alignement, l'écran accepte un mot de passe que Supabase refuse
// ensuite, et l'utilisateur reçoit une erreur brute en anglais sans
// comprendre ce qu'on attend de lui.
//
// La vérification contre les mots de passe ayant fuité reste faite côté
// Supabase : elle ne peut pas l'être ici, et c'est la protection la plus
// efficace des trois.

export const LONGUEUR_MINIMALE = 10;

// La liste EXACTE des symboles que Supabase compte comme tels. Le clavier
// francais met « € » et « £ » en avant : l'ecran les acceptait, le serveur
// refusait ensuite le mot de passe, en anglais. Ils restent permis dans le
// mot de passe, mais ne suffisent pas a eux seuls ; les lettres accentuees
// non plus ne comptent pas comme lettres.
// https://supabase.com/docs/guides/auth/password-security
const SYMBOLES_ACCEPTES = /[!@#$%^&*()_+\-=[\]{};'\\:"|<>?,./`~]/;

import { TRADUCTIONS, type Langue } from './i18n';

const libelles = (langue?: Langue) => (TRADUCTIONS[langue ?? 'fr'] ?? TRADUCTIONS.fr).motDePasse;

/** Consigne affichée sous le champ, dans la langue de l'appareil. */
export function aideMotDePasse(langue?: Langue): string {
  return libelles(langue).aide;
}

/**
 * Renvoie un message d'erreur dans la langue demandée si le mot de passe ne
 * convient pas, ou null s'il est valide.
 */
export function validerMotDePasse(motDePasse: string, langue?: Langue): string | null {
  const l = libelles(langue);
  if (motDePasse.length < LONGUEUR_MINIMALE) {
    return l.tropCourt(LONGUEUR_MINIMALE);
  }
  if (!/[a-zA-Z]/.test(motDePasse)) {
    return l.sansLettre;
  }
  if (!/[0-9]/.test(motDePasse)) {
    return l.sansChiffre;
  }
  if (!SYMBOLES_ACCEPTES.test(motDePasse)) {
    return l.sansSymbole;
  }
  return null;
}

/**
 * Vrai si l'appel n'a pas atteint le serveur : pas de réseau, ou coupure en
 * route. Ce n'est ni un mauvais mot de passe, ni un lien invalide.
 */
export function estErreurReseau(message?: string): boolean {
  return /network request failed|failed to fetch|load failed|networkerror|timed? ?out/i.test(message ?? '');
}

/** Vrai si le compte existe mais que son adresse n'est pas encore confirmée. */
export function estEmailNonConfirme(message?: string): boolean {
  return /email not confirmed/i.test(message ?? '');
}

/**
 * Traduit les erreurs de compte renvoyées par Supabase, qui arrivent en
 * anglais et sont incompréhensibles pour un parent.
 */
export function traduireErreurAuth(message?: string, langue?: Langue): string {
  const l = libelles(langue);
  const m = (message ?? '').toLowerCase();
  if (estErreurReseau(message)) {
    return l.reseau;
  }
  if (estEmailNonConfirme(message)) {
    return l.emailNonConfirme;
  }
  if (m.includes('invalid login credentials')) {
    return l.identifiantsIncorrects;
  }
  if (m.includes('different from the old password')) {
    return l.identique;
  }
  // « Password is known to be weak and easy to guess » : la vérification des
  // mots de passe ayant fuité. Répéter la règle à quelqu'un qui la respecte
  // déjà ne l'aide pas : il faut lui dire d'en choisir un autre.
  if (m.includes('pwned') || m.includes('leaked') || m.includes('compromised') || m.includes('easy to guess')) {
    return l.fuite;
  }
  if (m.includes('password') && m.includes('longer than')) {
    return l.tropLong;
  }
  if (m.includes('password') && (m.includes('weak') || m.includes('requirements') || m.includes('should contain'))) {
    return l.aide;
  }
  if (m.includes('password') && (m.includes('short') || m.includes('at least'))) {
    return l.tropCourt(LONGUEUR_MINIMALE);
  }
  if (m.includes('already registered') || m.includes('already been registered')) {
    return l.compteExistant;
  }
  if (m.includes('invalid') && m.includes('email')) {
    return l.emailInvalide;
  }
  if (m.includes('rate limit') || m.includes('too many') || m.includes('for security purposes')) {
    return l.tropDeTentatives;
  }
  if (m.includes('error sending')) {
    return l.envoiImpossible;
  }
  return message || l.erreurGenerique;
}
