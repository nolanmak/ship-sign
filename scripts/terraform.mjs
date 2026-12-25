import { execFileSync } from 'node:child_process';
import { loadConfig } from '../src/config.mjs';

export const config = loadConfig();
export const stateBucket = `${config.bucket}-tfstate`;
const env = { ...process.env, AWS_REGION: config.region };

export const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', env, ...options });
export const read = (command, args) => String(run(command, args, { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 }));
export const terraform = (...args) => run('terraform', ['-chdir=infra', ...args]);
export const init = () => run('terraform', ['-chdir=infra', 'init', '-input=false', '-reconfigure', `-backend-config=bucket=${stateBucket}`, `-backend-config=region=${config.region}`], { stdio: ['ignore', 'ignore', 'inherit'] });

export function checkAccount() {
  const account = JSON.parse(read('aws', ['sts', 'get-caller-identity', '--output', 'json'])).Account;
  if (account !== config.awsAccountId) throw new Error(`You are signed in to AWS account ${account}, but config.json says ${config.awsAccountId}. Set AWS_PROFILE to the right one.`);
}

export function printRecords(name) {
  for (const [host, target] of Object.entries(JSON.parse(read('terraform', ['-chdir=infra', 'output', '-json', name])))) console.log(`  CNAME  ${host}\n         ${target}\n`);
}
