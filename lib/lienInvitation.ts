// lib/lienInvitation.ts
//
// Lire un lien d'invitation colle a la main.
//
// Un lien recu par SMS s'ouvre dans le navigateur, jamais dans l'application
// installee depuis l'App Store : sans champ ou le coller, « J'ai deja recu un
// lien d'invitation » ne pouvait mener qu'a « Lien invalide ».
//
// On accepte le message entier (« Voici le lien : https://... »), le lien
// seul, ou le jeton seul. Un lien d'acces tiers (nounou, grand-parent) colle
// ici est envoye vers son propre ecran.

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export type LienInvitation = { ecran: 'rejoindre' | 'rejoindre-acces'; token: string };

export function lireLienInvitation(saisie: string): LienInvitation | null {
  const texte = saisie.trim();
  const lien = texte.match(new RegExp(`/(rejoindre-acces|rejoindre)/?\\?(?:[^\\s#]*&)?token=(${UUID})`, 'i'));
  if (lien) {
    return { ecran: lien[1].toLowerCase() as LienInvitation['ecran'], token: lien[2].toLowerCase() };
  }
  const seul = texte.match(new RegExp(`^${UUID}$`, 'i'));
  return seul ? { ecran: 'rejoindre', token: texte.toLowerCase() } : null;
}
