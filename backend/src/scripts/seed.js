import readline from 'node:readline/promises'
import { connectDatabase, disconnectDatabase } from '../config/db.js'
import { User } from '../modules/users/user.model.js'
import { ROLES } from '../modules/users/roles.js'
import { hashPassword } from '../utils/password.js'

/**
 * Creates the first HOD account.
 * Students can never self-register (PRD 8.1), so this bootstrap step is
 * the only entry point into the system.
 *
 *   npm run seed
 *
 * Non-interactive use:
 *   SEED_HOD_NAME="..." SEED_HOD_EMAIL="..." SEED_HOD_PASSWORD="..." npm run seed
 */
async function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  try {
    return (await new Promise((resolve) => rl.question(question, resolve))).trim()
  } finally {
    rl.close()
  }
}

async function main() {
  await connectDatabase()

  const existing = await User.findOne({ role: ROLES.HOD })
  if (existing) {
    console.log(`\nAn HOD account already exists: ${existing.email}\n`)
    await disconnectDatabase()
    return
  }

  console.log('\nCreate the first HOD (super admin) account\n')

  const name = process.env.SEED_HOD_NAME || (await ask('Full name: '))
  const email = (process.env.SEED_HOD_EMAIL || (await ask('Institutional email: ')))
    .trim()
    .toLowerCase()
  const department = process.env.SEED_HOD_DEPARTMENT || (await ask('Department [CSE]: ')) || 'CSE'
  const password = process.env.SEED_HOD_PASSWORD || (await ask('Password (min 10 chars): '))

  if (!name || !email || password.length < 10) {
    console.error('\nName, email and a password of at least 10 characters are required.\n')
    process.exitCode = 1
  } else {
    const hod = await User.create({
      name,
      email,
      department,
      role: ROLES.HOD,
      passwordHash: await hashPassword(password),
      isActive: true,
    })
    console.log(`\nHOD account created: ${hod.name} <${hod.email}>\n`)
    console.log('Sign in at http://localhost:5174/login\n')
  }

  await disconnectDatabase()
}

main().catch((error) => {
  console.error('\nSeed failed:', error.message, '\n')
  process.exit(1)
})
