# LTC Pointage Lots

Appli web d'inventaire : on importe la liste Excel des lots attendus, puis on pointe les lots présents au scanner de codes-barres, au clavier ou en touchant la ligne dans le tableau. L'appli exporte le résultat en Excel.

- Site : https://rottweilert.github.io/LTC-Pointage-Lots/ (GitHub Pages, mis à jour à chaque modification de la branche `main`). Installable sur téléphone et tablette (« Ajouter à l'écran d'accueil »).
- Données partagées : Firebase Firestore (projet `ltc-pointage-lots-4bfa7`). Tous les appareils voient le même inventaire en direct ; hors ligne, les actions sont gardées sur l'appareil et envoyées au retour du réseau.
- La configuration Firebase est dans `src/app.src.html` (`FIREBASE_CONFIG`). Si des inventaires avaient été commencés sur un appareil avant le branchement, un bouton propose de les envoyer vers la base.
- `firestore.rules` : règles d'accès à coller dans Firebase → Firestore Database → Règles.
- **Volume bip scanner** (lien dans la case « Saisie manuelle / scanner ») : les 3 pages du guide Datalogic QM2400 / socle BC2030 (codes de programmation des deux bips) en onglets, chaque page affichée en entier ; PDF d'origine dans `guide-scanner/`.
- **Code d'accès** : l'appli s'ouvre sur un écran de code, demandé une fois par appareil (« Options… » → « Verrouiller cet appareil » pour le redemander). Le code est le mot de passe du compte Firebase unique `pointage@ltc-pointage-lots.app` (Authentication → Utilisateurs ; changer le code = changer ce mot de passe). Les règles n'autorisent la base qu'aux appareils connectés. Le même code doit être enregistré dans le secret GitHub `POINTAGE_CODE` pour la sauvegarde de nuit.

## Utilisation

1. Ouvrir le site dans **Chrome** ou **Edge**.
2. « Importer Excel / CSV » : choisir le fichier, la colonne des numéros de lots, éventuellement un **deuxième numéro pour pointer** (ex. code-barres à 6 chiffres + n° de lot à 5 chiffres, détecté automatiquement), et les autres colonnes à garder (affichées dans le tableau et reprises dans l'export ; le choix est proposé à nouveau au prochain import).
   Avec deux colonnes de numéros, un lot se pointe par l'un ou l'autre ; si un même numéro existe dans les deux colonnes pour des lots différents, l'appli demande laquelle.
3. Scanner les codes-barres ou taper un numéro dans la case « Saisie manuelle / scanner » : le lot est pointé tout de suite (zéros initiaux tolérés). Dans le tableau, **toucher une ligne la coche ou la décoche**. « ↺ Annuler la dernière action » défait le dernier pointage.
   **Filtre par format** (au-dessus du tableau) : n'afficher qu'un `packaging_name` (Single lot, SF, album…), avec le nombre de lots et de lots à pointer ; il se combine avec Tous / Non pointés / Pointés et reste retenu pour chaque liste.
   Le tableau affiche toutes les colonnes gardées (n° de lot, 2e numéro, statut, heure, puis les autres) ; s'il y en a beaucoup, il défile sur le côté et le n° de lot reste visible.
4. « Gérer les ventes » (en haut) : supprimer une ou plusieurs listes déjà traitées, ou toutes (« Cocher les clôturées », « Tout cocher »), avec confirmation.
5. « Exporter Excel » à tout moment : 4 feuilles (inventaire complet, lots manquants, anomalies, historique). Lignes **vertes** = lots pointés, **rouges** = non pointés (ou manquants à la clôture), orange = anomalies ; filtres activés et ligne de titres figée. L'export est fabriqué par `src/xlsx-writer.js` et fonctionne hors ligne.

### Pointage par format (séances)

- **Ventes** : chaque listing importé est une vente indépendante (nom, date facultative, archivage dans « Gérer les ventes »). Un même numéro peut exister dans deux ventes : les scans vont toujours à la vente ouverte.
- **Import** : choix des colonnes n° de lot, 2e numéro, format et quantité (détectées automatiquement) ; rapport de contrôle (doublons, numéros manquants ou non numériques, formats ou quantités manquants) sans bloquer l'import. « Importer dans : Mettre à jour « … » » compare avec la vente existante (nouveaux, modifiés, absents) et applique sans dupliquer ni toucher aux pointages, corrections et historique.
- **Formats** : détectés dans le fichier, jamais codés en dur ; « Album », « ALBUM », « albums » = un seul format. Le tableau « Pointage par format » donne lots, unités, pointés, restants, anomalies et progression ; toucher un format démarre ou reprend sa séance.
- **Quantité** : simple information. Un scan suffit pour qu'un lot soit complet ; les unités attendues et pointées sont totalisées.
- **Scan pendant une séance** : vert = reconnu et conforme ; ambre = lot reconnu mais d'un autre format (choix : 1 c'est bien ce format → corrigé et pointé, 2 garder le format d'origine → pointé, écart à vérifier, 3 mettre en attente, 4 annuler ; scanner un autre lot met le précédent en attente) ; rouge = lot inconnu ou deux numéros de lots différents ; gris (cadre clair) = déjà pointé (aucun double comptage). Sons distincts, désactivables dans Options.
- **Deux numéros** : un scan d'un seul numéro retrouve le lot et affiche l'autre (indiqué « non lu ») ; « 40000 165903 » (numéro + 2e numéro) vérifie qu'ils désignent le même lot.
- **Format d'origine / format opérationnel** : le fichier n'est jamais modifié ; la correction est enregistrée à part (`pt_etat.f`), avec motif, date et appareil dans l'historique. Fiche d'un lot : toucher sa cellule de format (détail, historique, correction manuelle, retour au format d'origine).
- **Historique** : chaque opération a un bouton « Annuler » (retour à l'état d'avant cette opération précise) et chaque annulation un bouton « Rétablir » (l'annulation est annulée : l'opération retrouve son effet, format et décision compris). Avertissement si une opération plus récente touche les mêmes lots. « Historique complet » liste tout.
- **Anomalies de pointage** : liste filtrable (type, statut, format) avec décisions ; les anomalies traitées restent consultables jusqu'à leur suppression (« Supprimer » sur une ligne, « Supprimer toutes les anomalies traitées » ou « Supprimer les … affichées », avec confirmation ; définitif).
- **Export** : toute la vente ou le format en cours ; feuilles Inventaire complet, Lots restants, Anomalies, Corrections de format, Historique, Étiquettes à remplacer (format d'origine, format opérationnel, quantités, statut, anomalie, résolution, dates).

### Scans croisés et étiquettes à remplacer

- **Séances tracées** : chaque séance de format a un identifiant ; chaque scan est un événement distinct du journal (vente, lot, deux numéros, séance, date, format du listing, format confirmé, résultat). Aucun scan n'écrase le précédent.
- **Correction informatique ≠ remplacement physique** : confirmer « c'est un SF » corrige le format opérationnel (origine gardée) et met le lot dans « Étiquettes à remplacer ». Il n'en sort que par « Confirmer le remplacement de l'étiquette » (date, appareil ; annulable dans l'historique). L'état de l'étiquette est stocké à part (`pt_etat.e`).
- **Rescan dans une autre séance** : un lot identifié SF puis rescanné pendant les Single lots déclenche l'alerte « LOT IDENTIFIÉ COMME SF — ÉTIQUETTE À REMPLACER » (historique, format, observation, étiquette remplacée, reporter). Un lot mis en attente pendant les SF déclenche « LOT DÉJÀ SCANNÉ PENDANT LES SF » : il n'est jamais résolu automatiquement. Une seule anomalie active par lot ; le lot n'est compté qu'une fois.
- **Étiquettes à remplacer** (tuile du tableau de bord, panneau latéral) : filtres vente, statut (à remplacer / à vérifier / remplacées), format Excel, format réel, séance de détection, date, recherche par n° ; confirmation une par une ou groupée ; export Excel ; impression.
- **Bilan des séances** : à la sortie d'une séance, puis à tout moment (« Bilan ») : scans, lots uniques, conformes, hors catégorie, anomalies confirmées / à vérifier, étiquettes à remplacer, et la liste des lots scannés dans la séance mais enregistrés dans une autre catégorie.
- Aucune migration : les ventes existantes sont lues telles quelles (les corrections de format déjà faites apparaissent dans « Étiquettes à remplacer »). Règles Firebase inchangées.
- Tests : `node tests/formats.test.js` (règles : scénarios 1 à 10).

### Plusieurs ventes et lots venus d'une autre vente

- **Ventes** : nom, **référence** et date (facultatives) à l'import ; modifiables dans « Gérer les ventes » → « Modifier ». La date classe chaque vente en antérieure, du jour ou à venir (par rapport à aujourd'hui).
- **Bandeau « Vente en cours »** au-dessus de la case de scan : nom, réf., date, lots, pointés, restants, %, anomalies ; « Changer de vente » (recherche par nom, réf. ou date). Chaque vente garde son pointage.
- **Reconnaissance croisée** : les listings de toutes les ventes enregistrées sont indexés en mémoire à l'ouverture (lecture seule ; seules les ventes nouvelles ou réimportées sont relues). Au scan :
  1. lot de la vente en cours → pointé normalement (vert) ;
  2. lot d'une autre vente → alerte orange « LOT APPARTENANT À UNE AUTRE VENTE » : vente, réf., date, antérieure / à venir, n° de lot et 2e numéro, format, désignation (colonne « Désignation / Description… » si elle existe) ;
  3. lot inconnu partout → rouge ;
  4. numéro présent dans plusieurs ventes → toutes sont listées, aucune n'est choisie.
  Un lot d'une autre vente n'est **jamais** pointé, ni ici ni dans l'autre vente ; il est noté dans les anomalies (« Lot d'une vente antérieure / à venir », « Lot présent dans plusieurs ventes », « Lot d'une autre vente »), sans doublon s'il est rescanné.
- **Numéro exact** : l'écriture scannée est cherchée telle quelle (zéros initiaux compris) ; la même valeur écrite autrement n'est utilisée que si aucune écriture exacte n'existe, et c'est signalé. Si la vente en cours ne contient le numéro qu'avec une autre écriture alors qu'une autre vente le contient tel quel, rien n'est pointé. Les ventes sont reconnues par leur colonne de n° de lot et leur colonne « 2e numéro » choisies à l'import.
- **Anomalies** : filtre par type (dont les catégories ci-dessus) et « Exporter Excel » de la liste affichée (vente correspondante, réf., date, antérieure / à venir, désignation).

### Contrôle de l'ordre des lots

- Au-dessus de la case de scan : **Contrôle de l'ordre** (sans contrôle, ordre croissant, ordre décroissant) et **Numéro de référence** (le n° de lot ou le 2e numéro, affichés avec leur nombre de chiffres, ex. « 5 chiffres · lot_number », « 6 chiffres · idlot »). Réglages gardés par vente sur l'appareil, combinables avec les séances par format.
- À chaque lot **nouvellement pointé par un scan**, son numéro (comparé en nombre) est comparé au lot pointé juste avant ; les sauts sont normaux. Le premier lot sert de référence ; la référence repart de zéro à chaque nouvelle séance, changement de format ou de réglage, ou avec « Repartir de zéro ».
- Hors ordre : **le lot reste pointé** (compteurs à jour) et rien ne s'affiche sous le scan : le lot s'ajoute en tête de la liste **« ⚠ Hors ordre »** sur le côté, sous « Dernier pointage » (n° du lot, lot précédent, heure, ordre attendu). Aucune fenêtre, rien à valider : on continue de scanner. « ✓ » retire un lot de la liste une fois son classement vérifié ; « Tout voir » ouvre les anomalies informatives. Le statut « Présent » du lot est marqué ⚠ dans le tableau ; l'anomalie « Lot hors ordre » ne compte pas dans les anomalies ouvertes. Annuler le pointage le retire aussi de la liste et remet la référence précédente.
- Doublons, lots inconnus, lots d'une autre vente et décisions prises depuis les listes ne sont pas comparés. L'ordre des lots dans la base n'est jamais modifié.

### Saisies au clavier possibles

| Exemple | Effet |
| --- | --- |
| `20076` ou `111376` (scan) | Pointe le lot |
| `20054 à 20069`, `du 20054 au 20069` | Pointe tous les lots attendus de la plage |
| `20200 à 20250 sauf 20225` | Plage avec exclusion |
| `20054 à 20069 puis 20076` | Plusieurs éléments à la suite |
| `retire 20125`, `retire 20200 à 20220` | Dépointe |
| `annule` | Annule la dernière action faite sur cet appareil |

Une plage de plus de 400 lots demande une confirmation.

## Base Firebase

| Collection | Contenu |
| --- | --- |
| `pt_inventaires` | Un document par inventaire : nom, colonnes du fichier, colonne des lots, clôture |
| `pt_lignes` | Le fichier importé, par tranches de 500 lignes (`{inv}_{n°}`) |
| `pt_etat` | Le pointage, par tranches de 500 : `t.{ligne}` = heure du pointage |
| `pt_journal` | Historique des opérations, avec de quoi les annuler |
| `pt_anomalies` | Numéros absents de la liste, commandes ambiguës ou non comprises |

Pointer une plage ne coûte qu'une écriture par tranche touchée : un inventaire de 3 000 lots reste largement dans l'offre gratuite de Firebase.

## Sauvegardes (onglet Actions)

- **Sauvegarde de la base** : chaque nuit, copie chiffrée de toute la base dans `sauvegarde/base.json.enc` (secret du dépôt `SAUVEGARDE_CLE` requis).
- **Vérifier la sauvegarde** : test sans risque (lecture seule, rien n'est écrit) : déchiffre la sauvegarde, contrôle qu'elle est complète et restaurable, vérifie la cohérence des ventes, la compare à la base actuelle et vérifie que la base est fermée au public. Le résumé n'affiche que des nombres. Champ facultatif : un commit précis de sauvegarde à vérifier.
- **Restaurer la base** : remet une sauvegarde dans Firebase (taper RESTAURER pour confirmer).
- **Tests des commandes** : lancés à chaque modification.

## Développement

- `src/parser.js` : compréhension des saisies (numéros, plages, exclusions, ambiguïtés).
- `src/data-layer.js` : enregistrement (Firebase ou appareil) et synchronisation en direct.
- `src/app.src.html` : interface. **Modifier ces fichiers, puis lancer `node build.js`** pour reconstruire `index.html`.
- `node tests/test.js` : tests du moteur de commandes. `tests/fake-firebase.js` : faux Firebase pour tester dans un navigateur sans connexion.
- `sw.js` : mode hors ligne (page, icônes et bibliothèques gardées sur l'appareil). Changer `CACHE` pour forcer une mise à jour.
- Charte graphique LTC « rouge et noir » : les couleurs, polices, rayons et espacements viennent de `jetons-ltc.css` (intégré à `index.html` par `node build.js`), **identique** dans LTC-Jumeau-Numerique, LTC-Pointage-Lots et LTC-Traitement-Images (`docs/`). Pour changer une valeur, modifier les trois copies ensemble. Un petit bouton rond en haut de l'écran permet de revenir à l'ancienne charte (copie exacte, dans `src/charte-ancienne.css`, intégrée elle aussi par `node build.js`) ; le choix est gardé sur l'appareil (localStorage), jamais dans la base. Un nouveau composant doit avoir son style dans les deux feuilles.
