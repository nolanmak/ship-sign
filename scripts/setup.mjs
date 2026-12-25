// First-time setup. Safe to run again. Makes the bucket for Terraform's records
// and the signing secret, then asks AWS for the certificate and email domain.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkAccount, config, init, printRecords, run, stateBucket, terraform } from './terraform.mjs';

const aws = (...args) => run('aws', args, { stdio: ['ignore', 'ignore', 'inherit'] });
const exists = (...args) => { try { run('aws', args, { stdio: 'ignore' }); return true; } catch { return false; } };

checkAccount();
if (!exists('s3api', 'head-bucket', '--bucket', stateBucket)) {
  aws('s3api', 'create-bucket', '--bucket', stateBucket, ...(config.region === 'us-east-1' ? [] : ['--create-bucket-configuration', `LocationConstraint=${config.region}`]));
}
aws('s3api', 'put-bucket-versioning', '--bucket', stateBucket, '--versioning-configuration', 'Status=Enabled');
aws('s3api', 'put-public-access-block', '--bucket', stateBucket, '--public-access-block-configuration', 'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true');

// Kept out of Terraform, whose records would store it readable. Passed in a
// private file, not on the command line, where other programs could see it.
if (!exists('ssm', 'get-parameter', '--name', config.secretName)) {
  const dir = mkdtempSync(join(tmpdir(), 'shipusign-'));
  try {
    const file = join(dir, 'parameter.json');
    writeFileSync(file, JSON.stringify({ Name: config.secretName, Type: 'SecureString', Value: randomBytes(32).toString('hex') }), { mode: 0o600 });
    aws('ssm', 'put-parameter', '--cli-input-json', `file://${file}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

init();
run('npm', ['run', 'build', '--silent']);
terraform('apply', '-input=false', '-auto-approve', '-target=aws_acm_certificate.site', '-target=aws_sesv2_email_identity.mail');
console.log('\nAdd these DNS records (turn any proxy off), then run: npm run deploy\n');
printRecords('dns_first');
