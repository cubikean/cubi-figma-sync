# cubi-figma-sync

Automatisation locale, sans service payant, du passage d'une maquette Figma au thème Cubi :

1. **Figma** : maquette finie, variables et Text Styles alignés sur le thème.
2. **CSS** : synchronisation des variables Figma avec `00-tokens.css` + liste des écarts ; sprite d'icônes + `01-icons.css`. ✅ disponible
3. **Elementor** : génération de modèles de page à importer (sections/colonnes classiques, classes CSS uniquement). ✅ disponible
4. **Peaufinage** : à la main.

L'orchestration se fait dans **n8n**, lancé en local avec Docker. La logique est dans des scripts Node (`src/`), testés et appelés par n8n. Contexte et décisions du projet : [AGENTS.md](AGENTS.md).

## Installation (une fois)

1. Démarrer **Docker Desktop**.
2. Copier `.env.example` en `.env` et vérifier `PROJECTS_DIR` (le dossier qui contient les projets web).
3. Lancer n8n : `docker compose up -d`, puis ouvrir http://localhost:5678 et créer le compte local.
4. Importer les workflows : `npm run n8n:import` (ou *Import from file* dans n8n).
5. Créer l'identifiant Figma dans n8n : *Credentials › New › Header Auth*, nommé **Figma**
   - Name : `X-Figma-Token`
   - Value : un jeton personnel Figma (*Settings › Security › Personal access tokens*) avec les droits **File content (lecture)** et **Variables (lecture)**.
   - Le droit **Variables** n'apparaît que pour un compte avec un **siège complet (Full seat) dans une organisation Enterprise**. Sans lui, l'API refuse les variables (erreur 403) : utiliser le champ **Fichier .fig** du formulaire.
6. Dans les workflows **01** et **03**, sélectionner l'identifiant *Figma* sur les nœuds « Figma : … », enregistrer.

## Étape 2 : synchroniser les tokens

Dans le workflow, ouvrir le **Formulaire** (URL de test ou de production) et renseigner :

| Champ | Exemple |
| --- | --- |
| Projet | `clinique-veterinaire` |
| Fichier Figma | l'URL du fichier, ou sa clé (inutile si un .fig est donné) |
| Fichier .fig | facultatif. Chemin relatif à `PROJECTS_DIR` (ou chemin complet) d'une copie locale de la maquette (*Fichier › Enregistrer une copie locale*). S'il est renseigné, il **remplace l'API Figma** (aucun jeton nécessaire). Le .fig doit se trouver dans `PROJECTS_DIR`. |
| 00-tokens.css | chemin relatif à `PROJECTS_DIR` (ou chemin complet) : `mon-projet/theme/public/themes/inodia/assets/css/00-tokens.css` |

Résultat dans `projets/<projet>/` :

| Fichier | Contenu |
| --- | --- |
| `00-tokens.css` | la référence du projet avec les valeurs Figma. **Le fichier du projet n'est jamais modifié** : copier celui-ci à la place après relecture. |
| `ecarts.md` | rapport lisible des écarts Figma ↔ CSS |
| `ecarts.json` | les mêmes écarts avec leur `statut` |
| `figma-*.json` | réponses brutes de l'API Figma (réutilisées par l'étape Elementor) |

### Sans jeton : depuis un fichier .fig

Dans Figma, *Fichier › Enregistrer une copie locale* produit un `.fig`. Dans n8n, il suffit de renseigner le champ **Fichier .fig** du formulaire. En ligne de commande, la commande suivante en extrait les variables et les Text Styles, puis on lance la synchronisation comme d'habitude :

```sh
npm install        # une fois : décompresseur zstd (inutile avec Node ≥ 22.15)
node src/cli.mjs fig    --projet mon-projet --fig "chemin/vers/Maquette.fig"
node src/cli.mjs tokens --projet mon-projet --tokens "chemin/vers/00-tokens.css"
```

Le format `.fig` n'est pas documenté par Figma et peut changer : l'API (workflow n8n) reste la voie de référence.

### Règles appliquées

- **Le CSS fait foi pour la liste et les noms** des variables ; Figma fournit les **valeurs** (survol et actif compris).
- Modes **Light / Dark** → `light-dark(clair, sombre)`. Modes **Desktop / Mobile** → `clamp()` fluide entre 320 et 1600 px, même formule que le thème. Couleurs converties en OKLCH, tailles en rem.
- **Text Styles** (pas de mode mobile) : la taille desktop vient de Figma, la taille mobile est reprise du CSS. Pour l'éviter, lier la taille du style à une variable Desktop/Mobile.
- Une variable Figma inconnue du CSS n'est **jamais ajoutée automatiquement** : le rapport donne la ligne CSS prête à coller dans le bloc « Client-specific variables ».
- Les polices (`--font-*`) sont en lecture seule ; les graisses saisies en texte (« Light », « Bold »…) sont converties (300, 700…).
- Les variables **dérivées** dans le CSS (`var(…)`, `oklch(from …)`) ne sont jamais écrasées : la valeur Figma est seulement indiquée.
- Plusieurs variables Figma peuvent avoir le même *Code syntax* (`Text-Primary`, `Bg-Primary`… → `--primary-color`) : la plus complète (avec modes) est retenue ; si leurs valeurs diffèrent, un **conflit** est signalé.
- Ignorées : les collections de primitives et de contenus, le Design System, les variables distantes (autres bibliothèques) ; voir `"figma"` dans `config/mapping.json`.
- Largeurs (`--wrapper-size*`, `--sidebar-width`, `--form-width`) : valeur desktop seule, le mobile est géré par le thème (`--wrapper-size-mobile`).

### Correspondance des noms Figma → CSS (par ordre de priorité)

1. Alias déclaré dans `config/mapping.json` (ou `projets/<projet>/mapping.json` pour un seul projet) : `"aliases": { "Couleurs/Vert": "--primary-color" }`.
2. **Code syntax › Web** de la variable dans Figma : `var(--primary-color)`. **C'est la méthode recommandée** : le graphiste la renseigne une fois dans le fichier modèle.
3. Nom identique : `spacing/md` → `--spacing-md`.
4. Nom approchant (`Couleurs/Secondary` → `--secondary-color`) : appliqué mais signalé « à vérifier ».

### Traiter les écarts au fur et à mesure

La synchronisation peut être relancée autant de fois que nécessaire. Pour classer un écart, passer son `statut` à `traité` ou `ignoré` dans `ecarts.json` (un champ `commentaire` peut être ajouté) : la décision est conservée aux lancements suivants.

## Étape 3 : générer les modèles Elementor

Après le workflow 01 (qui a téléchargé la maquette), lancer le workflow **02 · Figma → modèles Elementor** avec le même nom de projet, ou en ligne de commande : `node src/cli.mjs elementor --projet mon-projet`.

- Pages converties : les frames **« Homepage… »** (hors page Figma *mobile*), seulement les sections de leur calque **« Main »**.
- Résultat dans `projets/<projet>/elementor/` : un `.json` par page à importer dans WordPress (*Modèles › Importer*), et `rapport.md` (structure générée + points d'attention).
- **Une seule génération par projet** : un fichier `elementor/.verrou` empêche toute régénération (le supprimer pour forcer).
- Règles de conversion et nommage attendu des calques : **[docs/convention-figma.md](docs/convention-figma.md)** (à transmettre au graphiste). Réglages : `config/elementor.json`.

## Sprite d'icônes

Lancer **03 · Figma → sprite d'icônes** (projet, fichier Figma **ou** fichier .fig, chemin de `01-icons.css`). Avec l'API, le lancer après le workflow 01 ; avec un .fig, il est autonome. En ligne de commande :

```sh
node src/cli.mjs icons --projet mon-projet --css "chemin/vers/assets/css/01-icons.css"
```

- Source : chaque composant des frames **« Base/Icon Set… »** (page *💎 Components*, bloc *UI/Icons*) est une icône.
- **Figma fait foi** : le sprite et `01-icons.css` sont **régénérés en entier** à partir des icônes Figma. Pas d'alias, rien n'est repris de l'ancien sprite ; une icône absente de Figma disparaît (signalée dans l'inventaire).
- Résultat dans `projets/<projet>/icons/` : `icons-sprite.svg` (→ `assets/fonts/`), `01-icons.css` (→ `assets/css/`, à remplacer en entier), `icones.md` (inventaire) et `apercu.html` (aperçu visuel).
- Format du thème : un `<symbol id="inodia_icon_arrow_down">` par icône, cadré au plus juste, puis des `<view id="arrow-down">` empilées (écart de 2) ciblées par `mask: url("../fonts/icons-sprite.svg#arrow-down")`.
- Noms : le nom du composant Figma (ou, à défaut, son id signalé dans l'inventaire) donne tout : `arrow_down` → view `arrow-down`, classes `icon-arrow_down` / `icon-arrow-down`. Un nom générique (`Vector 3`, `Frame`…) est ignoré et signalé ; un nom hors `snake_case` est converti et signalé.
- Branchements du thème : `hooks` de `config/icons.json` ajoutent des sélecteurs à la règle d'une icône (`cross` + `.moovegdpr-arrow-close`, `play` + `.bouton-icon`, `download` + `.bouton-download`, `arrow_up/down` + `<details>`, `calendar` à `1em`). `arrow_left` / `arrow_right` portent `.owl-prev` / `.owl-next` (et les flèches swiper) avec `always: true` : ces règles sont **toujours écrites**, même si l'icône manque dans Figma (avertissement). `utilities` : `.icon-end`.
- Avec `--css` (ou `--theme`), le thème est parcouru (twig, css, php, js) : toute classe `icon-*` utilisée sans icône Figma est signalée (`ignoreClasses` : `end`, `collapse`, qui ne sont pas des icônes).

## Développement

```sh
npm test                                  # tests (Node ≥ 20)
node src/cli.mjs tokens --projet essai --tokens chemin/vers/00-tokens.css   # sans n8n
```

| Fichier | Rôle |
| --- | --- |
| `src/convert.mjs` | sRGB → OKLCH, px → rem, `clamp()` |
| `src/css-tokens.mjs` | lecture / remplacement des variables de 00-tokens.css |
| `src/figma.mjs` | lecture des variables et Text Styles de l'API Figma |
| `src/fig-file.mjs` | lecture d'un fichier .fig (alternative hors ligne à l'API) |
| `src/sync-tokens.mjs` | correspondances, valeurs, écarts, rapport |
| `src/elementor.mjs` | arbre Figma → modèles Elementor |
| `src/icons.mjs` | géométrie des icônes → sprite + règles CSS |
| `src/cli.mjs` | commandes appelées par n8n |
| `config/mapping.json` | modes, alias, Text Styles → variables, lecture seule |
| `config/elementor.json` | pages, Text Styles → widgets, variantes de boutons → classes |
| `config/icons.json` | jeux d'icônes, noms génériques, branchements du thème (hooks, owl toujours présents), utilitaires, classes ignorées |
| `n8n/workflows/` | workflows à importer dans n8n |
