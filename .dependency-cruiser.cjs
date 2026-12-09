/**
 * Module boundaries (docs/PROJECT_MAP.md, docs/ARCHITECTURE.md).
 *  - A module is a folder under packages/ or apps/api/src/modules/.
 *  - Outside code imports a module only through its index.ts (for packages: the package name).
 *  - No circular imports anywhere.
 */
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular imports make errors hard to trace and modules impossible to copy on their own.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'only-through-package-entry',
      severity: 'error',
      comment: 'Import a package by its name (its index.ts), never a file inside it.',
      from: { path: '^apps/' },
      to: { path: '^packages/[^/]+/src/(?!index\\.ts$)' },
    },
    {
      name: 'only-through-package-entry-between-packages',
      severity: 'error',
      comment: 'Same rule between two packages.',
      from: { path: '^packages/([^/]+)/' },
      to: { path: '^packages/[^/]+/src/(?!index\\.ts$)', pathNot: '^packages/$1/' },
    },
    {
      name: 'only-through-module-entry',
      severity: 'error',
      comment: 'Import an API feature module through its index.ts, never a file inside it.',
      from: { path: '^apps/api/src/modules/([^/]+)/' },
      to: { path: '^apps/api/src/modules/[^/]+/(?!index\\.ts$)', pathNot: '^apps/api/src/modules/$1/' },
    },
    {
      name: 'only-through-module-entry-outside',
      severity: 'error',
      comment: 'Same rule for code outside every module.',
      from: { path: '^apps/api/', pathNot: '^apps/api/src/modules/' },
      to: { path: '^apps/api/src/modules/[^/]+/(?!index\\.ts$)' },
    },
    {
      name: 'packages-know-nothing-of-apps',
      severity: 'error',
      comment: 'A package must be copyable into another project: it never imports from apps/.',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'tests-are-not-imported',
      severity: 'error',
      from: { pathNot: '\\.(test|spec)\\.[jt]sx?$|/(test|e2e)/' },
      to: { path: '\\.(test|spec)\\.[jt]sx?$' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: {
      path: '(^|/)(dist|\\.astro|\\.wrangler|test-results|node_modules|worker-configuration\\.d\\.ts)',
    },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
    reporterOptions: {
      dot: { collapsePattern: '^(node_modules|packages/[^/]+|apps/api/src/modules/[^/]+)' },
    },
  },
};
