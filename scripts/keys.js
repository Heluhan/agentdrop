import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const generate = () => randomBytes(32).toString('hex')
try {
  writeFileSync('keys.secrets.json', JSON.stringify({
    READ_KEY: generate(), WRITE_KEY: generate()
  }) + '\n', { mode: 0o600, flag: 'wx' })
  console.log('Created keys.secrets.json. Keep this file private and back it up securely.')
} catch (error) {
  console.error(error.code === 'EEXIST'
    ? 'keys.secrets.json already exists. Kept your existing keys.'
    : 'Could not create keys.secrets.json. Check directory permissions and available space.')
  process.exitCode = 1
}
