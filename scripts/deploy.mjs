// Test, build and deploy.
//   npm run deploy              deploy
//   npm run deploy -- --plan    show what would change, change nothing
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkAccount, config, init, printRecords, read, run, terraform } from './terraform.mjs';
import { reviewPlan } from './review-plan.mjs';

const plan = resolve('tmp/deploy.tfplan');
try {
  checkAccount();
  run('npm', ['test', '--silent'], { stdio: ['ignore', 'ignore', 'inherit'] });
  run('npm', ['run', 'build', '--silent']);
  mkdirSync('tmp', { recursive: true });
  init();
  run('terraform', ['-chdir=infra', 'plan', '-input=false', `-out=${plan}`], { stdio: ['ignore', 'ignore', 'inherit'] });
  const { changes, removed } = reviewPlan(JSON.parse(read('terraform', ['-chdir=infra', 'show', '-json', plan])));
  console.log(changes.join('\n') || 'Nothing to change');
  if (removed.length) throw new Error(`Stopped: this would delete or replace ${removed.join(', ')}.\nIf you really want that, run terraform -chdir=infra apply by hand.`);
  if (!process.argv.includes('--plan')) {
    terraform('apply', '-input=false', plan);
    console.log(`\nIf you haven't yet, add this DNS record (proxy off). Your site is then at ${config.url}\n`);
    printRecords('dns_last');
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally { rmSync(plan, { force: true }); }
