import { test as setup } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { getConfig } from '../utils/config'
import { ensureAuthenticated } from '../utils/login'

setup('authenticate', async ({ page }) => {
  const config = getConfig()
  const hostname = new URL(config.baseUrl).hostname
  const AUTH_FILE = path.resolve(__dirname, `../playwright/.auth/user-${hostname}.json`)

  // Ensure the auth directory exists
  const authDir = path.dirname(AUTH_FILE)
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir, { recursive: true })
  }

  // If an existing session file is present, validate it before asking to re-login
  if (fs.existsSync(AUTH_FILE)) {
    try {
      const state = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf-8'))
      if (state.cookies) await page.context().addCookies(state.cookies)
      
      const isValid = await validateExistingSession(page, config.baseUrl)
      if (isValid) {
        console.log(`[benchmark] Existing auth session for ${hostname} is valid — skipping login.`)
        return
      }
      console.log(`[benchmark] Existing auth session for ${hostname} is expired — re-authenticating.`)
      // Clear cookies so we can start fresh
      await page.context().clearCookies()
    } catch {
      // Ignored
    }
  }

  await ensureAuthenticated(page, config)

  await page.context().storageState({ path: AUTH_FILE })
  console.log(`[benchmark] Session saved to ${AUTH_FILE}`)
})

/**
 * Tries to call the documents API with the existing browser cookies.
 * Returns true if the API responds with a valid JSON document list (not a redirect to login).
 */
async function validateExistingSession(
  page: import('@playwright/test').Page,
  baseUrl: string
): Promise<boolean> {
  try {
    const response = await page.request.get(`${baseUrl}/api/documents/?page_size=1`, {
      headers: { Accept: 'application/json' },
      timeout: 10_000,
    })
    if (!response.ok()) return false
    
    const json = await response.json()
    // A valid API response has a numeric `count` field
    return typeof json.count === 'number'
  } catch {
    return false
  }
}
