// Trusted administrator provisioning. Administrators can never self-register through
// the API; this command must be run by someone with server and database access.
//
// Create a new admin (password read from the ADMIN_PASSWORD environment variable so it
// does not appear in shell history or the process list):
//   PowerShell:  $env:ADMIN_PASSWORD = '...'; npm run admin:create -- --email admin@example.com --name "Full Name"
//   bash:        ADMIN_PASSWORD='...' npm run admin:create -- --email admin@example.com --name "Full Name"
//
// Promote an existing account instead:
//   npm run admin:create -- --email someone@example.com --promote
import { parseArgs } from 'node:util';
import { pool } from '../db/pool.js';
import { createAccount } from '../services/auth.service.js';
import { email as emailRule, fullName as fullNameRule, newPassword as passwordRule } from '../validation/fields.js';

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

async function main() {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      promote: { type: 'boolean', default: false },
    },
  });

  const email = emailRule.safeParse(values.email ?? '');
  if (!email.success) return fail(`--email: ${email.error.issues[0].message}`);

  if (values.promote) {
    const [result] = await pool.query("UPDATE users SET role = 'admin' WHERE email = ?", [email.data]);
    if (result.affectedRows === 0) return fail(`No account found for ${email.data}.`);
    console.log(`${email.data} is now an administrator.`);
    return undefined;
  }

  const name = fullNameRule.safeParse(values.name ?? '');
  if (!name.success) return fail(`--name: ${name.error.issues[0].message}`);

  const password = passwordRule.safeParse(process.env.ADMIN_PASSWORD ?? '');
  if (!password.success) return fail(`ADMIN_PASSWORD: ${password.error.issues[0].message}`);

  try {
    const id = await createAccount({ fullName: name.data, email: email.data, password: password.data, role: 'admin' });
    console.log(`Created administrator #${id} (${email.data}).`);
  } catch (error) {
    if (error.code === 'EMAIL_TAKEN') return fail(`${email.data} already has an account. Use --promote to make it an administrator.`);
    throw error;
  }
  return undefined;
}

try {
  await main();
} catch (error) {
  fail(`Could not create the administrator: ${error.message}`);
} finally {
  await pool.end();
}
