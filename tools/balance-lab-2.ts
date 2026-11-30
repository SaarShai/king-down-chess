/**
 * Balance Lab 2.0 command line (src/balance/lab2/index.ts holds the code and the usage text).
 *
 *   npx tsx tools/balance-lab-2.ts smoke --workers 2 --think-ms 80
 *   npx tsx tools/balance-lab-2.ts run --mode pairs55 --limit 4 --think-ms 80
 *   npx tsx tools/balance-lab-2.ts --emit-commands --ref 7b086674f
 */
import { main } from '../src/balance/lab2/index';

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
