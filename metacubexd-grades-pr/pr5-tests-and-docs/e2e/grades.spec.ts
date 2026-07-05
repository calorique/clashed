// packages/ui/e2e/grades.spec.ts  — PR5 new e2e test
//
// Playwright test that walks the full grades page in mock mode.
//
// Run: `pnpm test:e2e`

import { expect, test } from '@playwright/test'

test.describe('Grades page (mock mode)', () => {
  test.beforeEach(async ({ page }) => {
    // The mock-mode setting is read from window.__METACUBEXD_CONFIG__.
    // For e2e we set it via the script tag injected by nuxt.config.ts:
    //   window.__METACUBEXD_CONFIG__ = { mockMode: true, defaultBackendURL: '' }
    // The dev server already runs in mock mode when MOCK_MODE=true is set.
    await page.goto('/#/grades')
  })

  test('renders matrix with rows and columns', async ({ page }) => {
    // Wait for the toolbar title
    await expect(
      page.getByRole('heading', { name: /grades|节点分级/i }),
    ).toBeVisible({ timeout: 10_000 })

    // At least one service column header should appear (e.g. "github")
    await expect(page.getByText('github', { exact: true })).toBeVisible()
    await expect(page.getByText('openai', { exact: true })).toBeVisible()

    // At least one proxy row should be present
    await expect(page.getByText('HK-01', { exact: true })).toBeVisible()
  })

  test('column header click cycles sort indicator', async ({ page }) => {
    const header = page.getByText('github', { exact: true })
    await expect(header).toBeVisible()

    // Click 1: asc indicator visible (SortAscending icon, "text-primary")
    await header.click()
    const headerParent = header.locator('xpath=..')
    await expect(headerParent).toHaveClass(/bg-base-content\/8/)

    // Click 2: desc
    await header.click()
    // Click 3: none (no highlight)
    await header.click()
    await expect(headerParent).not.toHaveClass(/bg-base-content\/8/)
  })

  test('clicking a cell opens the drawer', async ({ page }) => {
    // Wait for matrix to render
    await expect(page.getByText('HK-01', { exact: true })).toBeVisible({
      timeout: 10_000,
    })

    // Click the first cell in the matrix (any grade button works)
    const cell = page.locator('button[aria-label*="→"]').first()
    await cell.click()

    // Drawer appears with the proxy name in the header
    await expect(page.getByText(/—.*service grades|各服务等级/i)).toBeVisible({
      timeout: 5_000,
    })

    // Esc closes the drawer
    await page.keyboard.press('Escape')
    await expect(page.getByText(/—.*service grades|各服务等级/i)).toBeHidden()
  })

  test('retest all shows toast or completes without error', async ({ page }) => {
    await expect(page.getByText('HK-01', { exact: true })).toBeVisible({
      timeout: 10_000,
    })

    const retestAll = page.getByRole('button', { name: /Retest all|重新探测全部/i })
    await expect(retestAll).toBeVisible()
    await retestAll.click()

    // Toast appears (success or throttled — both fine for e2e smoke)
    // vue-sonner renders toasts in [data-sonner-toaster]
    const toaster = page.locator('[data-sonner-toaster]')
    await expect(toaster).toBeVisible({ timeout: 5_000 })
  })

  test('search filter narrows the proxy list', async ({ page }) => {
    await expect(page.getByText('HK-01', { exact: true })).toBeVisible({
      timeout: 10_000,
    })
    await expect(page.getByText('US-01', { exact: true })).toBeVisible()

    const search = page.getByPlaceholder(/Filter|筛选/)
    await search.fill('HK')

    await expect(page.getByText('HK-01', { exact: true })).toBeVisible()
    await expect(page.getByText('US-01', { exact: true })).toBeHidden()
  })
})

test.describe('Grades page (backend not supported)', () => {
  test.use({ extraHTTPHeaders: { 'x-mock-grades': 'unsupported' } })

  // This test requires the mock backend to deliberately 404 the /grades
  // endpoint, which is opt-in via a custom mock flag. PR1's mock patch
  // does not implement this flag yet; leaving as a TODO marker for
  // a future PR that adds per-endpoint mock overrides.
  test.skip('shows upgrade hint when /grades is 404', async ({ page }) => {
    await page.goto('/#/grades')
    await expect(
      page.getByText(/does not expose|未实现.*\/grades/i),
    ).toBeVisible({ timeout: 5_000 })
  })
})