/** Tiny className joiner — avoids pulling in an extra dependency. */
export function cx(...classes) {
  return classes.filter(Boolean).join(' ')
}
