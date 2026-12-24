import { useState } from 'react';
import { TouchableOpacity, View, Text, useWindowDimensions, StyleSheet, Pressable } from 'react-native';
import { Tabs, usePathname, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { COLORS, TYPOGRAPHY, FONTS } from '../../constants/theme';
import { TRADUCTIONS } from '../../constants/i18n';
import { useStore } from '../../store/useStore';
import AjoutRapideModal from '../../components/AjoutRapideModal';
import RetourBetaBouton from '../../components/RetourBetaBouton';
import { BrandMark } from '../../components/icons';
import ErrorBoundary from '../../components/ErrorBoundary';
import { SEUIL_GRAND_ECRAN } from '../../components/CadreWeb';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

const SIDEBAR_WIDTH = 208;

const TAB_LABELS: Record<string, { fr: string; pt: string; es: string; en: string }> = {
  accueil: { fr: "Aujourd'hui", pt: 'Hoje', es: 'Hoy', en: 'Today' },
  calendrier: { fr: 'Agenda', pt: 'Agenda', es: 'Agenda', en: 'Calendar' },
  decisions: { fr: 'Décisions', pt: 'Decisões', es: 'Decisiones', en: 'Decisions' },
  messagerie: { fr: 'Messages', pt: 'Mensagens', es: 'Mensajes', en: 'Messages' },
  journal: { fr: 'Journal', pt: 'Diário', es: 'Diario', en: 'Journal' },
  finances: { fr: 'Finances', pt: 'Finanças', es: 'Finanzas', en: 'Finances' },
  documents: { fr: 'Documents', pt: 'Documentos', es: 'Documentos', en: 'Documents' },
  enfants: { fr: 'Enfants', pt: 'Filhos', es: 'Hijos', en: 'Children' },
  caf: { fr: 'CAF', pt: 'CAF', es: 'Juzgado', en: 'Benefits' },
  echanges: { fr: 'Échanges', pt: 'Mensagens', es: 'Intercambios', en: 'Exchanges' },
  famille: { fr: 'Famille', pt: 'Família', es: 'Familia', en: 'Family' },
};

// Un enfant, un ecran.
//
// L'ecran « Enfants » faisait doublon avec Famille : il listait les memes
// enfants en affichant trois fois moins d'informations que leur fiche,
// tout en portant seul les actions de creation et de modification. La
// fiche enfant a recupere ces actions, Famille a recupere l'ajout, et
// cet ecran n'a plus de raison d'exister dans la navigation.
const ONGLETS_VISIBLES = ['accueil', 'calendrier', 'messagerie', 'famille'];

const SIDEBAR_ITEMS: { route: string; iconOn: IoniconName; iconOff: IoniconName }[] = [
  { route: 'accueil', iconOn: 'home', iconOff: 'home-outline' },
  { route: 'calendrier', iconOn: 'calendar', iconOff: 'calendar-outline' },
  { route: 'decisions', iconOn: 'checkmark-circle', iconOff: 'checkmark-circle-outline' },
  { route: 'finances', iconOn: 'wallet', iconOff: 'wallet-outline' },
  { route: 'documents', iconOn: 'folder', iconOff: 'folder-outline' },
  { route: 'journal', iconOn: 'book', iconOff: 'book-outline' },
  // « CAF / Droits & démarches » est retiré de la navigation.
  //
  // L'écran affiche aujourd'hui des chiffres d'exemple codés en dur — un
  // « crédit d'impôt estimé » de 1 840 €, des droits « ~132 €/mois » — et
  // deux documents fictifs portant un badge vert « ✓ Certifié ». Son
  // simulateur ignore le revenu qu'il demande et plafonne le crédit à
  // 3 500 € là où l'article 200 quater B du CGI plafonne les DÉPENSES à
  // 3 500 €, donc le crédit à 1 750 €.
  //
  // Devant un avocat en droit de la famille, ces chiffres coûtent la
  // crédibilité de tout le reste. L'écran reste dans le code, prêt à
  // revenir le jour où ses données sont réelles ; il n'est simplement plus
  // atteignable.
  { route: 'messagerie', iconOn: 'chatbubbles', iconOff: 'chatbubbles-outline' },
  { route: 'famille', iconOn: 'people', iconOff: 'people-outline' },
];

// Couleurs de la barre du bas (DUA-175). Textes et icones doivent garder un
// contraste d'au moins 4,5 sur le fond : l'ancienne barre etait a 1,5.
const BARRE = {
  fond: COLORS.blanc,
  filet: '#DDE3DF',
  actif: COLORS.vert,
  inactif: '#4E635D',
  pastille: '#DDEBE3',
  ajoutFond: COLORS.vert,
  ajoutIcone: COLORS.blanc,
};

function OngletBarre({ nom, actif, icone, onPress }: {
  nom: string;
  actif: boolean;
  icone: BottomTabBarProps['descriptors'][string]['options']['tabBarIcon'];
  onPress: () => void;
}) {
  const langue = useStore((state) => state.langue);
  const label = TAB_LABELS[nom]?.[langue] ?? nom;
  const color = actif ? BARRE.actif : BARRE.inactif;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="tab"
      accessibilityState={{ selected: actif }}
      accessibilityLabel={label}
      style={styles.onglet}
    >
      <View style={[styles.ongletPastille, actif && { backgroundColor: BARRE.pastille }]}>
        {icone?.({ focused: actif, color, size: 22 })}
      </View>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
        style={[styles.ongletLabel, { color }, actif && styles.ongletLabelActif]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function ScrollableTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const langue = useStore((state) => state.langue);
  const [ajoutVisible, setAjoutVisible] = useState(false);

  const onglets = ONGLETS_VISIBLES
    .map((nom) => state.routes.find((r) => r.name === nom))
    .filter((r): r is (typeof state.routes)[number] => !!r)
    .map((route) => {
      const actif = state.routes[state.index]?.name === route.name;
      return (
        <OngletBarre
          key={route.key}
          nom={route.name}
          actif={actif}
          icone={descriptors[route.key].options.tabBarIcon}
          onPress={() => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!actif && !event.defaultPrevented) navigation.navigate(route.name);
          }}
        />
      );
    });

  return (
    <View style={[styles.barre, { paddingBottom: insets.bottom }]}>
      <View style={styles.barreRangee}>
        {onglets.slice(0, 2)}

        <TouchableOpacity
          onPress={() => setAjoutVisible(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={TRADUCTIONS[langue].echanges.quickAjout}
          style={styles.onglet}
        >
          <View style={styles.boutonAjout}>
            <Ionicons name="add" size={26} color={BARRE.ajoutIcone} />
          </View>
        </TouchableOpacity>

        {onglets.slice(2)}
      </View>

      <AjoutRapideModal visible={ajoutVisible} onClose={() => setAjoutVisible(false)} />
    </View>
  );
}

function SidebarDesktop() {
  const router = useRouter();
  const pathname = usePathname();
  const langue = useStore((state) => state.langue);
  const t = TRADUCTIONS[langue];
  const espacesFamiliaux = useStore((state) => state.espacesFamiliaux);
  const familleId = useStore((state) => state.familleId);
  const changerEspaceFamilial = useStore((state) => state.changerEspaceFamilial);
  const chargementInitial = useStore((state) => state.chargementInitial);
  const [switcherOuvert, setSwitcherOuvert] = useState(false);

  const espaceActif = espacesFamiliaux.find((e) => e.familleId === familleId);
  const plusieursEspaces = espacesFamiliaux.length > 1;

  return (
    <View style={styles.sidebar}>
      <View style={styles.sidebarBrand}>
        <View style={styles.sidebarBrandIcon}>
          <BrandMark size={13} color={COLORS.ivoire} />
        </View>
        <Text style={styles.sidebarBrandLabel}>Dualia</Text>
      </View>

      {espacesFamiliaux.length > 0 ? (
        <View style={styles.spaceSwitcherWrap}>
          <Pressable
            style={styles.spaceSwitcher}
            onPress={() => plusieursEspaces && setSwitcherOuvert((v) => !v)}
          >
            <Text style={styles.spaceSwitcherLabel}>{t.nav.espaceFamilial}</Text>
            <Text style={styles.spaceSwitcherValue} numberOfLines={1}>
              {espaceActif?.label ?? t.nav.espaceFamilial}
              {plusieursEspaces ? '  ▾' : ''}
            </Text>
          </Pressable>

          {switcherOuvert && plusieursEspaces ? (
            <View style={styles.spaceSwitcherMenu}>
              {espacesFamiliaux.map((espace) => {
                const actif = espace.familleId === familleId;
                return (
                  <Pressable
                    key={espace.familleId}
                    style={[styles.spaceSwitcherOption, actif && styles.spaceSwitcherOptionActive]}
                    // Le sélecteur est rempli depuis le stockage local, donc
                    // cliquable avant la fin du chargement de l'espace en
                    // cours. La mise en file dans le store empêche les deux
                    // chargements de se mélanger ; ici on évite simplement
                    // d'empiler des changements que personne n'a voulus.
                    disabled={chargementInitial}
                    onPress={() => {
                      setSwitcherOuvert(false);
                      if (!actif && !chargementInitial) changerEspaceFamilial(espace.familleId);
                    }}
                  >
                    <Text
                      style={[
                        styles.spaceSwitcherOptionLabel,
                        actif && styles.spaceSwitcherOptionLabelActive,
                      ]}
                    >
                      {espace.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.sidebarNav}>
        {SIDEBAR_ITEMS.map((item) => {
          const isActive = pathname === `/${item.route}` || pathname.startsWith(`/${item.route}/`);
          const label = TAB_LABELS[item.route]?.[langue] ?? item.route;
          return (
            <Pressable
              key={item.route}
              onPress={() => router.push(`/${item.route}` as any)}
              style={[styles.sidebarItem, isActive && styles.sidebarItemActive]}
            >
              <Ionicons
                name={isActive ? item.iconOn : item.iconOff}
                size={17}
                color={isActive ? COLORS.or : 'rgba(255,255,255,0.65)'}
                style={styles.sidebarIcon}
              />
              <Text style={[styles.sidebarLabel, isActive && styles.sidebarLabelActive]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.sidebarQuote}>
        <Text style={styles.sidebarQuoteTexte}>
          « {t.citation} »
        </Text>
      </View>
    </View>
  );
}

function TabsInterieur({ isDesktop }: { isDesktop: boolean }) {
  const langue = useStore((state) => state.langue);
  const titre = (key: keyof typeof TAB_LABELS) => TAB_LABELS[key][langue];

  return (
    <View style={{ flex: 1, flexDirection: isDesktop ? 'row' : 'column' }}>
      {isDesktop ? <SidebarDesktop /> : null}
      {/* Seconde frontiere, DANS la coque.
          Celle du layout racine entoure tout : une erreur dans un seul ecran
          emportait donc aussi la barre laterale et les onglets, et la
          demonstration s'arretait sur un bouton unique. Ici, la navigation
          survit — on change d'ecran et on continue. */}
      <ErrorBoundary>
      <View style={{ flex: 1 }}>
        <Tabs
          tabBar={(props) => (isDesktop ? <View style={{ height: 0 }} /> : <ScrollableTabBar {...props} />)}
          screenOptions={{
            headerStyle: { backgroundColor: 'transparent' },
            headerBackground: () => (
              <LinearGradient
                colors={[COLORS.vert, '#3D8B6A']}
                style={{ flex: 1 }}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
              />
            ),
            headerShadowVisible: false,
            headerTintColor: COLORS.blanc,
            headerTitleStyle: {
              fontWeight: TYPOGRAPHY.semibold,
              fontSize: TYPOGRAPHY.lg,
              color: COLORS.blanc,
            },
          }}
        >
          <Tabs.Screen
            name="accueil"
            options={{
              title: titre('accueil'),
              headerShown: false,
              tabBarIcon: ({ focused, color }) => (
                <Ionicons name={focused ? 'home' : ('home-outline' as IoniconName)} size={22} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="calendrier"
            options={{
              title: titre('calendrier'),
              tabBarIcon: ({ focused, color }) => (
                <Ionicons name={focused ? 'calendar' : ('calendar-outline' as IoniconName)} size={22} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="messagerie"
            options={{
              title: titre('messagerie'),
              headerShown: false,
              tabBarIcon: ({ focused, color }) => (
                <Ionicons name={focused ? 'chatbubbles' : ('chatbubbles-outline' as IoniconName)} size={22} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="famille"
            options={{
              title: titre('famille'),
              headerShown: false,
              tabBarIcon: ({ focused, color }) => (
                <Ionicons name={focused ? 'people' : ('people-outline' as IoniconName)} size={22} color={color} />
              ),
            }}
          />

          <Tabs.Screen name="decisions" options={{ title: titre('decisions'), headerShown: false, href: null }} />
          <Tabs.Screen name="echanges" options={{ title: titre('echanges'), headerShown: false, href: null }} />
          <Tabs.Screen name="journal" options={{ title: titre('journal'), headerShown: false, href: null }} />
          <Tabs.Screen name="finances" options={{ title: titre('finances'), headerShown: false, href: null }} />
          <Tabs.Screen name="documents" options={{ title: titre('documents'), headerShown: false, href: null }} />
          
          <Tabs.Screen name="caf" options={{ title: titre('caf'), headerShown: false, href: null }} />
        </Tabs>
      </View>
      </ErrorBoundary>
      <RetourBetaBouton />
    </View>
  );
}

export default function TabLayout() {
  const { width } = useWindowDimensions();
  // Le cadre centre des grands ecrans est pose a la racine (CadreWeb) ;
  // ici on ne decide plus que de la barre laterale.
  const isDesktop = width >= SEUIL_GRAND_ECRAN;
  return <TabsInterieur isDesktop={isDesktop} />;
}

const styles = StyleSheet.create({
  barre: {
    backgroundColor: BARRE.fond,
    borderTopWidth: 1,
    borderTopColor: BARRE.filet,
    shadowColor: COLORS.vertProfond,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 12,
  },
  barreRangee: { flexDirection: 'row', height: 64, alignItems: 'center' },
  onglet: { flex: 1, height: 64, alignItems: 'center', justifyContent: 'center' },
  ongletPastille: {
    width: 52, height: 30, borderRadius: 15,
    alignItems: 'center', justifyContent: 'center',
  },
  ongletLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    marginTop: 3,
    textAlign: 'center',
  },
  ongletLabelActif: { fontFamily: FONTS.bodySemibold },
  boutonAjout: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: BARRE.ajoutFond,
    alignItems: 'center', justifyContent: 'center',
  },

  sidebar: {
    width: SIDEBAR_WIDTH,
    backgroundColor: COLORS.vertProfond,
    paddingVertical: 20,
    paddingHorizontal: 12,
  },
  sidebarBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 22,
    marginLeft: 6,
  },
  sidebarBrandIcon: {
    width: 26, height: 26, borderRadius: 8,
    backgroundColor: COLORS.vert,
    alignItems: 'center', justifyContent: 'center',
  },
  sidebarBrandLabel: {
    fontFamily: FONTS.displaySemibold,
    fontSize: 15,
    color: COLORS.ivoire,
  },

  spaceSwitcherWrap: {
    marginBottom: 16,
    position: 'relative',
    zIndex: 20,
  },
  spaceSwitcher: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  spaceSwitcherLabel: {
    fontFamily: 'Inter_500Medium',
    fontSize: 9,
    textTransform: 'uppercase',
    letterSpacing: 0.9,
    color: 'rgba(255,255,255,0.5)',
    marginBottom: 3,
  },
  spaceSwitcherValue: {
    fontFamily: FONTS.displaySemibold,
    fontSize: 12.5,
    color: COLORS.ivoire,
  },
  spaceSwitcherMenu: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: 6,
    backgroundColor: COLORS.ivoire,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12,
  },
  spaceSwitcherOption: {
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  spaceSwitcherOptionActive: {
    backgroundColor: 'rgba(28,43,37,0.08)',
  },
  spaceSwitcherOptionLabel: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    color: COLORS.texte,
  },
  spaceSwitcherOptionLabelActive: {
    fontFamily: FONTS.bodySemibold,
    color: COLORS.vertProfond,
  },

  sidebarNav: { gap: 2, flex: 1 },
  sidebarItem: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 9, paddingHorizontal: 10,
    borderRadius: 8,
  },
  sidebarItemActive: { backgroundColor: 'rgba(255,255,255,0.08)' },
  sidebarIcon: { width: 20, textAlign: 'center' },
  sidebarLabel: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12.5,
    color: 'rgba(255,255,255,0.65)',
    marginLeft: 10,
  },
  sidebarLabelActive: { color: COLORS.blanc },

  sidebarQuote: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 10,
    padding: 13,
  },
  sidebarQuoteTexte: {
    fontFamily: FONTS.display,
    fontStyle: 'italic',
    fontSize: 12,
    lineHeight: 17,
    color: 'rgba(255,255,255,0.75)',
  },
});