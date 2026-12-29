// withTransaction retries a transaction that InnoDB chose as a deadlock victim, and only then.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { pool } from '../src/db/pool.js';
import { withTransaction } from '../src/db/transaction.js';

after(() => pool.end());

const deadlock = () => Object.assign(new Error('Deadlock found when trying to get lock'), { code: 'ER_LOCK_DEADLOCK' });

test('a deadlocked transaction is retried and can then succeed', async () => {
  let attempts = 0;
  const result = await withTransaction(async (conn) => {
    attempts += 1;
    if (attempts === 1) throw deadlock();
    const [[row]] = await conn.query('SELECT 1 + 1 AS two');
    return row.two;
  });
  assert.equal(result, 2);
  assert.equal(attempts, 2);
});

test('retries stop after 3 attempts', async () => {
  let attempts = 0;
  await assert.rejects(withTransaction(async () => { attempts += 1; throw deadlock(); }), { code: 'ER_LOCK_DEADLOCK' });
  assert.equal(attempts, 3);
});

test('other errors are not retried', async () => {
  let attempts = 0;
  await assert.rejects(withTransaction(async () => { attempts += 1; throw new Error('business rule'); }), /business rule/);
  assert.equal(attempts, 1);
});
