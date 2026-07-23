# Testing

Run unit/property tests with `npm run test:run`, coverage with `npm run test:coverage`, and Chromium workflows with `npm run test:e2e`. `npm run check` performs strict TypeScript, ESLint, and Prettier checks. `npm run build` validates the production static artifact.

Scientific tests use explicit numerical tolerances appropriate to double-precision geometry. Fixtures are compact, authored for this project, and assert cell transforms, symmetry parsing, replication identity, format diagnostics, bond/contact sets, and export semantics. Fast-check verifies random coordinate round trips. The Playwright server runs the production build and therefore exercises relative asset URLs suitable for repository subpaths.
