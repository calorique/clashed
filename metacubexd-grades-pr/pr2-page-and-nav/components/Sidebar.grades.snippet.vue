<!--
  packages/ui/components/Sidebar.vue  — PR2 incremental patch

  Apply by:
    1. Adding `IconChartBar` to the existing `@tabler/icons-vue` import list
    2. Inserting one new entry into the `navItems` array, between
       `connections` and `traffic` so it sits next to the data-quality
       diagnostics (rules / connections / grades all relate to traffic
       behavior). Trade-off: putting it after `traffic` puts it lower in
       the sidebar — pick whichever the reviewer prefers.

  The exact patch sites are documented as line numbers below; verify by
  reading the upstream file at the time of merge.
-->

<!-- PATCH A: imports (around line 5-22) -->
<!--
- import {
-   IconBolt,
-   IconChartAreaLine,
-   IconChevronsLeft,
-   IconChevronsRight,
-   IconFileCode,
-   IconFileStack,
-   IconGlobe,
-   IconHome,
-   IconMenu2,
-   IconNetwork,
-   IconPower,
-   IconReload,
-   IconRoute,
-   IconRuler,
-   IconServerCog,
-   IconSettings,
- } from '@tabler/icons-vue'
+ import {
+   IconBolt,
+   IconChartAreaLine,
+   IconChartBar,
+   IconChevronsLeft,
+   IconChevronsRight,
+   IconFileCode,
+   IconFileStack,
+   IconGlobe,
+   IconHome,
+   IconMenu2,
+   IconNetwork,
+   IconPower,
+   IconReload,
+   IconRoute,
+   IconRuler,
+   IconServerCog,
+   IconSettings,
+ } from '@tabler/icons-vue'
-->

<!-- PATCH B: navItems (around line 32-50) -->
<!--
  const navItems = computed(() => {
    const items = [
      { href: '/overview', name: t('overview'), icon: IconHome },
      { href: '/proxies', name: t('proxies'), icon: IconGlobe },
      { href: '/rules', name: t('rules'), icon: IconRuler },
      { href: '/connections', name: t('connections'), icon: IconNetwork },
+     { href: '/grades', name: t('grades.title'), icon: IconChartBar },
      { href: '/traffic', name: t('dataUsage'), icon: IconChartAreaLine },
      { href: '/logs', name: t('logs'), icon: IconFileStack },
      { href: '/config', name: t('config'), icon: IconSettings },
    ]
-->

<!-- Why the placement choice:
     - Above `traffic` so the sidebar reading order goes:
         Diagnostics (connections) → Diagnostics (grades) → Usage (traffic)
       i.e. two "what's going on with my data" items grouped together.
     - Below `connections` (not below `rules`) because the page is
       network-behavior diagnostics, same family as connections.
     - NOT under the hasFeature('profiles') / hasAgent guards: the grades
       page works against any mihomo with the /grades endpoint, regardless
       of whether the agent (desktop/server) is present.

     Reviewers can move it freely — the patch is one line.
-->