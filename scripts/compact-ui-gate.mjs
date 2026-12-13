// Fail-closed loader for the BR-11A acceptance suite. The default (AFTER) run of scripts/e2e-compact-ui.mjs MUST execute the acceptance
// checks: a missing module, a syntax/import error or a non-function export all throw here, so they can never turn into a silent pass.
export async function loadAcceptance(specifier) {
  let mod;
  try { mod = await import(specifier); } catch (e) { throw new Error(`compact-ui acceptance module failed to load: ${e?.message ?? e}`); }
  if (typeof mod?.runAcceptance !== 'function') throw new Error('compact-ui acceptance module does not export a callable runAcceptance');
  return mod.runAcceptance;
}
