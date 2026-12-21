# AGENTS.md — Projet Cubi : de la maquette Figma au site WordPress

Contexte, décisions et état du projet, pour reprendre le travail sans tout réexpliquer.
À tenir à jour à chaque décision ou étape franchie (section « Journal » en bas).

## Le projet en bref

L'agence Cubi produit des sites WordPress + Elementor à partir d'un **thème maison** (Cubi) et de
maquettes **Figma**. Objectif : automatiser **en local, sans service tiers payant**, le passage de la
maquette finie au site, avec **n8n** comme orchestrateur.

Étapes d'un projet :

1. **Figma** : maquette finie (graphiste).
2. **CSS / variables** : `00-tokens.css` complété depuis les variables Figma + sprite d'icônes. → automatisé
3. **Elementor** : modèles de pages générés depuis l'auto-layout Figma. → automatisé
4. **Peaufinage** : à la main.

L'utilisateur écrit en **français** ; répondre en français, sans jargon inutile.

## Emplacements

| Quoi | Où |
| --- | --- |
| Dépôt de l'automatisation (celui-ci) | `<GitHub>/cubi-figma-sync` (`<GitHub>` = dossier des dépôts, ex. `Documents/GitHub`) |
| Thème Cubi (modèle) | `<GitHub>/inodia/theme/public/themes/inodia` |
| Doc du thème (classes, règles) | `themes/inodia/README.md` et `themes/inodia/assets/css/README.md` |
| Maquette modèle Figma (.fig) | `<GitHub>/inodia/theme/public/Interne - Base Wordpress.fig` |
| Données de travail d'un projet | `cubi-figma-sync/projets/<projet>/` (ignoré par git) |
| Guide de nommage pour le graphiste | `docs/convention-figma.md` |

Le thème est **regénéré pour chaque projet web** : son `00-tokens.css` est alors la référence du projet.

## Décisions validées par l'utilisateur (ne pas remettre en cause sans lui demander)

- **Outils** : n8n auto-hébergé (Docker), scripts Node ; **aucun service payant**. Figma plan **Enterprise** (API des variables disponible).
- **Pas de WordPress local** : l'étape Elementor produit des **modèles .json à importer**, contenu des pages seulement (ni header ni footer).
- **Elementor** : dernières versions + Pro + compte Elementor One ; **sections et colonnes classiques** (pas de conteneurs Flexbox).
- **Dans Elementor : AUCUN réglage de style, UNIQUEMENT des classes CSS** du thème. (Le thème retire de toute façon le CSS d'Elementor sur le site.)
- **Contenu fictif** : les textes de la maquette (déjà du faux texte) ; images = placeholder Elementor.
- **Variables : le CSS fait foi** pour la liste et les noms ; **Figma fournit les valeurs**, couleurs de survol/actif comprises. Une variable propre au projet va **toujours dans `00-tokens.css`** (bloc « Client-specific variables »). Une variable Figma inconnue du CSS n'est jamais ajoutée automatiquement : elle est listée pour décision.
- **Écarts Figma ↔ CSS** : listés et traités au fur et à mesure (statuts `traité` / `ignoré` conservés entre les lancements).
- **Génération Elementor unique** : si le procédé a déjà eu lieu pour un projet, on ne refait rien (fichier `elementor/.verrou`).
- **Pages générées** : uniquement les frames nommées **« Homepage… »**, et seulement les sections de leur calque **« Main »**. **Ignorer entièrement la page Figma mobile.**
- **Polices** : hors périmètre (l'équipe les gère).
- **Nommage des calques** : c'est le **graphiste** qui nomme ; les classes du thème s'écrivent **entre crochets** dans le nom du calque : `Section [fond fond-dark block]`.
- **Icônes** : exportées des composants Figma en **sprite** au format de `themes/inodia/assets/fonts/icons-sprite.svg`, utilisé par `assets/css/01-icons.css`.
- Ne pas committer sans demande explicite.

## Le thème Cubi : ce qu'il faut savoir

- CSS sans build, découpé par **couches** (`@layer`) : `init → third-party → variables → reset → core → structure → components → utility → project`. Un fichier par couche dans `assets/css/` (`00-tokens.css` … `14-project.css`), chargés par `loadStylesheet()` dans `functions.php`.
- **`00-tokens.css`** : ~70 variables. Couleurs en **OKLCH**, mode clair/sombre avec **`light-dark()`**. Tailles fluides en **`clamp()` entre 320 et 1600 px** de viewport (formule : `fluid(mobile, desktop)` dans `src/convert.mjs`, ex. 40→96 px = `clamp(2.5rem, 1.625rem + 4.375vi, 6rem)`). Certaines variables sont **dérivées** (`var(…)`, `oklch(from …)`) : ne jamais les écraser.
- Classes « métier » en français : `fond` + `fond-light|fond-dark|fond-alt`, `block`, `full`, `supp`, `clair`, `fonce`, `center`, `bouton` + `bouton-primary|secondary|dark` + `bouton-contour|bouton-link|bouton-icon`, `boutons`, `sur-titre`, `text-big`, `text-small`, `h1`…`h4`, `container-small`… Classes `ino-` pour les gabarits PHP. Détail : README du thème.
- Le thème détecte seul beaucoup de choses (sections texte + image, espacements, boutons d'envoi).
- Icônes : `<i class="inodia-icons icon-arrow_down"></i>` ; chaque classe est un `:before` masqué par `url("../fonts/icons-sprite.svg#arrow-down")`.
- Incohérences connues de la doc du thème : le README racine oublie la couche `project` dans l'ordre des couches.

## La maquette Figma modèle (« Interne - Base Wordpress »)

- **Collections de variables** : `Primitives Colors` (modes *Light mode / Dark mode*), `Primitives Values` (échelle de tailles), `Design Tokens` (1 mode « Value », alias vers les primitives, **Code syntax › Web = `var(--nom-css)`**), `Responsive` (*Desktop / Mobile*), `Content` (textes). Les modes clair/sombre et desktop/mobile se **résolvent à travers les alias**.
- Plusieurs tokens partagent volontairement un Code syntax (`Text-Primary`, `Bg-Primary` → `--primary-color`).
- **Text Styles** : `H1`…`H4`, `p`, `Text big`, `small`, `Sur titre`, `strong` + styles de composants ; tailles **liées aux variables Responsive**.
- **Pages** : `✏️ Design > Pages (Supprimer celles non utiles) > Homepage` ; structure : `Homepage > Header + Main > [Header (instance), Main] + Footer`. `Main > Section > Container (horizontal) > Texte | Image > Titre, Boutons > Button`.
- **Composant Button** : `Type=Default|Icon|Link` → instance imbriquée `Base/Default Button States` (`Color=Primary|Secondary|Dark`, `Style=Filled|Stroke`, `State`) → libellé texte.
- **Icônes** : page `💎 Components`, bloc `UI/Icons`, frames `Base/Icon Set/Default | Prestashop | Design System` ; un composant (24×24) par icône contenant un vecteur. Noms Figma en `snake_case`. **Figma dicte les règles** (décision utilisateur) : chaque icône a un nom ou un id, `01-icons.css` est 100 % fonction de Figma → sprite et CSS régénérés en entier, **pas d'alias, pas de reprise de l'ancien sprite** (`profile` reste `icon-profile`, `send`/`bookmark` disparaissent s'ils ne sont pas dans Figma). Exception : **`.owl-prev` / `.owl-next` toujours présents** dans 01-icons.css (hooks `always` sur `arrow_left` / `arrow_right`). Les autres branchements du thème (moovegdpr, bouton-icon, bouton-download, details, swiper, calendar 1em, utilitaire icon-end) sont dans `config/icons.json`.
- Erreurs relevées dans le modèle (à faire corriger par le graphiste) : `Text-Info-Alert` a le Code syntax de success ; faute `--outine-color` ; `--wrapper-size-medium` vs `--wrapper-size-middle` dans le CSS ; `Form-Width` incohérent (640 vs 800 px) ; 19 variables distantes d'autres bibliothèques ; plusieurs variables sans Code syntax.

## Architecture du dépôt

```
docker-compose.yml     n8n local (127.0.0.1:5678), monte ./ en /app (lecture seule), ./projets, PROJECTS_DIR en /projects
.env                   PROJECTS_DIR (dossier des projets web), N8N_VERSION
n8n/workflows/         01-tokens.json, 02-elementor.json, 03-icones.json (formulaires n8n)
src/cli.mjs            commandes : init, fig, tokens, elementor, icon-ids, icons
src/convert.mjs        sRGB→OKLCH, px→rem, clamp(), comparaison tolérante
src/css-tokens.mjs     lecture / remplacement des variables CSS sans toucher au reste
src/figma.mjs          lecture des variables (API) et Text Styles
src/sync-tokens.mjs    correspondances, valeurs, doublons/conflits, écarts, rapport
src/elementor.mjs      arbre Figma → modèle Elementor (sections/colonnes/widgets + classes)
src/icons.mjs          géométrie des icônes → sprite + 01-icons.css complet + scan des classes icon-* du thème + aperçu
src/fig-file.mjs       lecture d'un .fig (Kiwi) → mêmes JSON que l'API (variables, arbre, géométrie)
config/mapping.json    tokens : modes, collections ignorées, alias, lecture seule, largeurs desktop seules, Text Styles
config/elementor.json  pages, Text Styles → widgets, variantes Button → classes
config/icons.json      jeux d'icônes, noms génériques, hooks (branchements du thème, owl always), utilities, ignoreClasses
test/                  node --test (tokens, elementor, icons)
```

Deux sources pour les mêmes données :

- **API Figma (voie normale, n8n)** : `/variables/local` → `figma-variables.json` ; `/files/:key` → `figma-file.json` ; `/nodes?ids=…&geometry=paths` → `figma-icons.json`. Jeton dans l'identifiant n8n « Figma » (Header Auth `X-Figma-Token`), jamais dans le code.
- **Fichier .fig (hors ligne)** : `node src/cli.mjs fig --projet X --fig chemin.fig` écrit les trois JSON. Format non documenté (ZIP → `canvas.fig` « fig-kiwi » : schéma Kiwi deflate + données **zstd** → `fzstd` en dépendance optionnelle si Node < 22.15). Tracés : blob = commande sur 1 octet (0 Z, 1 M, 2 L, 3 Q, 4 C) + float32 LE.

## Commandes

```sh
npm test
docker compose up -d                 # n8n sur http://localhost:5678 (Docker Desktop doit tourner)
npm run n8n:import                   # importer les workflows (depuis PowerShell : Git Bash déforme /app)
node src/cli.mjs fig       --projet base-wordpress --fig "../inodia/theme/public/Interne - Base Wordpress.fig"
node src/cli.mjs tokens    --projet base-wordpress --tokens "../inodia/theme/public/themes/inodia/assets/css/00-tokens.css"
node src/cli.mjs elementor --projet base-wordpress
node src/cli.mjs icons     --projet base-wordpress --css "../inodia/theme/public/themes/inodia/assets/css/01-icons.css"
```

Sorties dans `projets/<projet>/` : `00-tokens.css`, `ecarts.md/.json`, `elementor/*.json + rapport.md (+ .verrou)`, `icons/icons-sprite.svg + 01-icons.css + icones.md + apercu.html`. **Les fichiers du thème ne sont jamais modifiés directement** : l'utilisateur copie les résultats après relecture.

## Pièges connus

- Docker Desktop est souvent arrêté : vérifier avant d'utiliser n8n. Python n'est pas installé. Node 22.12 (pas de zstd natif). Chrome est installé (capture headless possible pour vérifier un rendu).
- Le nœud n8n « Execute Command » est désactivé par défaut depuis n8n 2 : réactivé par `NODES_EXCLUDE=[]` dans docker-compose. n8n installé : 3.6.x.
- `PROJECTS_DIR` (.env) est le seul dossier de l'hôte visible par n8n (/projects) : le .fig et le 00-tokens.css doivent s'y trouver.
- Workflows n8n non encore testés de bout en bout avec un vrai jeton Figma ; import des modèles Elementor non encore testé dans un vrai WordPress (clés utilisées : `css_classes` pour sections/colonnes, `_css_classes` pour widgets, `_column_size`).
- Les réponses de l'API diffèrent un peu du .fig : garder les deux chemins équivalents (les tests couvrent le format API).

## Journal

- **2026-12-20** : analyse du thème et des README ; décisions de cadrage ; dépôt créé ; étape tokens + rapport d'écarts ; n8n en Docker.
- **2026-12-21** : lecture du .fig modèle ; script tokens affiné (modes via alias, doublons/conflits, dérivées, variables distantes, noms proches, graisses) ; lecture .fig intégrée ; générateur Elementor (Homepage, sections de Main, classes entre crochets, verrou) ; guide graphiste ; sprite d'icônes (45 icônes depuis Figma, aperçu vérifié visuellement) ; ce fichier. Puis : **Figma fait foi pour les icônes** (alias et reprise supprimés, 01-icons.css régénéré en entier, owl toujours présents, scan du thème → `icon-send` orpheline).
- **2026-12-21 (suite)** : le droit « Variables » du jeton Figma exige un siège Full dans une organisation Enterprise (absent chez l'utilisateur → 403). Workflow 01 : champ facultatif **« Fichier .fig »** ; s'il est rempli, un aiguillage lance `cli.mjs fig` au lieu des appels API. Les chemins .fig sont relatifs à `PROJECTS_DIR` comme 00-tokens.css. Le Node du conteneur n8n (v26) décompresse le zstd nativement. Même champ et même aiguillage ajoutés au workflow 03 (icônes). Correctif : le thème n'est parcouru (classes icon-*) que si 01-icons.css est dans …/assets/css/ (ou via --theme) ; avant, un 01-icons.css à la racine de PROJECTS_DIR faisait parcourir tout le conteneur (EACCES → « Forbidden by access permissions » dans n8n).
- **2026-12-21 (fin)** : nettoyage avant publication GitHub (chemins personnels retirés). Renommage : le nom du projet devient **Cubi** dans les textes, le dépôt **cubi-figma-sync**. Restent volontairement inchangés les noms techniques du thème (`.inodia-icons`, `--inodia-icon-width`, ids `inodia_icon_…` du sprite) et les dossiers réels (`inodia/theme`, `themes/inodia`). Données n8n copiées dans le volume `cubi-figma-sync_n8n_data` (Docker nomme le volume d'après le dossier).
- **À faire** : tester les workflows n8n avec un vrai jeton ; tester l'import Elementor ; faire corriger les erreurs du Figma modèle ; décider des variables Figma absentes du CSS (`--border-radius-small`, `--surtitre-font-size`, `--primary-contrast-color`…) ; ajouter `send` dans Figma (utilisée par `pre-footer.twig`) ou modifier le thème.
