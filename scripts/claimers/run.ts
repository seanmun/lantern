/**
 * HEX claimers study: npm run claimers -- [claims|bitcoin|evm|tokens|summary|all] [--force]
 * See scripts/claimers/README.md.
 */
const STEPS = ['claims', 'bitcoin', 'evm', 'tokens', 'summary'] as const;
type Step = (typeof STEPS)[number];

async function run(step: Step, force: boolean) {
  console.log(`\n== ${step} ==`);
  if (step === 'claims') return (await import('./1-claims')).claims(force);
  if (step === 'bitcoin') return (await import('./2-bitcoin')).bitcoin(force);
  if (step === 'evm') return (await import('./3-evm')).evm();
  if (step === 'tokens') return (await import('./3b-tokens')).tokens(force);
  return (await import('./4-summary')).summary();
}

const args = process.argv.slice(2);
const force = args.includes('--force');
const wanted = args.find((a) => !a.startsWith('--')) ?? 'all';
if (wanted !== 'all' && !(STEPS as readonly string[]).includes(wanted)) {
  console.error(`Unknown step "${wanted}". Use one of: ${STEPS.join(', ')}, all`);
  process.exit(1);
}
for (const step of wanted === 'all' ? STEPS : [wanted as Step]) await run(step, force);

export {};
