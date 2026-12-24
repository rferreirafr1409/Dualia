// Les formulaires et les comptes, verifies avant chaque build.
//
//   node test-formulaires.ts        (Node 22.18 ou plus recent)
//
// Le 24 decembre 2026, un premier utilisateur de l'App Store n'a pas pu creer
// son compte : le clavier cachait le bouton. Ce banc relit TOUS les ecrans et
// refuse un champ de saisie pose hors d'un conteneur qui gere le clavier. Il
// ne remplace pas l'essai sur un vrai telephone.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

let echecs = 0;
function ok(nom: string, condition: boolean, detail?: unknown) {
  if (condition) console.log(`  ok    ${nom}`);
  else { console.log(`  ECHEC ${nom}`, detail ?? ''); echecs++; }
}

const lire = (f: string) => readFileSync(f, 'utf8');
const fichiers = ['app', 'components'].flatMap((d) =>
  readdirSync(d, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => join(d, f))
);
// Les briques elles-memes : elles contiennent un champ, sans etre un ecran.
const BRIQUES = ['components/ChampTexte.tsx', 'components/ChampMotDePasse.tsx', 'components/EcranFormulaire.tsx'];
const CHAMP = /<(TextInput|ChampTexte|ChampMotDePasse)\b/;
const PROTEGE = /<(FondModale|EcranFormulaire|KeyboardAvoidingView)\b/;

console.log('\n-- le clavier ne cache aucun formulaire');
for (const f of fichiers) {
  if (BRIQUES.includes(f)) continue;
  const code = lire(f);
  const fenetres = code.match(/<Modal\b[\s\S]*?<\/Modal>/g) ?? [];
  fenetres.forEach((bloc, i) => {
    // Un champ non modifiable n'ouvre pas de clavier.
    const champs = (bloc.match(/<(TextInput|ChampTexte|ChampMotDePasse)\b[\s\S]*?\/>/g) ?? [])
      .filter((c) => !c.includes('editable={false}'));
    if (champs.length) ok(`${f} : fenetre ${i + 1}`, PROTEGE.test(bloc));
  });
  const page = code.replace(/<Modal\b[\s\S]*?<\/Modal>/g, '');
  // Documents : le seul champ de la page est la recherche, tout en haut.
  if (CHAMP.test(page) && f !== join('app', '(tabs)', 'documents.tsx')) ok(`${f} : page`, PROTEGE.test(page));
}

console.log('\n-- un appui suffit : le premier ne sert pas a fermer le clavier');
for (const f of fichiers) {
  for (const bloc of lire(f).match(/<ScrollView\b[\s\S]*?<\/ScrollView>/g) ?? []) {
    if (!CHAMP.test(bloc)) continue;
    const debut = bloc.slice(0, bloc.search(CHAMP));
    ok(`${f} : defilement`, debut.includes('keyboardShouldPersistTaps'));
  }
}

console.log('\n-- tout mot de passe peut etre relu');
for (const f of fichiers) {
  if (BRIQUES.includes(f)) continue;
  ok(`${f}`, !/<(TextInput|ChampTexte)\b[^>]*secureTextEntry/.test(lire(f)));
}

console.log('\n-- les ecrans du nouvel utilisateur defilent sur petit telephone');
for (const e of [
  'connexion', 'creer-espace', 'creer-espace-lien', 'configurer-foyer', 'rejoindre',
  'rejoindre-acces', 'mot-de-passe-oublie', 'reinitialiser-mot-de-passe',
]) {
  ok(e, !lire(join('app', `${e}.tsx`)).includes('<View style={styles.contentCentre}>'));
}

console.log('\n-- lien d’invitation colle a la main');
// @ts-ignore : extension exigee par Node, refusee par tsc
const { lireLienInvitation } = await import('./lib/lienInvitation.ts');
const J = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const memes = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const R = { ecran: 'rejoindre', token: J };
ok('lien seul', memes(lireLienInvitation(`https://app.dualia.app/rejoindre?token=${J}`), R));
ok('message entier', memes(lireLienInvitation(`Voici le lien : https://app.dualia.app/rejoindre?token=${J}\nA+`), R));
ok('ancienne adresse', memes(lireLienInvitation(`https://rferreirafr1409.github.io/Dualia/rejoindre?token=${J}`), R));
ok('majuscules et espaces', memes(lireLienInvitation(`  ${J.toUpperCase()} `), R));
ok('acces nounou', memes(lireLienInvitation(`https://app.dualia.app/rejoindre-acces?token=${J}`), { ecran: 'rejoindre-acces', token: J }));
ok('code a 6 chiffres refuse', lireLienInvitation('123456') === null);
ok('texte vide refuse', lireLienInvitation('') === null);

console.log('\n-- regle de mot de passe et messages du serveur');
// Metro resout './i18n' sans extension, Node non : on le lui apprend.
const { registerHooks } = await import('node:module');
registerHooks({
  resolve(cible, contexte, suite) {
    try { return suite(cible, contexte); }
    catch (e) { if (/^\.\.?\//.test(cible)) return suite(`${cible}.ts`, contexte); throw e; }
  },
});
// @ts-ignore : idem
const { validerMotDePasse, traduireErreurAuth } = await import('./constants/motDePasse.ts');
ok('Bonjour-2026 accepte', validerMotDePasse('Bonjour-2026') === null);
for (const s of '!@#$%^&*()_+-=[]{};\'\\:"|<>?,./`~') ok(`symbole ${s}`, validerMotDePasse(`Bonjour2026${s}`) === null);
for (const s of ['€', '£', '§', '°', ' ', 'é']) ok(`« ${s} » seul ne suffit pas`, validerMotDePasse(`Bonjour2026${s}`) !== null);

const MESSAGES = [
  'Email not confirmed', 'Invalid login credentials', 'Network request failed', 'TypeError: Failed to fetch',
  'Password should be at least 10 characters.',
  'Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, 0123456789.',
  'Password is known to be weak and easy to guess, please choose a different one.',
  'Password cannot be longer than 72 characters',
  'New password should be different from the old password.',
  'For security purposes, you can only request this after 42 seconds.',
  'email rate limit exceeded', 'User already registered',
  'Unable to validate email address: invalid format', 'Error sending confirmation email',
];
for (const langue of ['fr', 'pt', 'es', 'en'] as const) {
  const bruts = MESSAGES.filter((m) => traduireErreurAuth(m, langue) === m);
  ok(`aucun message brut en ${langue}`, bruts.length === 0, bruts);
}
ok('mot de passe trop connu : en choisir un autre',
  /fuite/.test(traduireErreurAuth('Password is known to be weak and easy to guess, please choose a different one.', 'fr')));

console.log(echecs ? `\n${echecs} ECHEC(S)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);
