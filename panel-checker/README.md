# LEEP’s SPARK Tool – System for Peak Amperage from Real kWh

```
                 /\
                /  \        _
               /    \      / \ 
----\/\-------/------\----/---\---------
         \    /        \/     \ 
          \  /                 *
           \/
        SPARK
 SYSTEM FOR PEAK AMPERAGE
      FROM REAL kWh
```

SPARK is a data-driven analysis tool developed by CanmetENERGY-Ottawa to support electrification retrofits in Canadian homes. Using historical interval meter data, SPARK calculates peak amperage and demonstrated demand so contractors can determine whether a main electrical panel actually requires an upgrade. By relying on real kWh consumption data rather than conservative assumptions, SPARK helps homeowners, utilities, and programs avoid unnecessary panel upgrades.

SPARK keeps the same mission as the original Hydro XML to Excel utility viewer: upload CSV, XLSX, or Green Button XML interval data, map its columns, visualize the demand profile, and review a plain-language verdict comparing historical metered demand (with configurable adjustment factor and main-breaker loading) against proposed loads entered as nameplate MCA / rated amps with CEC demand factors (no hidden 125% continuous-load multiplier is applied to proposed rows). The React + Vite experience now reflects the updated branding while preserving every parser, mapper, and chart workflow that teams rely on.

- FR : SPARK compare la demande historique mesurée (avec facteur d’ajustement et chargement du disjoncteur principal configurables) aux charges proposées saisies en MCA ou courant nominal avec facteurs de demande du CCÉ (aucun multiplicateur caché de 125 % pour charge continue n’est appliqué aux lignes de charges proposées).

_The UI supports Canadian English and Canadian French with an in-header language toggle._

## Features

- ⚡️ Drag-and-drop uploader that auto-detects CSV, XLSX, and Green Button XML files, mirrors the Green Button timezone/multiplier rules, and surfaces an amber warning when Excel uploads are truncated to ~100,000 rows for GitHub Pages performance.
- 🧵 XLSX parsing happens inside a dedicated Web Worker (`src/workers/excelParser.ts`) so large spreadsheets do not freeze the UI; the worker reads the first worksheet with the bundled SheetJS library, enforces the row cap, and is stopped after 60 seconds if it never responds so the next upload starts fresh.
- FR : L’analyse XLSX s’effectue dans un Web Worker dédié (`src/workers/excelParser.ts`) afin que les grands classeurs ne bloquent pas l’interface; le worker lit la première feuille avec la bibliothèque SheetJS intégrée, respecte la limite de lignes et est arrêté après 60 secondes sans réponse afin que le téléversement suivant puisse commencer.
- ✅ Column mapper that validates cadence (15/30/60-minute), enforces a one-year window, and normalizes kWh/kW/Amps to amps using a 240 V
  recommended default.
- 📈 Plotly.js interactive demand chart with amps/kWh toggles, one-year coverage stats, and exportable JPG images that mirror the on-screen view.
- FR : Graphique de demande interactif Plotly.js avec bascule ampères/kWh, statistiques sur une année et exportation d’images JPG correspondant à l’affichage.
- 🧮 Plain-language panel calculator that anchors to the absolute one-year max (×1.25), provides structured residential load types with CSA C22.1 / provincial demand-factor guidance (heat pump nameplate MCA, separate supplementary heat vs. backup heat with Rule 8-106 2) interlock support, EV charger with Rule 8-106 11)/8-500 EVEMS/EMS 0 A control, removed electric baseboards negative-amp credits with AHJ verification notices, ranges, hot tubs, water heaters, and custom loads), and lets you stack what-if scenarios.
- FR : Calculateur de panneau en langage clair ancré sur la pointe annuelle (× 1,25), offrant des types de charges résidentielles structurés avec directives CCÉ / provinciales (thermopompe MCA, chauffage d’appoint et chauffage de secours distincts avec verrouillage règle 8-106 2), borne VÉ avec contrôle SGEVÉ/SGE à 0 A selon les règles 8-106 11) et 8-500, plinthes électriques retirées en crédit négatif avec avis de vérification auprès de l’AC, cuisinières, spas, chauffe-eau et charges personnalisées).
- 🧾 Manual entry path that converts a user-supplied peak kWh reading into amps so crews can run the calculator even when no file is available; the UI clearly flags these runs as unverified and disables the graph.
- 📄 Download-ready fillable AcroForm PDF engineering calculation sheet (2 US Letter pages by default, adding continuation pages only for large load schedules): locked calculations, jurisdiction-aware regulatory references and compatible wording dropdowns, editable administrative and preparer sign-off fields, and a print-optimized vector demand profile chart (no web UI screenshots, no PDF JavaScript or XFA).
- FR : Feuille de calcul d’ingénierie PDF AcroForm remplissable prête à télécharger (2 pages format lettre US par défaut, avec pages de suite au besoin) : calculs verrouillés, références réglementaires et menus déroulants compatibles selon la compétence, champs administratifs et de signature modifiables, et profil de demande vectoriel optimisé pour l’impression (sans capture d’écran ni script PDF/XFA).
- 🗺️ Jurisdiction-aware workflow covering all 13 Canadian provinces and territories plus a General Canadian Electrical Code (CEC) option: select province/territory before uploading, switch jurisdictions on the Results page without re-uploading data, and view transparent assumption updates and verified vs. fallback regulatory notices.
- FR : Flux de travail adapté à la compétence couvrant les 13 provinces et territoires du Canada ainsi qu’une option générale du Code canadien de l’électricité (CCÉ) : sélection avant le téléversement, changement de compétence sur la page Résultats sans nouveau téléversement, mises à jour transparentes des hypothèses et avis réglementaires vérifiés ou de repli.
- 🌐 English/French copy (including validation errors, chart controls, and JPG/PDF exports), large tap targets, and tablet-friendly layout for field use.
- 🛟 If a page fails to render, a bilingual error panel with a reload button replaces the blank screen, and browsers that block local storage (for example strict privacy modes) still load the app; the language choice is simply not remembered.
- FR : Si une page ne s’affiche pas, un panneau d’erreur bilingue avec un bouton de rechargement remplace l’écran vide. L’application se charge aussi dans les navigateurs qui bloquent le stockage local (par exemple, en mode de confidentialité strict); le choix de langue n’est alors pas mémorisé.
- 🔗 Footer license link resolves dynamically for forks (it points to `blob/HEAD/LICENSE`, which follows the repository's default branch, with a relative LICENSE fallback), and the safety contact uses anti-scrape formatting.
- FR : Le lien de licence du pied de page s’adapte aux forks (il pointe vers `blob/HEAD/LICENSE`, qui suit la branche par défaut du dépôt, avec un chemin relatif `LICENSE` en solution de repli); les coordonnées de soutien sont formatées pour limiter le moissonnage automatisé.
- 🔀 Mode toggle for generic Flexible interval data vs. NS Power SMOC XLSX exports; the SMOC path reads "Interval Period End Timestamp Local" and uses the higher of Max A(a)/Max A(c) per interval.

## Uploading interval data

- **CSV uploads must stay plain text.** The uploader expects standard comma-separated text (UTF-8 or ASCII). Zipped CSVs, binary Excel exports, or files that were renamed from `.xlsx` to `.csv` will fail because the parser streams the file line-by-line.
- **XLSX files are parsed in a worker with SheetJS.** SheetJS is bundled with the app and precached by the service worker, so workbooks are read without contacting a third-party CDN and keep working offline after the first load. The worker reads the first worksheet with a clear header row. The parser scans for timestamp headers (it no longer assumes the first column holds dates) and keeps extra columns intact. For GitHub Pages responsiveness, only the first ~100,000 data rows are processed and the uploader surfaces a truncation warning when that limit is reached. Renaming a CSV to `.xlsx` does not gain any formatting support.
- **Les fichiers XLSX sont analysés dans un worker avec SheetJS.** SheetJS est intégré à l’application et mis en cache à l’avance par le service worker; les classeurs sont donc lus sans contacter un CDN tiers et restent accessibles hors ligne après le premier chargement. Le worker lit la première feuille avec une ligne d’en-tête claire. L’analyseur repère les en-têtes d’horodatage (il ne suppose plus que la première colonne contient les dates) et conserve les colonnes supplémentaires. Pour assurer la réactivité sur GitHub Pages, seules les quelque 100 000 premières lignes de données sont traitées et l’interface signale toute troncature. Renommer un CSV en `.xlsx` n’ajoute aucune prise en charge du formatage.
- **Green Button XML follows the official spec.** The parser keeps the timezone offset, multiplier, and quality flags intact so the mapper receives the raw values your utility provided. When a file holds several readings (for example energy delivered to and received from the grid), the parser follows the file's links to the delivered (consumption) stream and prefers the finest interval. Interval start times are read as true UTC instants, as the specification requires, and shown in your browser's time zone. Some utilities export local clock time labelled as UTC; their charts appear shifted by the UTC offset (about 4–5 hours in Eastern and Atlantic Canada), although the readings themselves are unchanged. For `uom=72` (Wh), SPARK applies the standard ESPI formula `(10 ** powerOfTenMultiplier) / 1000`; when a feed declares `powerOfTenMultiplier=-6` (micro-Wh) but strict ESPI math yields physically implausible residential consumption (`< 100 kWh/yr` and `< 0.1 kW` peak) because the utility encoded values in micro-kWh (a known quirk in some Ontario utility exports such as Toronto Hydro), an isolated compatibility adapter applies `10 ** -6` and surfaces an explicit warning on screen and in the PDF report.
- **Les fichiers XML Green Button suivent la spécification officielle.** L’analyseur conserve le décalage horaire, le multiplicateur et les indicateurs de qualité afin que le mappeur reçoive les valeurs brutes du service public. Si un fichier contient plusieurs séries de relevés (par exemple, l’énergie livrée au réseau et celle reçue), l’analyseur suit les liens du fichier vers la série livrée (consommation) et privilégie l’intervalle le plus fin. Les heures de début d’intervalle sont lues comme de véritables instants UTC, conformément à la spécification, puis affichées dans le fuseau horaire du navigateur. Certains services publics exportent l’heure locale en l’étiquetant UTC; leurs graphiques peuvent donc être décalés de l’équivalent UTC (environ 4 à 5 heures dans l’Est et le Canada atlantique), sans que les relevés changent. Pour `uom=72` (Wh), SPARK applique la formule ESPI standard `(10 ** powerOfTenMultiplier) / 1000`; lorsqu’un fichier déclare `powerOfTenMultiplier=-6` (micro-Wh) mais que la formule stricte produit une consommation résidentielle invraisemblable (`< 100 kWh/an` et pointe `< 0,1 kW`) parce que le service public a encodé ses valeurs en micro-kWh (particularité connue de certains services publics ontariens comme Toronto Hydro), un adaptateur de compatibilité isolé applique `10 ** -6` et affiche un avertissement explicite à l’écran et dans le rapport PDF.

### Choosing a mode

- **Flexible interval data** accepts CSV, XLSX, and Green Button XML. Timestamp headers are detected by name, and cadence (15, 30, or 60 minutes) is validated across the entire series to reject mixed-cadence or off-grid files. The trimmed 12-month window must be at least 90% complete with no contiguous missing gap longer than 14 days (completeness between 90% and 98% or contiguous gaps over 24 hours remain eligible with explicit UI and PDF warnings). The value column defaults to an energy or demand header in English or French (for example `Usage (KWH)`, `Net Consumption (kWh)`, or `Consommation`) instead of account, meter, or ID columns; you can still change it in the mapper.
- **Les données d’intervalle flexibles** acceptent les fichiers CSV, XLSX et XML Green Button. Les en-têtes d’horodatage sont détectés par leur nom et la cadence (15, 30 ou 60 minutes) est validée sur l’ensemble de la série afin de rejeter les fichiers à cadences mixtes ou hors grille. La fenêtre de 12 mois retenue doit présenter une complétude d’au moins 90 % sans coupure continue dépassant 14 jours (une complétude entre 90 % et 98 % ou une coupure de plus de 24 heures demeure admissible avec des avertissements explicites dans l’interface et le PDF). La colonne de valeur privilégie par défaut un en-tête d’énergie ou de demande en anglais ou en français (par exemple `Usage (KWH)`, `Net Consumption (kWh)` ou `Consommation`) plutôt qu’une colonne de compte, de compteur ou d’identifiant; vous pouvez toujours la modifier dans le mappeur.
- **NS Power SMOC data** expects the Interval Period End Timestamp Local column and Max A(a)/Max A(c) fields on the first worksheet of an XLSX export. Amperage is derived from the highest phase per interval; malformed timestamps or missing Max A columns raise immediate errors.
- **Solar PV, battery storage, and bidirectional flow notices / Avis solaire PV, stockage sur batterie et flux bidirectionnel**: When Green Button XML exports include active reverse-export streams (`flowDirection=19`) or negative net intervals (`flowDirection=4`), or when CSV/XLSX files contain negative values or net-labelled measurement columns (for example `Net Consumption (kWh)`), SPARK surfaces prominent EN-CA/FR-CA warnings on screen and in the exported PDF explaining that behind-the-meter generation or storage may have masked gross building demand (with informational peak reverse export Amps shown separately without altering demonstrated import demand). / Lorsque les fichiers XML Green Button comprennent des séries d’exportation inverse actives (`flowDirection=19`) ou des intervalles nets négatifs (`flowDirection=4`), ou lorsque les fichiers CSV/XLSX contiennent des valeurs négatives ou des colonnes de consommation nette (p. ex. `Net Consumption (kWh)`), SPARK affiche des avertissements bien visibles en anglais et en français à l’écran et dans le PDF exporté, expliquant que la production ou le stockage derrière le compteur peut masquer la demande brute du bâtiment (avec l’exportation inverse maximale indiquée à titre informatif sans modifier le calcul de la demande importée démontrée).

### Jurisdiction configuration and fillable PDF reports / Configuration des compétences et rapports PDF remplissables

- EN: Jurisdiction metadata, regulatory references, calculation defaults, utility lists, compatible PDF wording options, and configurable preparer sign-off requirements are centralized in `panel-checker/src/lib/jurisdictions.ts` so future regulatory updates can be applied without rewriting UI or PDF code.
- FR : Les métadonnées de compétence, références réglementaires, valeurs par défaut, listes de services publics, formulations PDF compatibles et exigences de signature du préparateur sont centralisées dans `panel-checker/src/lib/jurisdictions.ts` afin d’intégrer de futures mises à jour sans réécrire l’interface ni le générateur PDF.
- EN: Verified provincial bulletins currently configured: British Columbia (`Technical Safety BC IB-EL 2023-01 Rev. 2`, March 2025, 2024 BC Electrical Code) and Ontario (`ESA Bulletin 8-3-16`, May 2025, 2024 OESC 29th Edition). Nova Scotia adopts CSA C22.1:24 (Safety Bulletin 2024-35) and retains SPARK's 80% breaker loading default for NS / NS Power SMOC workflows with explicit utility verification notices. All other provinces, territories, and the General CEC option retain a transparent General CEC Rule 8-106 8) fallback requiring AHJ confirmation.
- FR : Bulletins provinciaux vérifiés configurés : Colombie-Britannique (`Technical Safety BC IB-EL 2023-01 rév. 2`, mars 2025, Code électrique de la C.-B. 2024) et Ontario (`Bulletin ESA 8-3-16`, mai 2025, CSEO 2024, 29e édition). La Nouvelle-Écosse adopte CSA C22.1:24 (bulletin 2024-35) et conserve le chargement du disjoncteur à 80 % par défaut dans SPARK avec avis explicite de confirmation auprès du service public inspecteur. Les autres provinces, territoires et l’option CCÉ général utilisent un repli transparent selon la règle 8-106 8) exigeant confirmation auprès de l’AC.
- EN: Representative synthetic sample PDF reports (no real customer data or PII) are stored in `panel-checker/samples/` for British Columbia, Ontario, Nova Scotia, and General CEC (English and Canadian French).
- FR : Des rapports PDF d’exemple synthétiques (sans données réelles ni renseignements personnels) se trouvent dans `panel-checker/samples/` pour la Colombie-Britannique, l’Ontario, la Nouvelle-Écosse et le CCÉ général (anglais et français canadien).

## Tech stack

- [Vite](https://vitejs.dev/) + [React](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- [Tailwind CSS](https://tailwindcss.com/) utility styling
- [Papa Parse](https://www.papaparse.com/) for CSV ingestion
- [SheetJS Community Edition](https://sheetjs.com/) for XLSX ingestion, installed from the pinned `cdn.sheetjs.com` tarball listed in `package.json` (so `npm install` needs access to that host)
- [SheetJS Community Edition](https://sheetjs.com/) pour l’importation XLSX, installé à partir de l’archive `cdn.sheetjs.com` épinglée dans `package.json` (donc `npm install` doit pouvoir accéder à cet hôte)
- [Zod](https://github.com/colinhacks/zod) runtime validation
- [Plotly](https://plotly.com/javascript/) charts
- [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) for offline installs

## Local development

```bash
cd panel-checker
npm install
npm run dev
```

The development server prints a local URL plus a network URL so you can test on another device. Press `Ctrl+C` to stop it.

## Build for GitHub Pages (step-by-step)

These steps assume you are comfortable cloning a repo but want very explicit directions for enabling GitHub Pages. Follow them in
order; check off each step before moving on.

1. **Fork the repo on GitHub.** Click the Fork button on the top-right of the repository page so you have your own copy.
2. **Clone your fork.** In a terminal run `git clone <your-fork-url>` and then `cd <your-repo-name>`.
3. **Install Node.js 18+ if needed.** Download it from [nodejs.org](https://nodejs.org/) and rerun the previous step once
   `node -v` works.
4. **Install dependencies.** Run `cd panel-checker && npm install`. This grabs React, Vite, Plotly, etc.
5. **Create a production build.** Still inside `panel-checker`, run `npm run build`. The command performs a strict type-check and
   outputs the static site under `panel-checker/dist`. Vite now uses a relative `base: './'` and the router derives its `basename`
   from the browser URL, so the generated `index.html`, manifests, and runtime navigation adapt to whatever `/repo-name/` path
   GitHub Pages assigns—no manual edits are needed when you fork or rename the project.
6. **Verify the build folder.** Run `ls dist` (while still inside `panel-checker`). You should see `index.html`, `assets/`, and a
   `manifest.webmanifest`. If the folder is missing, rerun step 5 and fix any red error text.
7. **Commit your work.** From the repo root, run `git add panel-checker && git commit -m "Build panel-checker"` and push it with
   `git push` so GitHub has the latest code. You do **not** need to commit the `dist/` folder because the workflow below rebuilds
   it for you.
8. **Enable GitHub Pages.** In your fork, open **Settings → Pages**. Under **Build and deployment**, choose **Source: GitHub
   Actions**. Save.
9. **Review the workflow.** GitHub automatically picks up `.github/workflows/deploy-panel-checker.yml`, installs Node 20, runs
   `npm ci && npm run build` inside `panel-checker/`, and uploads `panel-checker/dist` as the artifact GitHub Pages serves.
10. **Watch the deployment.** Go to the **Actions** tab, open the "Deploy panel-checker to Pages" workflow run, and wait for the
    green check marks. The **deploy** job shows the published URL (usually
    `https://<your-username>.github.io/<repo-name>/`).
11. **Test the site.** Visit the published URL in a new browser tab. Upload a CSV/XML/XLSX interval file or use the manual peak
    entry path to confirm that the chart (when data exists), calculator, and PDF report all load.
12. **Repeat after changes.** Every push to your repository's default branch reruns the workflow. If you make a major UI or build
    change, ensure the README and this runbook stay accurate (see `AGENTS.md`).

## Preview the GitHub Pages path locally

GitHub Pages hosts this Vite build under a `/repo-name/` subpath (the name of your fork). Because the app emits relative URLs you
can mimic that subpath locally before pushing:

```bash
cd panel-checker
npm install
npm run build
npm run preview
```

Then visit `http://localhost:4173/` to verify the production build, CSP, icons, manifest, and service worker locally (`vite preview`
serves `dist/` from `/`). To test a GitHub Pages `/<repo-name>/` subpath locally, serve `dist/` mounted under `/<repo-name>/` with a
static file server (for example by copying `dist/` into a temporary `<repo-name>/` directory), confirming that relative `./assets/`
and `./spark-logo.svg` URLs resolve cleanly under the subpath.
- FR : Ouvrez ensuite `http://localhost:4173/` pour vérifier localement la compilation de production, la CSP, les icônes, le manifeste et le service worker (`vite preview` sert `dist/` à partir de `/`). Pour tester localement un sous-chemin GitHub Pages `/<nom-du-dépôt>/`, servez `dist/` monté sous `/<nom-du-dépôt>/` avec un serveur de fichiers statiques afin de confirmer que les chemins relatifs `./assets/` et `./spark-logo.svg` se résolvent correctement.

If you publish under a custom domain, set `VITE_REPO_URL=https://github.com/<owner>/<repo>` before running `npm run build`.
The footer License/Licence link is fork-safe: it uses `VITE_REPO_URL` when set, otherwise derives `owner/repo` from
`*.github.io/<repo>/` (or reads the `repository` field in `package.json` once its `OWNER/REPO` placeholder is replaced), then
links to `<repo-url>/blob/HEAD/LICENSE`. GitHub resolves `HEAD` to the repository's default branch, so no branch setting is
needed. When no repository can be resolved (for example on `localhost`), the link falls back to a relative `LICENSE` path.
- FR : Si vous publiez sur un domaine personnalisé, définissez `VITE_REPO_URL=https://github.com/<owner>/<repo>` avant d’exécuter `npm run build`. Le lien Licence du pied de page utilise `VITE_REPO_URL` lorsqu’il est défini; sinon, il déduit `owner/repo` de `*.github.io/<repo>/` (ou lit le champ `repository` de `package.json` une fois l’espace réservé `OWNER/REPO` remplacé), puis pointe vers `<url-du-dépôt>/blob/HEAD/LICENSE`. GitHub résout `HEAD` vers la branche par défaut; aucune variable de branche n’est nécessaire. Si le dépôt ne peut pas être déterminé (par exemple sur `localhost`), le lien utilise le chemin relatif `LICENSE`.

## Content Security Policy / Politique de sécurité du contenu

- EN: `npm run build` adds a Content-Security-Policy `<meta>` tag to `dist/index.html` through a small plugin in `panel-checker/vite.config.ts` (keep `vite.config.js` identical). Inline scripts are allowed by SHA-256 hashes calculated during the build, so editing them in `index.html` needs no manual hash update.
- FR : `npm run build` ajoute une balise `<meta>` Content-Security-Policy à `dist/index.html` au moyen d’un petit module d’extension dans `panel-checker/vite.config.ts` (garder `vite.config.js` identique). Les scripts intégrés sont autorisés par des empreintes SHA-256 calculées pendant la compilation; les modifier dans `index.html` n’exige donc aucune mise à jour manuelle d’empreinte.
- EN: The policy only allows the app’s own files plus Google Analytics 4 (`googletagmanager.com`, `google-analytics.com`, `analytics.google.com`). If you add a third-party script, font, image, or API host, or turn on Google Signals or advertising features, add its origin to the policy or the browser will block it.
- FR : La politique n’autorise que les fichiers de l’application et Google Analytics 4 (`googletagmanager.com`, `google-analytics.com`, `analytics.google.com`). Si vous ajoutez un script, une police, une image ou une API de tiers, ou si vous activez Google Signals ou les fonctions publicitaires, ajoutez son origine à la politique, sinon le navigateur la bloquera.
- EN: The development server (`npm run dev`) does not apply the policy; test with `npm run build` then `npm run preview` and watch the browser console for Content Security Policy errors. GitHub Pages cannot send HTTP headers, so protections that only work as headers (such as `frame-ancestors`) are not available.
- FR : Le serveur de développement (`npm run dev`) n’applique pas la politique; testez avec `npm run build` puis `npm run preview` et surveillez la console du navigateur pour repérer les erreurs Content Security Policy. GitHub Pages ne peut pas envoyer d’en-têtes HTTP; les protections qui fonctionnent seulement comme en-têtes (comme `frame-ancestors`) ne sont donc pas disponibles.


## Static SEO notes / Notes SEO statiques

- EN: SEO metadata (title/description/Open Graph/Twitter/JSON-LD/canonical/hreflang) is language-aware and updated client-side for `?lang=en` and `?lang=fr`.
- FR: Les métadonnées SEO (title/description/Open Graph/Twitter/JSON-LD/canonical/hreflang) sont adaptées à la langue et mises à jour côté client pour `?lang=en` et `?lang=fr`.

- EN: The hidden overview and FAQ include complete English and French copy. Metadata uses localized tool names and the same organization name as the UI: CanmetENERGY-Ottawa in English and CanmetÉNERGIE-Ottawa in French.
- FR: La présentation et la foire aux questions masquées comprennent les textes complets en anglais et en français. Les métadonnées utilisent les noms traduits de l’outil et le même nom d’organisation que l’interface : CanmetENERGY-Ottawa en anglais et CanmetÉNERGIE-Ottawa en français.

- EN: Root crawl files live in `panel-checker/public/robots.txt` and `panel-checker/public/sitemap.xml`.
- FR: Les fichiers d’exploration à la racine se trouvent dans `panel-checker/public/robots.txt` et `panel-checker/public/sitemap.xml`.

- EN: Before production indexing, replace `https://YOUR_GITHUB_PAGES_HOST/YOUR_REPO/` placeholders in `sitemap.xml` with your deployed Pages URL, then submit `/sitemap.xml` in Google Search Console.
- FR: Avant l’indexation en production, remplacez les espaces réservés `https://YOUR_GITHUB_PAGES_HOST/YOUR_REPO/` dans `sitemap.xml` par l’URL Pages déployée, puis soumettez `/sitemap.xml` dans Google Search Console.

- EN: Add your Search Console token to `<meta name="google-site-verification" ...>` in `panel-checker/index.html` (and keep the mirrored runtime value in `panel-checker/src/lib/seo.ts`).
- FR: Ajoutez votre jeton Search Console à `<meta name="google-site-verification" ...>` dans `panel-checker/index.html` (et gardez la valeur miroir côté exécution dans `panel-checker/src/lib/seo.ts`).

## Contributor decision-making / Prise de décision des contributeurs

- EN: Never make assumptions. When more than one reasonable path exists, seek feedback before choosing. Any shortcut or assumption must be explicitly noted after approval (see `AGENTS.md`).
- FR : Ne jamais faire de suppositions. Lorsqu’il existe plus d’une option raisonnable, obtenir une rétroaction avant de choisir. Tout raccourci ou toute supposition doit être signalé explicitement après l’approbation (voir `AGENTS.md`).
- EN: Keep code dynamic (relative URLs, runtime/build-time repo, branch, and host detection). This codebase is forked and updated downstream at https://canmet-energy.github.io/leep-spark-tool/ and must work there unchanged (see `AGENTS.md`).
- FR : Garder le code dynamique (URL relatives, détection du dépôt, de la branche et de l’hôte à la compilation ou à l’exécution). Ce code est dérivé et mis à jour en aval à https://canmet-energy.github.io/leep-spark-tool/ et doit y fonctionner sans changement (voir `AGENTS.md`).
## Mobile install (PWA) / Installation mobile (PWA)

- EN: The web app manifest is generated by `vite-plugin-pwa` from `panel-checker/vite.config.ts` (keep `vite.config.js` in sync; Vite loads it first). Do not add a static `manifest.json` or a second `<link rel="manifest">` in `index.html`. Android needs the PNG icons (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`) and iOS uses `apple-touch-icon.png`, all in `panel-checker/public/`.
- FR : Le manifeste de l’application Web est généré par `vite-plugin-pwa` à partir de `panel-checker/vite.config.ts` (garder `vite.config.js` synchronisé; Vite le charge en premier). Ne pas ajouter de `manifest.json` statique ni de second `<link rel="manifest">` dans `index.html`. Android exige les icônes PNG (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`) et iOS utilise `apple-touch-icon.png`, tous dans `panel-checker/public/`.

## Repository layout

```
panel-checker/          # React + Vite app and build scripts
├── public/             # Static assets, PNG/SVG icons, robots + sitemap
├── src/                # Components, pages, lib helpers
├── types/              # Extra .d.ts shims for tooling
├── package.json        # npm scripts and dependencies
└── vite.config.ts      # PWA-enabled build config
```

The legacy Python app (`app.py` + `requirements.txt`) has been removed from this branch so that the focus stays on the static web
app that runs on GitHub Pages.

## License

LEEP's SPARK Tool is provided under the NRCan End-User License Agreement reproduced in [`LICENSE`](LICENSE). The agreement is tailored for SPARK and replaces the prior Master Planning and Decision Application references.
