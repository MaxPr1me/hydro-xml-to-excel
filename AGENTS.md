# Agent instructions

Scope: entire repository.

- Treat `panel-checker/` as the only runtime surface. Do not revive the old Python/Gradio code without a very strong reason.
- Keep the root `README.md` (mirrored to `panel-checker/README.md`) as the source of truth for features, tech stack, and deployment
  steps. Update it whenever UX, build commands, or deployment requirements change.
- When the GitHub Pages workflow, npm scripts, or directory layout change, update `.github/workflows/*.yml`, this file, and the
  README together so instructions never drift.
- Prefer TypeScript sources; do not commit build outputs (`dist/`, `tsconfig*.tsbuildinfo`).
- Keep URLs, workflow triggers, and metadata fork-friendly: prefer relative links, resolve branches via the repo default, and avoid
  hard-coding org/user names or site hosts.


- Any task that changes UI copy, labels, tooltips, validation/errors, or documentation must be completed in both Canadian English and Canadian French.

### Bilingual contributor checklist

- Add or modify i18n keys in both English and French locales.
- Verify the language toggle updates the full UI without resetting state.
- Search for untranslated hardcoded strings before committing.
- New user-facing messages thrown from `src/lib`, workers, or components must be added to `messages` in `panel-checker/src/content/i18n.ts` (English text must match the source exactly) so `localizeError` can translate them; store raw messages in state and translate at render so the language toggle re-translates them.
  FR : Les nouveaux messages destinés aux utilisateurs levés dans `src/lib`, les workers ou les composants doivent être ajoutés à `messages` dans `panel-checker/src/content/i18n.ts` (le texte anglais doit correspondre exactement à la source) afin que `localizeError` puisse les traduire; conserver les messages bruts dans l’état et les traduire au rendu pour que le changement de langue les retraduise.
- Confirm no analysis, parsing, or calculation logic changed.

## Decision-making / Prise de décision

- EN: Never make assumptions. When requirements, scope, defaults, or behaviour are unclear, ask the maintainer before acting.
- FR : Ne jamais faire de suppositions. Lorsque les exigences, la portée, les valeurs par défaut ou le comportement ne sont pas clairs, consulter le responsable avant d’agir.

- EN: When more than one reasonable path forward exists, present the options and seek feedback before choosing one.
- FR : Lorsqu’il existe plus d’une option raisonnable, présenter les options et obtenir une rétroaction avant d’en choisir une.

- EN: Never take shortcuts or make assumptions without explicitly noting them after approval. Every shortcut, workaround, or assumption must be listed in the plan and in the final summary so the maintainer can correct it.
- FR : Ne jamais prendre de raccourcis ni faire de suppositions sans les signaler explicitement après l’approbation. Chaque raccourci, contournement ou supposition doit figurer dans le plan et dans le résumé final afin que le responsable puisse le corriger.

## Fork compatibility / Compatibilité avec les dépôts dérivés

- EN: This codebase is forked and later updated downstream at https://canmet-energy.github.io/leep-spark-tool/, and every change must work there unchanged. Keep code as dynamic as possible: derive base paths, repository URLs, branches, hosts, and org/user names at build or run time (relative URLs, `import.meta.env`, `window.location`) instead of hard-coding values tied to this repository or its GitHub Pages host.
- FR : Ce code est dérivé (fork) puis mis à jour en aval à https://canmet-energy.github.io/leep-spark-tool/, et chaque modification doit y fonctionner sans changement. Garder le code aussi dynamique que possible : déterminer les chemins de base, les URL du dépôt, les branches, les hôtes et les noms d’organisation ou d’utilisateur au moment de la compilation ou de l’exécution (URL relatives, `import.meta.env`, `window.location`) plutôt que de coder en dur des valeurs propres à ce dépôt ou à son hôte GitHub Pages.

- EN: If a value cannot be made dynamic, ask the maintainer first and call it out explicitly in the final summary.
- FR : Si une valeur ne peut pas être rendue dynamique, consulter d’abord le responsable et la signaler explicitement dans le résumé final.

## Self-update policy

After every major change to build tooling, hosting, or folder structure, append a bullet to the change log below describing what
changed and why. This keeps future agents oriented.

## Change log

- 2026-02-12 – Added bilingual (EN-CA/FR-CA) UI policy and checklist to enforce copy parity and protect immutable calculation logic.
- 2024-05-16 – Panel Checker promoted to the repo root, Python artifacts removed, GitHub Pages workflow + docs added.
- 2025-11-16 – Multi-format (CSV/XLSX/XML) ingestion plus one-year normalization added to the Panel Checker uploader.
- 2025-11-18 – Locked Vite's base to `./` so GitHub Pages serves relative assets, updated README runbook + preview steps.
- 2025-11-19 – GitHub Pages workflow now runs `npm ci && npm run build` in one step and README runbook mirrors the combined command.
- 2025-11-20 – Vite base switched to `./`, BrowserRouter basename now resolves at runtime, and docs updated so forks deploy to GitHub Pages without manual path edits.
- 2025-11-21 – GitHub Pages workflow now targets the repo's default branch and app metadata uses relative URLs for forks.
- 2025-11-22 – Added fork-friendly coding policy to keep branches, URLs, and org names dynamic.
- 2026-02-13 – Added static bilingual SEO architecture (meta/JSON-LD/canonical+hrelang), hidden crawlable FAQ copy, and root robots/sitemap guidance for GitHub Pages + Search Console.
- 2026-11-16 – Fixed mobile install: removed duplicate static `public/manifest.json` (it shadowed the plugin manifest), added PNG/maskable/apple-touch icons, and synced `vite.config.js` (loaded before `.ts`) with `vite.config.ts`.
- 2026-11-16 – Added bilingual decision-making policy (no assumptions, ask before choosing paths, disclose shortcuts) and changed panel calculator defaults (breaker loading off except NS SMOC at 80%; adjustment factor on at 125%).
- 2026-11-16 – Added bilingual fork-compatibility policy: code must stay dynamic because it is forked and updated downstream at https://canmet-energy.github.io/leep-spark-tool/.
- 2026-11-16 – Completed EN-CA/FR-CA parity: full French copy (no English fallbacks), `messages` catalogue + pattern matching for `src/lib` errors, WinAnsi-encoded PDF text for accents, localized PNG snapshots, and Plotly French locale (`src/content/plotlyLocaleFr.ts`).
- 2026-11-16 – Bundled the pinned SheetJS package for offline XLSX parsing, switched the split worker to ES modules, tightened GitHub Actions permissions, and added a build-time CSP with generated script hashes.
- 2026-11-16 – Intégration de SheetJS épinglé pour l’analyse XLSX hors ligne, passage du worker fractionné aux modules ES, restriction des permissions GitHub Actions et ajout d’une CSP à la compilation avec empreintes de scripts générées.
- 2026-11-16 – Fixed parser selection for energy/value columns and delivered Green Button streams, corrected UTC instant handling, added multi-page PDF output and JPG export, and hardened uploads, analytics, storage, and rendering errors.
- 2026-11-16 – Correction de la sélection des colonnes d’énergie/valeur et des séries Green Button livrées, du traitement des instants UTC, ajout des PDF multipages et de l’exportation JPG, et renforcement des téléversements, des analyses, du stockage et de la gestion des erreurs d’affichage.
- 2026-12-23 – Added centralized bilingual jurisdiction configuration (`src/lib/jurisdictions.ts`) covering all 13 Canadian provinces/territories plus General CEC, jurisdiction-aware Home/Results workflow with live switching and transparent assumption reassessment, authoritative report data model (`src/lib/reportModel.ts`), and pure-TypeScript fillable AcroForm engineering PDF engine (`src/lib/pdfReport.ts`) with print-optimized vector demand profiles and synthetic sample reports in `panel-checker/samples/`.
- 2026-12-23 – Ajout de la configuration bilingue centralisée des compétences (`src/lib/jurisdictions.ts`) couvrant les 13 provinces et territoires du Canada ainsi que le CCÉ général, du flux Accueil/Résultats avec changement en direct et réévaluation transparente des hypothèses, du modèle de rapport unifié (`src/lib/reportModel.ts`) et du moteur PDF AcroForm remplissable en TypeScript pur (`src/lib/pdfReport.ts`) avec profils vectoriels et exemples synthétiques dans `panel-checker/samples/`.
- 2026-12-23 – Fixed Proposed Loads Demand Factor % / code-note input overlap in `PanelCalculator.tsx`, added structured bilingual residential load presets (`src/lib/loadRules.ts`) with separate supplementary heat and backup heat options, signed removed-load credits (−A with AHJ verification notices), and jurisdiction-aware EVEMS / Ontario OESC Energy Management System (Rule 8-106 11) & 8-500) / Rule 8-106 2)/3) interlock 0 A controls.
- 2026-12-23 – Correction du chevauchement entre le facteur de demande (%) et les notes du code dans `PanelCalculator.tsx`, ajout des types de charges résidentielles bilingues structurés (`src/lib/loadRules.ts`) avec options distinctes pour le chauffage d’appoint et le chauffage de secours, crédits négatifs de charges retirées (−A avec avis de vérification AC) et contrôles SGEVÉ / SGE (règles 8-106 11) et 8-500) / verrouillage à 0 A selon la compétence.

## Tasks

- 2025-11-23 – Harden interval parsing: decouple timestamp detection from column position, infer cadence from larger samples, and surface clear errors when cadence exceeds 60 minutes or rows are irregular.
- 2025-11-23 – Remove Excel auto-conversion fallback from the UI, worker, and helpers so only the primary CSV/XLSX/XML parsers run.
- 2025-11-23 – Add upload mode toggle for flexible data vs. NS Power SMOC files, implement a dedicated SMOC parser that derives amperage across phases, and route the chosen mode through the analyzer.
- 2025-11-23 – Update copy, documentation, and tests to cover the new modes, NS Power assumptions, and the refreshed parsing rules.
- 2026-11-16 – Verified the approved bug and security fixes against representative CSV, XLSX, Green Button XML, and SMOC samples; kept utility samples ignored and added focused parser/PDF regression tests.
- 2026-11-16 – Vérification des corrections approuvées de bogues et de sécurité avec des échantillons représentatifs CSV, XLSX, XML Green Button et SMOC; maintien des échantillons de services publics dans les fichiers ignorés et ajout de tests de régression ciblés pour l’analyse et les PDF.

## SEO architecture / Architecture SEO

- EN: SEO metadata is applied client-side in `panel-checker/src/lib/seo.ts` and re-applied when language or route changes via `App.tsx`. Keep this logic static-host friendly (no server dependencies) and preserve tool behavior.
- FR: Les métadonnées SEO sont appliquées côté client dans `panel-checker/src/lib/seo.ts` et réappliquées quand la langue ou la route change via `App.tsx`. Garder cette logique compatible avec l’hébergement statique (sans dépendance serveur) et préserver le comportement de l’outil.

- EN: Hidden crawlable bilingual SEO content (overview + FAQ) lives in `panel-checker/index.html` inside `.seo-hidden`; it must remain non-visual and must not alter layout, styling, or existing visible copy.
- FR: Le contenu SEO bilingue explorables (présentation + FAQ) se trouve dans `panel-checker/index.html` dans `.seo-hidden`; il doit rester non visuel et ne pas modifier la mise en page, le style ni le texte visible existant.

### Bilingual metadata strategy / Stratégie bilingue des métadonnées

- EN: Maintain equivalent EN-CA and FR-CA metadata for title, description, Open Graph, Twitter, JSON-LD, canonical, and hreflang tags.
- FR: Maintenir des métadonnées équivalentes en anglais canadien et en français canadien pour le titre, la description, Open Graph, Twitter, JSON-LD, les balises canoniques et hreflang.

- EN: Any SEO copy updates must be made in both languages in the same change.
- FR: Toute mise à jour du texte SEO doit être effectuée dans les deux langues dans la même modification.

### Canonicalization strategy / Stratégie de canonicalisation

- EN: Current strategy keeps query-language URLs (`?lang=en`, `?lang=fr`) and normalizes canonical + hreflang tags to those two URLs to avoid duplicate indexing of base vs query variants.
- FR: La stratégie actuelle conserve les URL avec paramètre de langue (`?lang=en`, `?lang=fr`) et normalise les balises canonique + hreflang vers ces deux URL pour éviter l’indexation en double des variantes base vs paramètre.

- EN: Keep query-param links backward compatible; do not introduce redirects that risk breaking GitHub Pages SPA routing.
- FR: Garder la compatibilité des liens avec paramètres de requête; ne pas introduire de redirections pouvant briser le routage SPA sur GitHub Pages.

### Robots + sitemap / Robots + plan du site

- EN: `panel-checker/public/robots.txt` and `panel-checker/public/sitemap.xml` are published at the site root by Vite.
- FR: `panel-checker/public/robots.txt` et `panel-checker/public/sitemap.xml` sont publiés à la racine du site par Vite.

- EN: Replace `https://YOUR_GITHUB_PAGES_HOST/YOUR_REPO/` placeholders in `sitemap.xml` with your deployed Pages URL before production indexing.
- FR: Remplacer les espaces réservés `https://YOUR_GITHUB_PAGES_HOST/YOUR_REPO/` dans `sitemap.xml` par l’URL Pages déployée avant l’indexation en production.

### Search Console + validation / Search Console + validation

- EN: Insert the Google Search Console token in the `google-site-verification` meta tag (in `index.html`; runtime mirror in `seo.ts`). Use a URL-prefix property for the deployed Pages URL and submit `/sitemap.xml`.
- FR: Insérer le jeton Google Search Console dans la balise meta `google-site-verification` (dans `index.html`; miroir d’exécution dans `seo.ts`). Utiliser une propriété de préfixe d’URL pour l’URL Pages déployée et soumettre `/sitemap.xml`.

- EN: Query performance reports are available in Search Console under Performance → Search results; monitor EN/FR queries and pages separately.
- FR: Les rapports de performance des requêtes sont disponibles dans Search Console sous Performance → Résultats de recherche; suivre séparément les requêtes et pages EN/FR.

### Local SEO verification / Vérification SEO locale

- EN:
  1. Run `cd panel-checker && npm install && npm run dev`.
  2. Visit `/?lang=en` and `/?lang=fr`.
  3. In DevTools Elements, verify title/description/OG/Twitter/canonical/hreflang/JSON-LD change with language toggle.
  4. Open `/robots.txt` and `/sitemap.xml` from the same dev host.
  5. Run Lighthouse SEO audits for both language URLs.
- FR:
  1. Exécuter `cd panel-checker && npm install && npm run dev`.
  2. Ouvrir `/?lang=en` et `/?lang=fr`.
  3. Dans DevTools Elements, vérifier que title/description/OG/Twitter/canonical/hreflang/JSON-LD changent avec le changement de langue.
  4. Ouvrir `/robots.txt` et `/sitemap.xml` sur le même hôte de développement.
  5. Exécuter les audits SEO Lighthouse pour les deux URL de langue.

### Safe SEO edits / Modifications SEO sécuritaires

- EN: Only edit SEO text in `seo.ts` and hidden SEO blocks in `index.html`; never alter existing visible UI copy for SEO tasks.
- FR: Modifier le texte SEO uniquement dans `seo.ts` et les blocs SEO masqués dans `index.html`; ne jamais modifier le texte UI visible existant pour des tâches SEO.

- EN: Do not touch parsing/calculation logic (`src/lib/*`, workers, calculator math) unless explicitly required by a separate task.
- FR: Ne pas toucher la logique d’analyse/calcul (`src/lib/*`, workers, math du calculateur) sauf exigence explicite d’une tâche distincte.
