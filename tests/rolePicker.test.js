import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { buttonChange, changeSummary, groupRoleIds, isSafeRole, parseRoleButtonId, roleButtonId } from '../src/services/rolePicker.js';

test('button ids round-trip and reject junk', () => {
  assert.deepEqual(parseRoleButtonId(roleButtonId('age', true, '123456')), { group: 'age', single: true, roleId: '123456' });
  assert.equal(parseRoleButtonId('rolebtn:age:x:123456'), null);
  assert.equal(parseRoleButtonId('rolebtn:age:s:abc'), null);
  assert.equal(parseRoleButtonId('ticket:open:1'), null);
});

test('group roles come from the buttons on the same message', () => {
  const rows = [
    { components: [{ custom_id: 'rolebtn:age:s:111111' }, { custom_id: 'rolebtn:age:s:222222' }] },
    { components: [{ custom_id: 'rolebtn:gender:s:333333' }, { custom_id: 'other' }] },
  ];
  assert.deepEqual(groupRoleIds(rows, 'age'), ['111111', '222222']);
});

test('single choice replaces, multi choice adds, a second click removes', () => {
  assert.deepEqual(buttonChange(['a', 'b', 'c'], 'b', ['a', 'x'], true), { add: ['b'], remove: ['a'] });
  assert.deepEqual(buttonChange(['a', 'b'], 'b', ['a'], false), { add: ['b'], remove: [] });
  assert.deepEqual(buttonChange(['a', 'b'], 'a', ['a'], true), { add: [], remove: ['a'] });
});

test('staff-power, managed, @everyone and too-high roles are never self-assigned', () => {
  const role = (over) => ({ id: 'r', guild: { id: 'g' }, managed: false, position: 3, permissions: new PermissionsBitField(0n), ...over });
  assert.ok(isSafeRole(role(), 10));
  assert.ok(!isSafeRole(role({ managed: true }), 10));
  assert.ok(!isSafeRole(role({ id: 'g' }), 10));
  assert.ok(!isSafeRole(role({ position: 10 }), 10));
  assert.ok(!isSafeRole(role({ permissions: new PermissionsBitField(PermissionFlagsBits.Administrator) }), 10));
  assert.ok(!isSafeRole(role({ permissions: new PermissionsBitField(PermissionFlagsBits.ManageRoles) }), 10));
  assert.ok(!isSafeRole(undefined, 10));
});

test('summary text', () => {
  const roles = new Map([['a', { name: 'Emerald' }], ['b', { name: 'Rose' }]]);
  assert.equal(changeSummary(roles, { add: ['a'], remove: ['b'] }), '✅ Added **Emerald** · Removed **Rose**');
});
