import bcrypt from 'bcrypt'

const ROUNDS = 12

export function hashPassword(plain) {
  return bcrypt.hash(plain, ROUNDS)
}

export function comparePassword(plain, hash) {
  return bcrypt.compare(plain, hash)
}

/**
 * Always run the comparison even when the account does not exist, so a
 * timed probe cannot distinguish "no such user" from "wrong password".
 */
export async function verifyPasswordOrDummy(plain, hash) {
  const target = hash ?? '$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidin'
  await comparePassword(plain, target)
  return hash ? comparePassword(plain, hash) : false
}
