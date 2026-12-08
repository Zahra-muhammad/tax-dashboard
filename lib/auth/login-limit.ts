/** Login rate limit (the brief, section 9). Settings: login_max_attempts (5), login_window_minutes (15). */
/**
 * The rule, on its own so it can be tested: too many failed logins for one email address
 * in the window, or four times as many from one network address (someone trying many accounts).
 */
export function tooManyFailedLogins(failures: { byEmail: number; byIp: number | null }, max: number): boolean {
  return failures.byEmail >= max || (failures.byIp !== null && failures.byIp >= max * 4);
}
