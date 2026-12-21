# Préparer une maquette Figma pour l'intégration automatique

Ce guide s'adresse au graphiste. Une maquette qui le respecte est convertie automatiquement en variables CSS (`00-tokens.css`) et en modèles Elementor. Ce qui n'est pas reconnu n'est pas perdu : c'est signalé dans un rapport et fait à la main.

## 1. Variables

- Chaque variable utile au site (couleur, taille de texte, espacement, arrondi, largeur) a son **Code syntax › Web** renseigné avec le nom CSS du thème : `var(--primary-color)`, `var(--spacing-md)`…
- Plusieurs variables peuvent avoir le même Code syntax (`Text-Primary`, `Bg-Primary` → `var(--primary-color)`), à condition d'avoir **la même valeur**.
- Couleurs : modes **Light / Dark**. Tailles qui changent sur mobile : modes **Desktop / Mobile**.
- Les tailles des Text Styles sont **liées à une variable** Responsive (sinon la taille mobile ne peut pas être connue).
- Les primitives (palette, échelle de tailles) n'ont pas de Code syntax : elles ne sont pas exportées telles quelles.

## 2. Pages

Seules les frames nommées **« Homepage… »** de la page Figma *✏️ Design* sont converties (la page *Design - Mobile* est ignorée), et seulement le contenu de leur calque **« Main »** : le header et le footer sont gérés par le thème.

```
Homepage
└── Header + Main
    ├── Header            (ignoré)
    └── Main
        ├── Section …     → une section Elementor
        ├── Section …
        └── …
```

## 3. Sections, colonnes, widgets

| Dans Figma | Dans Elementor |
| --- | --- |
| Enfant direct de **Main** | Section |
| **Container** dans la section (largeur du site) | Section *en boîte* ; sans Container : *pleine largeur* |
| Container de 960 px ou moins | Section en boîte + `container-small` |
| Enfants d'un Container **horizontal** | Colonnes, largeurs proportionnelles à la maquette |
| Bloc **horizontal** de plusieurs cadres dans une colonne (cartes…) | Section interne, une colonne par cadre |
| Texte avec Text Style **H1 à H4** | Titre h1 à h4 (**un seul H1 par page**) |
| Texte **Sur titre** | Titre avec la classe `sur-titre` |
| Texte **p** / **Text big** / **small** | Éditeur de texte (classe `text-big` / `text-small`) |
| Calque nommé **Image…** (ou rempli d'une image) | Image (emplacement à remplacer) |
| Instance du composant **Button** | Bouton, classes tirées des variantes (ci-dessous) |
| Groupe **Boutons** contenant plusieurs boutons | Section interne `boutons` (boutons en ligne) |
| Autre composant (accordéon, formulaire, carte produit…) | Emplacement réservé, intégré à la main |
| Calque masqué, forme décorative (vecteur, ellipse…) | Ignoré |

Les cadres intermédiaires (« Title + Text », « Titre »…) sont libres : ils sont traversés, leur contenu va dans la colonne.

## 4. Classes du thème : entre crochets dans le nom du calque

Pour tout ce que la maquette ne peut pas exprimer seule (fond, carte, alignement…), ajouter les **classes du thème entre crochets** à la fin du nom du calque :

| Calque | Exemple de nom | Effet |
| --- | --- | --- |
| Section | `Section [fond fond-dark]` | Bande sombre pleine largeur |
| Section | `Section [fond fond-alt block]` | Carte grise arrondie dans le conteneur |
| Section | `Section [full]` | Texte + image, image à fond perdu |
| Section | `Section [section-titre]` | La section suivante est rapprochée |
| Container | `Container [full]` | Équivaut à mettre la classe sur la section |
| Colonne | `Texte [center]` | Contenu centré |
| Carte d'une rangée | `Carte [fond fond-light]` | Colonne avec fond et arrondi |
| Texte, image | `Image [contain]` | Image entière, sans recadrage |

La liste complète des classes est dans le README du thème (« Nomenclature des classes »). Ne jamais mettre de classe de couleur de texte : le texte suit le fond.

## 5. Boutons

Toujours une **instance du composant Button**, jamais un rectangle + texte :

| Variante | Valeur | Classe |
| --- | --- | --- |
| Type | Default / Link / Icon | — / `bouton-link` / `bouton-icon` |
| Color | Primary / Secondary / Dark | `bouton-primary` / `bouton-secondary` / `bouton-dark` |
| Style | Filled / Stroke | — / `bouton-contour` |

## 6. À éviter

- Noms génériques (« Frame 12 ») pour une section ou une colonne : renommer « Section », « Texte », « Image »…
- Texte sans Text Style, ou avec un style de composant (« Menu », « Button ») dans le contenu.
- Positionnement libre (sans auto-layout) dans Main : l'ordre et les colonnes ne peuvent pas être déduits.
- Variables issues d'autres bibliothèques laissées dans le fichier : les détacher ou les supprimer.
