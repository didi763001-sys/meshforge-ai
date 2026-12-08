# MeshForge AI — Studio 3D

Studio web de génération 3D (texte ou image vers 3D) inspiré de Meshy AI.
Next.js 16 (App Router) · React 19 · Tailwind CSS 4 · React Three Fiber · Lucide React.

## Prérequis

- **Node.js 20.9 ou plus récent** (vérifie avec `node -v`). Télécharge-le sur https://nodejs.org si besoin.

## Installation et lancement

Ouvre un terminal (PowerShell) dans le dossier du projet :

```powershell
cd "C:\Users\louve\Desktop\3D ai"
npm install
npm run dev
```

Puis ouvre **http://localhost:3000** dans ton navigateur.

Pour une version de production :

```powershell
npm run build
npm start
```

Avant chaque mise en ligne, lance la vérification complète (TypeScript + ESLint + build) :

```powershell
npm run check
```

### Dépendances (déjà listées dans package.json)

Si tu veux recréer le projet de zéro, voici les commandes équivalentes :

```powershell
npm i next@16 react@19 react-dom@19 three @react-three/fiber@9 @react-three/drei@10 lucide-react
npm i -D typescript @types/react @types/react-dom @types/node @types/three tailwindcss@4 @tailwindcss/postcss
```

## Fonctionnalités

| Zone | Contenu |
|---|---|
| Barre supérieure | Logo, sélecteur **Texte vers 3D / Image vers 3D**, bouton **Exporter (.GLB)** (vrai export via `GLTFExporter`) |
| Panneau gauche | Prompt (+ exemples), prompt négatif dépliable, dépôt d'image (glisser-déposer) en mode Image, style artistique (Réaliste, Low-Poly, Stylisé, Sculpture), curseur de qualité 1024 / 2048 / 4096 px, bouton **Générer** avec progression animée (`Ctrl+Entrée`) |
| Visionneuse | Rotation, zoom, déplacement (OrbitControls), infos du modèle (triangles, sommets), animations du GLB jouées automatiquement |
| Barre d'outils flottante | Rotation auto, fil de fer (wireframe), grille, éclairage HDRI (Studio, Ville, Coucher de soleil, Forêt, Entrepôt, Nuit), recadrage |
| Panneau droit | Historique en grille avec miniatures capturées automatiquement, rechargement en un clic, suppression, sauvegarde dans le navigateur (localStorage) |

L'astronaute officiel de model-viewer est chargé par défaut.

## Génération IA réelle (Fal.ai)

La génération passe par la route sécurisée `app/api/generate-3d/route.ts`. Ta clé reste sur le serveur.

1. Crée une clé sur https://fal.ai/dashboard/keys et ajoute des crédits à ton compte Fal.
2. À la racine du projet (à côté de `package.json`), crée un fichier nommé exactement `.env.local` contenant :
   ```
   FAL_KEY=ta_cle_ici
   ```
   (Tu peux copier `.env.example` et le renommer.)
3. Redémarre le serveur (`Ctrl+C` puis `npm run dev`) : Next.js ne lit `.env.local` qu'au démarrage.

### Pipeline

| Mode | Étape 1 (image de référence) | Étape 2 (3D) |
|---|---|---|
| Texte vers 3D | `fal-ai/flux/schnell` génère une image à partir du prompt + style | `fal-ai/trellis` ou `fal-ai/hunyuan3d/v2` |
| Image vers 3D | ton image est envoyée sur le stockage Fal | `fal-ai/trellis` ou `fal-ai/hunyuan3d/v2` |

L'image de référence sert aussi d'aperçu dans l'interface et l'historique.

### Onglet « Image vers 3D »

- Zone de glisser-déposer (PNG, JPG, WEBP, ≤ 20 Mo), sélection de fichier ou collage `Ctrl+V`, avec aperçu (damier pour la transparence), dimensions, poids, boutons Remplacer et Supprimer.
- Dans le navigateur, l'image est vérifiée, décodée (orientation EXIF respectée), réduite à 1536 px maximum et ré-encodée (PNG si transparence possible, sinon JPG) — `lib/image-input.ts`.
- Elle est envoyée en **multipart/form-data** (`image`, `style`, `resolution`, `engine`) : plus léger qu'une chaîne Base64.
- Côté serveur, la route détecte le mode par le `Content-Type` (JSON = texte, multipart = image), vérifie le **vrai format du fichier par ses premiers octets** (pas seulement l'extension), limite à 8 Mo, l'envoie sur le stockage Fal puis lance TRELLIS ou Hunyuan3D avec son URL.

### API

| Méthode | URL | Rôle |
|---|---|---|
| `GET` | `/api/generate-3d` | `{ configured }` : la clé est-elle présente ? |
| `POST` | `/api/generate-3d` | Lance la génération → `{ requestId, engine, previewUrl }`. JSON pour le texte, multipart/form-data pour l'image |
| `GET` | `/api/generate-3d?requestId=…` | État réel : `IN_QUEUE` (+ position), `IN_PROGRESS`, `COMPLETED` (+ `glbUrl`) |
| `DELETE` | `/api/generate-3d?requestId=…` | Annule la tâche chez Fal et rembourse |

### Crédits

- Chaque génération coûte **10 crédits** ; chaque nouvel utilisateur démarre avec **50 crédits** (`lib/credits.ts`).
- Le solde est géré **côté serveur** (le navigateur ne peut pas le modifier) : débit atomique avant l'appel à Fal, puis
  **remboursement automatique** si la génération ne démarre pas, échoue chez Fal, dépasse le délai ou est annulée.
- Stockage local : fichier `.data/meshforge-db.json` (créé automatiquement, ignoré par git, conservé entre redémarrages).
- Utilisateur anonyme identifié par un cookie httpOnly. Effacer ses cookies = nouveau compte : pour de vrais crédits payants,
  branche ton authentification dans `lib/server/user.ts`.
- **Brancher une base de données** : implémente l'interface `CreditStore` de `lib/server/credit-store.ts`
  (Prisma, Supabase, Postgres…) et retourne ton implémentation dans `getStore()`. Rien d'autre à changer.
- Bouton « Recharger les crédits » : +100 gratuits en mode démo. Mets `CREDITS_FREE_RECHARGE=false` en production et crédite
  le compte depuis le webhook de ton prestataire de paiement (`getStore().credit(userId, montant)`).

| Méthode | URL | Rôle |
|---|---|---|
| `GET` | `/api/credits` | `{ balance, cost, canRecharge, rechargeAmount }` |
| `POST` | `/api/credits` | Recharge de démo (+100) |

### Options avancées

- **Générer les textures PBR** : activé, le modèle reçoit ses textures ; la visionneuse affiche les cartes réellement présentes
  (Albedo, Roughness, Metalness, Normal). Désactivé : Hunyuan3D produit un maillage blanc (moins cher chez Fal) ;
  TRELLIS texture toujours, donc on demande la plus petite texture (512 px) et l'application la retire (affichage + export).
- **Format d'export** (aussi dans le menu ▾ du bouton Exporter) :
  - `.GLB` : un seul fichier, textures et animations incluses ;
  - `.OBJ` : archive `.zip` avec `.obj` + `.mtl` + `textures/*.png` (albedo, roughness, metalness, normal, emissive).
    La texture glTF combinée métal/rugosité est séparée en deux cartes, et les UV sont convertis à la convention OBJ.
    Pas d'animations en OBJ.

### Erreurs et réseau

- Notifications empilées, non bloquantes, avec action (« Réessayer », « Recharger les crédits ») ; l'historique n'est jamais touché.
- Délais maximum côté navigateur : 2 min pour lancer une génération, 20 s par vérification d'état, 15 min au total (puis annulation et remboursement).
- Erreurs passagères : nouvelles tentatives espacées (2,5 s → 20 s). Hors ligne : la génération ne part pas (aucun débit) ;
  pendant un suivi, il se met en pause et reprend tout seul au retour du réseau.
- Rechargement de la page en pleine génération : la tâche continue chez Fal et le suivi reprend automatiquement à l'ouverture (sans nouveau débit).

### Sécurité

- `FAL_KEY` n'est lue que côté serveur (`lib/server/fal.ts`, protégé par `server-only`) ; jamais de préfixe `NEXT_PUBLIC_`.
- Le navigateur ne choisit jamais l'endpoint Fal : seulement `trellis` ou `hunyuan3d` (liste blanche).
- Chaque tâche est liée à son utilisateur : impossible de suivre ou d'annuler celle d'un autre.
- Validation de toutes les entrées (mode, style, résolution, longueur du prompt, format réel et poids de l'image ≤ 8 Mo, identifiant de tâche).
- Prompts nettoyés (caractères invisibles retirés) et refusés s'ils sont vides, trop courts (< 3 lettres/chiffres) ou trop longs (> 600).
- Limites par IP : 8 générations / 10 min et 30 / jour ; plafond global `MAX_GENERATIONS_PER_DAY` (200 par défaut) pour borner ta dépense Fal.
  Compteurs dans Redis en production (partagés entre toutes les instances Vercel), en mémoire en local.
- Requêtes POST/DELETE refusées si elles viennent d'un autre site (anti-CSRF). Domaines supplémentaires : `ALLOWED_ORIGINS`.
- Corps de requête ≤ 4,5 Mo (limite Vercel) ; l'image est réduite automatiquement sous 3,5 Mo avant l'envoi.
- En-têtes de sécurité HTTP (`next.config.ts`) : nosniff, anti-iframe, HSTS, Permissions-Policy.
- Délais maximum : 60 s pour l'image Flux, 45 s pour l'envoi d'image, 15 s par appel de statut, 5 min de file d'attente côté Fal, 10 min au total côté navigateur (puis annulation).
- Les erreurs Fal sont traduites en messages clairs (clé invalide, crédits épuisés, contenu refusé…) sans divulguer de détails internes.
- ⚠️ Si tu mets le site en ligne publiquement, n'importe qui pourra lancer des générations payées avec ta clé : ajoute une authentification avant.

### Limites

- TRELLIS plafonne la texture à 2048 px (4096 est ramené à 2048). Hunyuan3D v2 gère sa résolution seul.
- Flux schnell n'a pas de vrai prompt négatif : il est ajouté au prompt sous forme de consigne « avoid: … ».
- Les fichiers générés sont hébergés par Fal.ai ; télécharge (Exporter .GLB) ceux que tu veux garder.

## Déploiement sur Vercel

| Variable | Obligatoire | Rôle |
|---|---|---|
| `FAL_KEY` | oui | Clé API Fal.ai |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | oui (ajoutées par l'intégration Upstash) | Crédits + limites de requêtes |
| `MAX_GENERATIONS_PER_DAY` | non (200) | Plafond global quotidien |
| `CREDITS_FREE_RECHARGE` | non (false en prod) | Recharge gratuite |
| `ALLOWED_ORIGINS` | non | Domaines supplémentaires |

Sans Redis sur Vercel, l'application refuse les générations avec un message explicite (le disque y est éphémère :
les crédits seraient perdus et les limites contournables).

Étapes détaillées : voir la réponse de déploiement, ou en bref :
1. `npm run check` en local, puis pousser le code sur GitHub (`.env.local` n'est jamais envoyé).
2. Vercel → Add New → Project → importer le dépôt → ajouter `FAL_KEY` → Deploy.
3. Projet Vercel → Storage → Upstash for Redis → connecter au projet → Redeploy.

## Structure

```
app/
  layout.tsx            Mise en page racine (lang="fr")
  page.tsx              Charge le studio côté navigateur uniquement
  globals.css           Thème Tailwind 4 (couleurs, animations, curseur)
  icon.svg              Favicon
  api/generate-3d/route.ts  Passerelle sécurisée vers Fal.ai (POST / GET / DELETE) + débit/remboursement
  api/credits/route.ts      Solde et recharge
components/
  Studio.tsx            Studio : état, génération, crédits, export, historique
  TopBar.tsx            Logo, sélecteur de mode, bouton d'export
  ControlPanel.tsx      Prompts ou image, style, moteur, qualité, bouton Générer
  ImageDropzone.tsx     Glisser-déposer, aperçu, remplacer/supprimer, collage
  Toaster.tsx           Notifications empilées avec actions
  Viewer.tsx            Scène React Three Fiber (chargement GLB, wireframe, HDRI, export)
  ViewerToolbar.tsx     Barre d'outils flottante
  ViewerOverlay.tsx     Infos du modèle et écran de génération
  HistoryPanel.tsx      Grille de l'historique
lib/
  types.ts              Types, constantes et contrat de l'API
  catalog.ts            Modèles de démonstration de l'historique initial
  generate3d-client.ts  Lancement (JSON ou FormData), suivi, reprise, annulation, crédits
  credits.ts            Règles des crédits (coût, solde de départ, recharge)
  export-obj.ts         Export OBJ + MTL + textures en .zip
  image-input.ts        Vérification et réduction de l'image importée
  server/fal.ts         Client Fal, prompts, erreurs (serveur uniquement)
  server/rate-limit.ts  Limiteur de requêtes par IP
  server/credit-store.ts  Stockage des crédits (interface + implémentation fichier JSON)
  server/user.ts        Identité anonyme (cookie) et réglage de recharge
  server/redis.ts       Client Upstash Redis (production)
  server/security.ts    Vérification d'origine (anti-CSRF)
  validation.ts         Nettoyage et validation des prompts (client + serveur)
  storage.ts            Sauvegarde localStorage et utilitaires
```

## Notes

- L'éclairage HDRI est téléchargé depuis un CDN public. S'il est injoignable, la scène bascule
  automatiquement sur un studio d'éclairage généré localement.
- Les modèles de démonstration et les modèles générés sont chargés depuis Internet : une connexion est nécessaire.
