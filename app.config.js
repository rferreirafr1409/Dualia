// app.config.js
//
// Remplace app.json, a l'identique sauf experiments.baseUrl : l'application
// est servie a la racine de https://app.dualia.app en production et sous
// https://app.dualia.app/preprod en pre-production (domaine personnalise de
// GitHub Pages, fichier public/CNAME). L'environnement est choisi a la compilation par
// EXPO_PUBLIC_ENV (voir constants/environnement.ts) ; toute valeur autre que
// 'preprod' donne la production.
//
// Appli mobile (EAS Build, profils dans eas.json) : la pre-prod porte un
// identifiant distinct (suffixe .preprod) et son propre nom, pour s'installer
// a cote de l'appli de production sur le meme telephone sans l'ecraser.
//
// L'identifiant de production (app.dualia, domaine dualia.app inverse) est DEFINITIF une fois l'appli
// publiee sur l'App Store ou Google Play : ne jamais le modifier ensuite.

const EST_PREPROD = process.env.EXPO_PUBLIC_ENV === 'preprod';
const IDENTIFIANT = EST_PREPROD ? 'app.dualia.preprod' : 'app.dualia';

module.exports = {
  expo: {
    "name": EST_PREPROD ? 'Dualia pré-prod' : 'Dualia',
    "slug": "dualia",
    // Projet EAS (expo.dev, organisation r-digital-instore) qui compile
    // l'appli mobile. Les deux environnements partagent ce projet.
    "owner": "r-digital-instore",
    "scheme": EST_PREPROD ? 'dualia-preprod' : 'dualia',
    "version": "1.0.1",
    "orientation": "portrait",
    "icon": "./assets/icon.png",
    "userInterfaceStyle": "light",
    "splash": {
      "image": "./assets/splash-icon.png",
      "resizeMode": "contain",
      "backgroundColor": "#F8F6F2"
    },
    "ios": {
      // iPad desactive pour la beta : l'app est en portrait seul, et Apple
      // exige toutes les orientations sur iPad (DUA-106).
      "supportsTablet": false,
      "bundleIdentifier": IDENTIFIANT,
      "infoPlist": {
        // Dualia n'utilise que le chiffrement standard (HTTPS) : evite la
        // question sur l'export de cryptographie a chaque envoi sur TestFlight.
        "ITSAppUsesNonExemptEncryption": false,
        // Requis pour que iOS lise les fichiers de "locales" ci-dessous.
        "CFBundleAllowMixedLocalizations": true,
        // Langue de repli de l'app (constants/i18n.ts), et non l'anglais
        // qu'Expo declare par defaut.
        "CFBundleDevelopmentRegion": "fr"
      }
    },
    "android": {
      "package": IDENTIFIANT,
      "adaptiveIcon": {
        "foregroundImage": "./assets/adaptive-icon.png",
        "backgroundColor": "#1C5A47"
      },
      "predictiveBackGestureEnabled": false
    },
    // Langues reellement prises en charge. Sans ces fichiers, l'App Store
    // n'annonce que l'anglais, et les demandes d'autorisation (photos,
    // appareil photo) s'affichent en francais partout.
    "locales": {
      "fr": "./assets/langues/fr.json",
      "en": "./assets/langues/en.json",
      "es": "./assets/langues/es.json",
      "pt-PT": "./assets/langues/pt-PT.json"
    },
    "web": {
      "output": "static"
    },
    "experiments": {
      "baseUrl": EST_PREPROD ? '/preprod' : ''
    },
    "extra": {
      "eas": {
        "projectId": "3b851b01-1806-483f-bcb5-21b9de9408c9"
      }
    },
    "plugins": [
      "expo-router",
      "expo-font",
      "expo-localization",
      [
        "expo-image-picker",
        {
          "photosPermission": "Dualia accède à vos photos pour joindre un ticket, un justificatif, un document, une photo de votre enfant ou un souvenir.",
          "cameraPermission": "Dualia utilise l'appareil photo pour scanner un ticket ou un justificatif.",
          // Le micro n'est jamais utilise : sans cette ligne, le plugin
          // injecte une demande d'autorisation en anglais, qu'Apple refuse
          // (DUA-100).
          "microphonePermission": false
        }
      ]
    ]
  },
};
