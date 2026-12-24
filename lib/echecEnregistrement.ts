// lib/echecEnregistrement.ts
//
// Dire qu'un enregistrement n'a pas eu lieu.
//
// Plusieurs ajouts s'affichaient aussitot puis echouaient en silence : un
// message semblait envoye alors que l'autre parent ne le recevrait jamais.
// Le store retire maintenant ce qui n'est pas en base, et le dit ici.
import { alerter } from './dialogue';
import type { Langue } from '../constants/i18n';

export type SujetEchec = 'message' | 'decision' | 'evenement' | 'souvenir' | 'contact' | 'depense';

const TEXTES: Record<Langue, { titres: Record<SujetEchec, string>; corps: string }> = {
  fr: {
    titres: {
      message: 'Message non envoyé', decision: 'Décision non enregistrée', evenement: 'Agenda non mis à jour',
      souvenir: 'Souvenir non enregistré', contact: 'Contact non enregistré', depense: 'Dépense non mise à jour',
    },
    corps: "Le serveur n'a pas pu l'enregistrer, et l'autre parent ne le verra pas. Vérifiez votre connexion internet, puis réessayez.",
  },
  pt: {
    titres: {
      message: 'Mensagem não enviada', decision: 'Decisão não guardada', evenement: 'Agenda não atualizada',
      souvenir: 'Recordação não guardada', contact: 'Contacto não guardado', depense: 'Despesa não atualizada',
    },
    corps: 'O servidor não conseguiu guardar a alteração, e o outro progenitor não a verá. Verifique a sua ligação à internet e tente novamente.',
  },
  es: {
    titres: {
      message: 'Mensaje no enviado', decision: 'Decisión no guardada', evenement: 'Agenda no actualizada',
      souvenir: 'Recuerdo no guardado', contact: 'Contacto no guardado', depense: 'Gasto no actualizado',
    },
    corps: 'El servidor no ha podido guardarlo, y el otro progenitor no lo verá. Comprueba tu conexión a internet y vuelve a intentarlo.',
  },
  en: {
    titres: {
      message: 'Message not sent', decision: 'Decision not saved', evenement: 'Calendar not updated',
      souvenir: 'Memory not saved', contact: 'Contact not saved', depense: 'Expense not updated',
    },
    corps: 'The server could not save it, and the other parent will not see it. Check your internet connection, then try again.',
  },
};

// Une generation de calendrier peut echouer sur vingt lignes a la fois : une
// seule alerte suffit.
let derniere = { sujet: '' as string, instant: 0 };

export function signalerEchec(sujet: SujetEchec, langue: Langue) {
  const maintenant = Date.now();
  if (derniere.sujet === sujet && maintenant - derniere.instant < 3000) return;
  derniere = { sujet, instant: maintenant };
  const t = TEXTES[langue] ?? TEXTES.fr;
  alerter(t.titres[sujet], t.corps);
}
